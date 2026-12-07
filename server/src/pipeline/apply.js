import mongoose from "mongoose";
import Contact from "../models/Contact.js";
import Entry from "../models/Entry.js";
import PendingAction from "../models/PendingAction.js";
import VoiceNote from "../models/VoiceNote.js";
import * as ledger from "../services/ledger.service.js";
import { normalizeName, rankContacts } from "./nameMatch.js";
import { decide, amountPaiseFromLlm } from "./decide.js";

const INTENT_TYPES = Object.freeze({ ADD_CREDIT: "CREDIT", PAYMENT_MADE: "PAYMENT_MADE", PAYMENT_RECEIVED: "PAYMENT_RECEIVED", ADD_DEBIT: "DEBIT" });

function ownerObjectId(ownerId) {
  if (!mongoose.isValidObjectId(ownerId)) throw new ledger.LedgerError("Invalid ownerId");
  return new mongoose.Types.ObjectId(String(ownerId));
}

async function saveVoiceNote(ownerId, job, update = {}) {
  const waMessageId = String(job.waMessageId || job.messageId || job._id || `local-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const defaults = { ownerId, waMessageId };
  return VoiceNote.findOneAndUpdate({ ownerId, waMessageId }, { $setOnInsert: defaults, $set: update }, { upsert: true, returnDocument: "after", setDefaultsOnInsert: true });
}

function formatMoney(amountPaise) {
  return `₹${(Math.abs(amountPaise) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function balancePhrase(contactName, balancePaise) {
  return balancePaise >= 0 ? `${contactName} se lena: ${formatMoney(balancePaise)}` : `${contactName} ko dena: ${formatMoney(balancePaise)}`;
}

async function findCandidates(ownerId, rawName) {
  if (!rawName) return [];
  const contacts = await Contact.find({ ownerId, isActive: true }).lean();
  return rankContacts(rawName, contacts).filter((candidate) => candidate.score >= 0.72).slice(0, 5);
}

async function createPending(ownerId, job, proposal, options, prompt) {
  const pending = await PendingAction.create({
    ownerId, voiceNoteId: job.waMessageId || job.messageId || null, proposal,
    options: options.map(({ contact, score }) => ({ contactId: String(contact._id), name: contact.name, score })),
    prompt, status: "PENDING", expiresAt: new Date(Date.now() + 10 * 60 * 1000),
  });
  return pending;
}

async function executeProposal(ownerId, job, proposal) {
  if (proposal.intent === "UNDO_LAST" || proposal.intent === "UNDO_ENTRY") {
    let entryId = proposal.entryId;
    if (!entryId) {
      const latest = await Entry.findOne({ ownerId, ...(proposal.contactId ? { contactId: proposal.contactId } : {}), type: { $ne: "REVERSAL" }, reversesEntryId: null }).sort({ date: -1 });
      if (!latest) return { status: "APPLIED", reply: "Undo karne ke liye koi entry nahi mili." };
      entryId = latest._id;
    }
    const undone = await ledger.undoEntry(entryId, ownerId, { source: job.kind === "TEXT" ? "TEXT" : "VOICE", by: job.from || "owner", voiceNoteId: job.voiceNoteId || job.waMessageId || job.messageId });
    const contact = await Contact.findOne({ _id: undone.original.contactId, ownerId });
    return { status: "APPLIED", entry: undone.entry, reply: `✓ ${contact?.name || "Contact"} ki last entry reverse kar di. ${balancePhrase(contact?.name || "Contact", undone.balancePaise)}.` };
  }

  const contact = proposal.contactId ? await Contact.findOne({ _id: proposal.contactId, ownerId }) : null;
  if (proposal.intent === "QUERY_BALANCE") {
    if (!contact) return { status: "APPLIED", reply: "Kis contact ka balance dekhna hai? Naam batayein." };
    const balance = await ledger.getBalance(contact._id, ownerId);
    return { status: "APPLIED", contact, balancePaise: balance, reply: `${balancePhrase(contact.name, balance)}.` };
  }
  if (proposal.intent === "LIST_DUES") {
    const contacts = await Contact.find({ ownerId, isActive: true }).sort({ balancePaise: -1, name: 1 }).limit(10).lean();
    const dues = contacts.filter((item) => item.balancePaise !== 0).map((item) => `${item.name}: ${balancePhrase(item.name, item.balancePaise)}`);
    return { status: "APPLIED", reply: dues.length ? `Top baaki: ${dues.join("; ")}.` : "Abhi koi baaki nahi hai." };
  }

  const entryType = INTENT_TYPES[proposal.intent];
  if (!entryType) return { status: "APPLIED", reply: "Samajh nahi aaya, dobara batayein." };
  if (!Number.isSafeInteger(proposal.amountPaise) || proposal.amountPaise <= 0) return { status: "AWAITING_CONFIRMATION", reply: "Kitne rupaye? Amount batayein." };
  if (!contact) return { status: "AWAITING_CONFIRMATION", reply: "Kis contact ka hisaab update karna hai? Naam batayein." };

  const entry = await ledger.addEntry({
    ownerId, contactId: contact._id, type: entryType, amountPaise: proposal.amountPaise,
    note: proposal.note || "", source: proposal.source || (job.kind === "TEXT" ? "TEXT" : "VOICE"),
    by: proposal.by || job.from || "owner", voiceNoteId: job.voiceNoteId || job.waMessageId || job.messageId || null,
  });
  const balancePaise = await ledger.getBalance(contact._id, ownerId);
  return { status: "APPLIED", entry, contact, balancePaise, reply: `✓ ${contact.name} ke khaate mein ${formatMoney(proposal.amountPaise)} ${entryType === "CREDIT" ? "udhaar chadha diya" : entryType === "PAYMENT_RECEIVED" ? "jama kar diye" : entryType === "DEBIT" ? "udhaar likh diya" : "aapne ada kar diye"}${proposal.note ? ` (${proposal.note})` : ""}. ${balancePhrase(contact.name, balancePaise)}.` };
}

async function processAnalysis(ownerIdValue, job = {}, analysis = {}, options = {}) {
  const ownerId = ownerObjectId(ownerIdValue);
  const transcript = String(analysis.transcript ?? job.transcript ?? "");
  const llm = analysis.llm || analysis.llmJson || analysis.parsed || {};
  const messageKey = String(job.waMessageId || job.messageId || job._id || "");
  if (messageKey) {
    const existing = await VoiceNote.findOne({ ownerId, waMessageId: messageKey });
    if (existing?.status === "APPLIED" && !options.confirmed) return { status: "APPLIED", reply: existing.action?.reply || "Ye message pehle process ho chuka hai.", action: existing.action, voiceNote: existing, duplicate: true };
    if (existing?.status === "AWAITING_CONFIRMATION" && !options.confirmed) {
      const pendingAction = await PendingAction.findOne({ ownerId, voiceNoteId: messageKey, status: "PENDING" });
      if (pendingAction) return { status: "AWAITING_CONFIRMATION", reply: pendingAction.prompt, pendingAction, voiceNote: existing, duplicate: true };
    }
  }
  await saveVoiceNote(ownerId, job, { status: "RECEIVED", transcript: "", error: null });
  const parserAmountPaise = Number.isSafeInteger(analysis.parserAmountPaise) ? analysis.parserAmountPaise : null;
  const name = llm.name || llm.contactName || analysis.name || null;
  const candidateMatches = await findCandidates(ownerId, name);
  const match = {
    candidates: candidateMatches,
    best: candidateMatches[0] || null,
    ambiguous: candidateMatches.length > 1 && candidateMatches[0].score - candidateMatches[1].score <= 0.05,
    nameNotInTranscript: Boolean(name) && !normalizeName(transcript).includes(normalizeName(name)),
  };
  const settings = analysis.settings || {};
  const decision = decide({ sttConf: analysis.sttConf ?? analysis.confidence?.stt ?? 1, llm, parserAmountPaise, match, settings });
  const amountPaise = parserAmountPaise ?? amountPaiseFromLlm(llm);
  let selected = null;
  if (candidateMatches.length && candidateMatches[0].score >= 0.85 && !match.ambiguous) selected = candidateMatches[0].contact;

  const voiceBase = {
    from: job.from || "", kind: job.kind === "TEXT" ? "TEXT" : "VOICE", audioPath: job.audioPath || null,
    durationSec: job.durationSec ?? null, transcript, sttConfidence: decision.sttConf,
    llmJson: llm, parserAmountPaise, matchCandidates: candidateMatches.map(({ contact, score }) => ({ contactId: String(contact._id), name: contact.name, score })),
    confidence: { stt: decision.sttConf, llm: decision.llmConf, checks: decision.checks, final: decision.final },
    latencyMs: { ...(job.latencyMs || {}), ...(analysis.latencyMs || {}) },
  };
  let voiceNote;
  try {
    voiceNote = await saveVoiceNote(ownerId, job, { ...voiceBase, error: null });
    voiceNote = await saveVoiceNote(ownerId, job, { ...voiceBase, status: "TRANSCRIBED" });
    voiceNote = await saveVoiceNote(ownerId, job, { ...voiceBase, status: "PARSED" });

    const intent = llm.intent || "UNKNOWN";
    let proposal = {
      intent, contactId: selected?._id || null, name, amountPaise,
      note: llm.note || "", source: job.kind === "TEXT" ? "TEXT" : "VOICE", by: job.from || "owner",
    };
    if (options.proposal) proposal = { ...proposal, ...options.proposal };

    if (proposal.contactId && candidateMatches.length > 1 && match.ambiguous && !options.confirmed) {
      const pending = await createPending(ownerId, job, proposal, candidateMatches.slice(0, 2), `Kaun? ${candidateMatches.slice(0, 2).map(({ contact }, index) => `${index + 1}) ${contact.name}`).join("  ")}`);
      voiceNote = await saveVoiceNote(ownerId, job, { ...voiceBase, status: "AWAITING_CONFIRMATION", action: { type: "CONFIRM_CONTACT", pendingActionId: pending._id } });
      return { status: "AWAITING_CONFIRMATION", pendingAction: pending, decision, voiceNote, reply: pending.prompt };
    }

    if (["ADD_CREDIT", "PAYMENT_MADE", "PAYMENT_RECEIVED", "ADD_DEBIT"].includes(intent) && amountPaise == null) {
      const pending = await createPending(ownerId, job, { ...proposal, missing: "amount" }, [], "Kitne rupaye? Amount batayein.");
      voiceNote = await saveVoiceNote(ownerId, job, { ...voiceBase, status: "AWAITING_CONFIRMATION", action: { type: "CLARIFY_AMOUNT", pendingActionId: pending._id } });
      return { status: "AWAITING_CONFIRMATION", pendingAction: pending, decision, voiceNote, reply: pending.prompt };
    }

    if (INTENT_TYPES[intent] && !proposal.contactId && !name) {
      const pending = await createPending(ownerId, job, { ...proposal, missing: "contact" }, [], "Kis contact ka hisaab update karna hai? Naam batayein.");
      voiceNote = await saveVoiceNote(ownerId, job, { ...voiceBase, status: "AWAITING_CONFIRMATION", action: { type: "CLARIFY_CONTACT", pendingActionId: pending._id } });
      return { status: "AWAITING_CONFIRMATION", pendingAction: pending, decision, voiceNote, reply: pending.prompt };
    }

    if (!selected && name && (options.confirmed || !decision.needsConfirm) && decision.final >= Number(settings.confThreshold ?? 0.75) && !match.ambiguous && intent !== "QUERY_BALANCE" && INTENT_TYPES[intent]) {
      const normalizedName = normalizeName(name);
      try {
        selected = await Contact.findOneAndUpdate(
          { ownerId, normalizedName },
          { $setOnInsert: { ownerId, normalizedName, name: String(name).trim(), aliases: [], balancePaise: 0, isActive: true } },
          { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
        );
        proposal.contactId = selected._id;
      } catch (error) {
        if (error.code !== 11000) throw error;
        selected = await Contact.findOne({ ownerId, normalizedName });
        proposal.contactId = selected?._id || null;
      }
    }

    if (decision.needsConfirm && !options.confirmed) {
      const optionsForPending = match.ambiguous ? candidateMatches.slice(0, 2) : [];
      if (match.ambiguous && optionsForPending.length) {
        proposal.contactId = null;
      }
      const prompt = optionsForPending.length
        ? `Kaun? ${optionsForPending.map(({ contact }, index) => `${index + 1}) ${contact.name}`).join("  ")}`
        : intent === "UNDO_LAST" ? "Last entry reverse kar doon? haan/nahi" : `Is entry ko confirm karein? ${name ? `${name}, ` : ""}${amountPaise == null ? "" : formatMoney(amountPaise)} — haan/nahi`;
      const pending = await createPending(ownerId, job, proposal, optionsForPending, prompt);
      voiceNote = await saveVoiceNote(ownerId, job, { ...voiceBase, status: "AWAITING_CONFIRMATION", action: { type: "CONFIRM", pendingActionId: pending._id } });
      return { status: "AWAITING_CONFIRMATION", pendingAction: pending, decision, voiceNote, reply: prompt };
    }

    const result = await executeProposal(ownerId, { ...job, voiceNoteId: voiceNote._id }, proposal);
    voiceNote = await saveVoiceNote(ownerId, job, { ...voiceBase, status: result.status === "APPLIED" ? "APPLIED" : "AWAITING_CONFIRMATION", action: { type: intent, entryId: result.entry?._id, contactId: result.contact?._id, reply: result.reply } });
    return { ...result, decision, voiceNote };
  } catch (error) {
    await saveVoiceNote(ownerId, job, { ...voiceBase, status: "FAILED", error: error.message }).catch(() => {});
    throw error;
  }
}

async function confirmPendingAction(ownerIdValue, pendingId, metadata = {}) {
  const ownerId = ownerObjectId(ownerIdValue);
  const pending = await PendingAction.findOneAndUpdate(
    { _id: pendingId, ownerId, status: "PENDING", expiresAt: { $gt: new Date() } },
    { $set: { status: "PROCESSING" } },
    { returnDocument: "after" },
  );
  if (!pending) {
    const expired = await PendingAction.findOneAndUpdate({ _id: pendingId, ownerId, status: "PENDING", expiresAt: { $lte: new Date() } }, { $set: { status: "EXPIRED" } }, { returnDocument: "after" });
    if (expired) throw new ledger.LedgerError("Pending action expired", 409, "PENDING_EXPIRED");
    throw new ledger.LedgerError("Pending action not found or already handled", 404, "PENDING_NOT_FOUND");
  }
  try {
    const voiceNote = pending.voiceNoteId ? await VoiceNote.findOne({ ownerId, waMessageId: pending.voiceNoteId }) : null;
    const proposal = { ...pending.proposal, ...(metadata.contactId ? { contactId: metadata.contactId } : {}) };
    if (metadata.amountPaise != null) proposal.amountPaise = metadata.amountPaise;
    if (proposal.missing === "amount" && !Number.isSafeInteger(proposal.amountPaise)) throw new ledger.LedgerError("Amount is required to confirm this action", 400, "AMOUNT_REQUIRED");
    if (proposal.missing) delete proposal.missing;
    if (INTENT_TYPES[proposal.intent] && !proposal.contactId && proposal.name) {
      const normalizedName = normalizeName(proposal.name);
      const contact = await Contact.findOneAndUpdate(
        { ownerId, normalizedName },
        { $setOnInsert: { ownerId, normalizedName, name: String(proposal.name).trim(), aliases: [], balancePaise: 0, isActive: true } },
        { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
      );
      proposal.contactId = contact._id;
    }
    const result = await executeProposal(ownerId, {
      ...voiceNote?.toObject(),
      ...metadata,
      waMessageId: pending.voiceNoteId,
      voiceNoteId: voiceNote?._id,
      kind: proposal.source
    }, proposal);
    pending.status = "CONFIRMED";
    pending.result = { status: result.status, reply: result.reply, entryId: result.entry?._id };
    await pending.save();
    if (voiceNote) {
      voiceNote.status = result.status === "APPLIED" ? "APPLIED" : "AWAITING_CONFIRMATION";
      voiceNote.action = { ...(voiceNote.action || {}), type: proposal.intent, entryId: result.entry?._id, contactId: result.contact?._id || proposal.contactId, reply: result.reply };
      await voiceNote.save();
    }
    return { ...result, pendingAction: pending };
  } catch (error) {
    await PendingAction.updateOne({ _id: pendingId, ownerId, status: "PROCESSING" }, { $set: { status: "PENDING" } });
    throw error;
  }
}

async function cancelPendingAction(ownerIdValue, pendingId) {
  const ownerId = ownerObjectId(ownerIdValue);
  const pending = await PendingAction.findOneAndUpdate({ _id: pendingId, ownerId, status: "PENDING" }, { $set: { status: "CANCELLED" } }, { returnDocument: "after" });
  if (!pending) throw new ledger.LedgerError("Pending action not found", 404, "PENDING_NOT_FOUND");
  return pending;
}

async function handlePendingReply(ownerIdValue, text, context = {}) {
  const ownerId = ownerObjectId(ownerIdValue);
  const pending = await PendingAction.findOne({ ownerId, status: "PENDING" }).sort({ createdAt: -1 });
  if (!pending) return context.analysis ? processAnalysis(ownerId, context.job || { kind: "TEXT", transcript: text }, context.analysis) : { status: "NO_PENDING", reply: "" };
  if (pending.expiresAt <= new Date()) {
    pending.status = "EXPIRED";
    await pending.save();
    return context.analysis ? processAnalysis(ownerId, context.job || { kind: "TEXT", transcript: text }, context.analysis) : { status: "EXPIRED", reply: "Pehla confirmation expire ho gaya. Naya command bhejein." };
  }
  const answer = String(text).trim().toLocaleLowerCase("en-IN");
  if (["nahi", "nahin", "no", "cancel"].includes(answer)) {
    await cancelPendingAction(ownerId, pending._id);
    return { status: "CANCELLED", reply: "Theek hai, entry cancel kar di." };
  }
  if (pending.proposal.missing === "amount" && ["haan", "ha", "yes", "theek hai", "ok"].includes(answer)) {
    return { status: "AWAITING_CONFIRMATION", reply: pending.prompt };
  }
  if (pending.options.length && /^[12]$/.test(answer) === false && ["haan", "ha", "yes", "theek hai", "ok"].includes(answer)) {
    return { status: "AWAITING_CONFIRMATION", reply: pending.prompt };
  }
  if (pending.proposal.missing === "amount") {
    let amountPaise = context.analysis?.parserAmountPaise;
    if (!Number.isSafeInteger(amountPaise)) {
      const numeric = String(text).match(/(?:₹|rs\.?\s*)?([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i);
      if (numeric) amountPaise = Math.round(Number(numeric[1].replace(/,/g, "")) * 100);
    }
    if (Number.isSafeInteger(amountPaise) && amountPaise > 0) {
      return confirmPendingAction(ownerId, pending._id, { amountPaise, job: context.job, by: context.by });
    }
    if (typeof context.reparse === "function") {
      const parsed = await context.reparse(text);
      if (Number.isSafeInteger(parsed?.analysis?.parserAmountPaise) && parsed.analysis.parserAmountPaise > 0) {
        return confirmPendingAction(ownerId, pending._id, { amountPaise: parsed.analysis.parserAmountPaise, job: context.job, by: context.by });
      }
    }
  }
  let contactId = null;
  if (pending.options.length && /^[12]$/.test(answer)) {
    const option = pending.options[Number(answer) - 1];
    if (!option) return { status: "AWAITING_CONFIRMATION", reply: pending.prompt };
    contactId = option.contactId;
  } else if (!["haan", "ha", "yes", "theek hai", "ok", "1"].includes(answer)) {
    pending.status = "EXPIRED";
    await pending.save();
    if (typeof context.reparse === "function") return context.reparse(text);
    if (context.analysis) return processAnalysis(ownerId, context.job || { kind: "TEXT", transcript: text }, context.analysis);
    return { status: "EXPIRED", reply: "Confirmation expire kar di. Naya command parse karke bhejein." };
  }
  const result = await confirmPendingAction(ownerId, pending._id, { contactId, job: context.job, by: context.by });
  return result;
}

export { processAnalysis, confirmPendingAction, cancelPendingAction, handlePendingReply, saveVoiceNote, executeProposal, formatMoney, balancePhrase };
