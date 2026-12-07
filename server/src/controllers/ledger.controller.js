import mongoose from "mongoose";
import { z } from "zod";
import fs from "node:fs";
import path from "node:path";
import Contact from "../models/Contact.js";
import Entry from "../models/Entry.js";
import VoiceNote from "../models/VoiceNote.js";
import PendingAction from "../models/PendingAction.js";
import Owner from "../models/Owner.js";
import Reminder from "../models/Reminder.js";
import * as ledger from "../services/ledger.service.js";
import * as apply from "../pipeline/apply.js";
import { analyze } from "../pipeline/index.js";

const entryBody = z.object({
  type: z.enum(["CREDIT", "ADD_CREDIT", "PAYMENT_RECEIVED", "DEBIT", "ADD_DEBIT", "PAYMENT_MADE"]),
  amountPaise: z.number().int().positive().safe(),
  note: z.string().trim().max(500).optional().default(""),
}).strict();
const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sort: z.string().max(100).optional(),
  search: z.string().max(200).optional(),
  status: z.enum(["RECEIVED", "TRANSCRIBED", "PARSED", "APPLIED", "AWAITING_CONFIRMATION", "FAILED"]).optional(),
}).passthrough();

function ownerIdOf(req) {
  return req.ownerId || req.user?.ownerId || req.user?._id || req.user?.id;
}

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function parseListQuery(req, res) {
  const parsed = listQuery.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: { code: "VALIDATION_ERROR", message: "Invalid pagination or filter", details: parsed.error.issues } });
    return null;
  }
  const { page, limit } = parsed.data;
  return { page, limit, skip: (page - 1) * limit, status: parsed.data.status };
}

function invalidId(id) {
  return !mongoose.isValidObjectId(id);
}

async function listEntries(req, res) {
  const ownerId = ownerIdOf(req);
  const paging = parseListQuery(req, res);
  if (!paging) return undefined;
  if (invalidId(req.params.id)) throw new ledger.LedgerError("Invalid contact id");
  const contact = await Contact.findOne({ _id: req.params.id, ownerId }).select("_id");
  if (!contact) throw new ledger.LedgerError("Contact not found", 404, "CONTACT_NOT_FOUND");
  const { page, limit, skip } = paging;
  const [items, total, balancePaise] = await Promise.all([
    Entry.find({ ownerId, contactId: contact._id }).sort({ date: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    Entry.countDocuments({ ownerId, contactId: contact._id }),
    ledger.getBalance(contact._id, ownerId),
  ]);
  return res.json({ success: true, data: { items, balancePaise, page, limit, total, totalPages: Math.ceil(total / limit) } });
}

async function addManualEntry(req, res) {
  const ownerId = ownerIdOf(req);
  if (invalidId(req.params.id)) throw new ledger.LedgerError("Invalid contact id");
  const parsed = entryBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: { code: "VALIDATION_ERROR", message: "Invalid entry", details: parsed.error.issues } });
  const entry = await ledger.addEntry({ ownerId, contactId: req.params.id, ...parsed.data, source: "MANUAL", by: String(ownerId) });
  const balancePaise = await ledger.getBalance(req.params.id, ownerId);
  return res.status(201).json({ success: true, data: { entry, balancePaise }, message: "Ledger entry added" });
}

async function undo(req, res) {
  const ownerId = ownerIdOf(req);
  if (invalidId(req.params.id)) throw new ledger.LedgerError("Invalid entry id");
  const result = await ledger.undoEntry(req.params.id, ownerId, { by: String(ownerId), source: "MANUAL" });
  return res.json({ success: true, data: result, message: "Entry reversed" });
}

async function listVoiceNotes(req, res) {
  const ownerId = ownerIdOf(req);
  const paging = parseListQuery(req, res);
  if (!paging) return undefined;
  const { page, limit, skip, status } = paging;
  const filter = { ownerId };
  if (status) filter.status = status;
  const [items, total] = await Promise.all([
    VoiceNote.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    VoiceNote.countDocuments(filter),
  ]);
  return res.json({ success: true, data: { items, page, limit, total, totalPages: Math.ceil(total / limit) } });
}

async function listPending(req, res) {
  const ownerId = ownerIdOf(req);
  const items = await PendingAction.find({ ownerId, status: "PENDING", expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 }).lean();
  return res.json({ success: true, data: { items } });
}

async function confirmPending(req, res) {
  const ownerId = ownerIdOf(req);
  if (invalidId(req.params.id)) throw new ledger.LedgerError("Invalid pending action id");
  const schema = z.object({
    contactId: z.string().refine(mongoose.isValidObjectId).optional(),
    amountPaise: z.number().int().positive().safe().optional()
  }).strict();
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ success: false, error: { code: "VALIDATION_ERROR", message: "Invalid confirmation", details: parsed.error.issues } });
  const result = await apply.confirmPendingAction(ownerId, req.params.id, { ...parsed.data, by: String(ownerId) });
  return res.json({ success: true, data: result, message: result.reply || "Pending action confirmed" });
}

async function cancelPending(req, res) {
  const ownerId = ownerIdOf(req);
  if (invalidId(req.params.id)) throw new ledger.LedgerError("Invalid pending action id");
  const pending = await apply.cancelPendingAction(ownerId, req.params.id);
  return res.json({ success: true, data: { pending }, message: "Pending action cancelled" });
}

async function getVoiceNote(req, res) {
  const ownerId = ownerIdOf(req);
  if (invalidId(req.params.id)) throw new ledger.LedgerError("Invalid voice note id");
  const voiceNote = await VoiceNote.findOne({ _id: req.params.id, ownerId }).lean();
  if (!voiceNote) throw new ledger.LedgerError("Voice note not found", 404, "VOICE_NOTE_NOT_FOUND");
  return res.json({ success: true, data: voiceNote });
}

async function streamVoiceAudio(req, res) {
  const ownerId = ownerIdOf(req);
  if (invalidId(req.params.id)) throw new ledger.LedgerError("Invalid voice note id");
  const voiceNote = await VoiceNote.findOne({ _id: req.params.id, ownerId }).select("audioPath").lean();
  if (!voiceNote?.audioPath) throw new ledger.LedgerError("Audio not found", 404, "AUDIO_NOT_FOUND");
  const storageRoot = path.resolve(process.cwd(), "storage", "audio");
  const audioPath = path.resolve(String(voiceNote.audioPath));
  if (audioPath !== storageRoot && !audioPath.startsWith(`${storageRoot}${path.sep}`)) {
    throw new ledger.LedgerError("Audio path is not allowed", 404, "AUDIO_NOT_FOUND");
  }
  if (!fs.existsSync(audioPath)) throw new ledger.LedgerError("Audio not found", 404, "AUDIO_NOT_FOUND");

  const stat = fs.statSync(audioPath);
  const contentType = audioPath.endsWith(".wav") ? "audio/wav" : audioPath.endsWith(".mp3") ? "audio/mpeg" : "audio/ogg";
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Content-Type", contentType);
  const range = req.headers.range;
  if (!range) {
    res.setHeader("Content-Length", stat.size);
    return fs.createReadStream(audioPath).pipe(res);
  }
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match) return res.status(416).setHeader("Content-Range", `bytes */${stat.size}`).end();
  const start = match[1] ? Number(match[1]) : 0;
  const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= stat.size) {
    return res.status(416).setHeader("Content-Range", `bytes */${stat.size}`).end();
  }
  res.status(206);
  res.setHeader("Content-Range", `bytes ${start}-${end}/${stat.size}`);
  res.setHeader("Content-Length", end - start + 1);
  return fs.createReadStream(audioPath, { start, end }).pipe(res);
}

async function rerunVoiceNote(req, res) {
  const ownerId = ownerIdOf(req);
  if (invalidId(req.params.id)) throw new ledger.LedgerError("Invalid voice note id");
  const voiceNote = await VoiceNote.findOne({ _id: req.params.id, ownerId });
  if (!voiceNote) throw new ledger.LedgerError("Voice note not found", 404, "VOICE_NOTE_NOT_FOUND");
  const schema = z.object({
    transcript: z.string().trim().max(5000).optional(),
    confirmed: z.boolean().optional().default(false)
  }).strict();
  const input = schema.parse(req.body || {});
  const transcript = input.transcript ?? voiceNote.transcript;
  const knownNames = (await Contact.find({ ownerId }).select("name aliases").lean()).flatMap((contact) => [contact.name, ...(contact.aliases || [])]);
  const analysis = await analyze({ ownerId, kind: "TEXT", text: transcript }, knownNames);
  if (!input.confirmed) {
    return res.json({ success: true, data: { dryRun: true, voiceNoteId: voiceNote._id, analysis }, message: "Re-run completed without changing the ledger" });
  }
  const owner = await Owner.findById(ownerId).select("settings");
  const result = await apply.processAnalysis(ownerId, {
    waMessageId: voiceNote.waMessageId,
    voiceNoteId: voiceNote._id,
    kind: "TEXT",
    from: voiceNote.from,
  }, { ...analysis, settings: owner.settings }, { confirmed: true });
  return res.json({ success: true, data: result, message: "Re-run applied" });
}

async function getSettings(req, res) {
  const owner = await Owner.findById(ownerIdOf(req)).select("settings waNumber");
  return res.json({ success: true, data: owner.settings });
}

async function updateSettings(req, res) {
  const schema = z.object({
    confThreshold: z.number().min(0).max(1).optional(),
    bigAmountPaise: z.number().int().positive().safe().optional(),
    model: z.string().trim().min(1).max(100).optional(),
    sttModel: z.string().trim().min(1).max(100).optional(),
    replyStyle: z.string().trim().max(40).optional()
  }).strict();
  const input = schema.parse(req.body);
  const owner = await Owner.findById(ownerIdOf(req));
  owner.settings = { ...owner.settings.toObject(), ...input };
  await owner.save();
  return res.json({ success: true, data: owner.settings, message: "Settings updated" });
}

async function agingReport(req, res) {
  const ownerId = ownerIdOf(req);
  const contacts = await Contact.find({ ownerId, isActive: true }).sort({ balancePaise: -1 }).lean();
  const aging = { "0-30": 0, "31-60": 0, "61-90": 0, "90+": 0 };
  for (const contact of contacts) {
    if (contact.balancePaise <= 0) continue;
    const ageMs = contact.lastEntryAt ? Date.now() - new Date(contact.lastEntryAt).getTime() : Number.POSITIVE_INFINITY;
    const days = Number.isFinite(ageMs) ? Math.floor(ageMs / 86400000) : 9999;
    const bucket = days <= 30 ? "0-30" : days <= 60 ? "31-60" : days <= 90 ? "61-90" : "90+";
    aging[bucket] += contact.balancePaise;
  }
  return res.json({ success: true, data: { aging, contacts: contacts.map((contact) => ({ id: contact._id, name: contact.name, balancePaise: contact.balancePaise })) } });
}

async function monthlyReport(req, res) {
  const ownerId = ownerIdOf(req);
  const entries = await Entry.find({ ownerId }).lean();
  const months = new Map();
  for (const entry of entries) {
    const date = new Date(entry.date);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    const row = months.get(key) || { month: key, lenaPaise: 0, denaPaise: 0, entries: 0 };
    if (entry.direction > 0) row.lenaPaise += entry.amountPaise;
    else row.denaPaise += entry.amountPaise;
    row.entries += 1;
    months.set(key, row);
  }
  return res.json({ success: true, data: { items: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)) } });
}

async function exportCsv(req, res) {
  const ownerId = ownerIdOf(req);
  const entries = await Entry.find({ ownerId }).populate("contactId", "name").sort({ date: -1 }).lean();
  const escapeCsv = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const lines = ["date,contact,type,direction,amount_paise,note"];
  for (const entry of entries) {
    lines.push([
      entry.date?.toISOString(), entry.contactId?.name, entry.type, entry.direction, entry.amountPaise, entry.note
    ].map(escapeCsv).join(","));
  }
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="munim-ledger.csv"');
  return res.send(lines.join("\n"));
}

async function previewReminder(req, res) {
  const ownerId = ownerIdOf(req);
  const schema = z.object({ contactId: z.string().refine(mongoose.isValidObjectId) }).strict();
  const input = schema.parse(req.body);
  const contact = await Contact.findOne({ _id: input.contactId, ownerId });
  if (!contact) throw new ledger.LedgerError("Contact not found", 404, "CONTACT_NOT_FOUND");
  const balancePaise = await ledger.getBalance(contact._id, ownerId);
  if (balancePaise <= 0) return res.json({ success: true, data: { contactId: contact._id, text: "Abhi koi lena baaki nahi hai.", balancePaise }, message: "No reminder needed" });
  const text = `Namaste ${contact.name}, aapka Munim AI khata baaki hai: Rs ${Math.floor(balancePaise / 100).toLocaleString("en-IN")}. Kripya review kijiye.`;
  return res.json({ success: true, data: { contactId: contact._id, text, balancePaise } });
}

async function sendReminder(req, res) {
  const ownerId = ownerIdOf(req);
  const schema = z.object({
    contactId: z.string().refine(mongoose.isValidObjectId),
    text: z.string().trim().min(1).max(1000),
    confirmed: z.literal(true)
  }).strict();
  const input = schema.parse(req.body);
  const contact = await Contact.findOne({ _id: input.contactId, ownerId });
  if (!contact) throw new ledger.LedgerError("Contact not found", 404, "CONTACT_NOT_FOUND");
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const recent = await Reminder.findOne({ ownerId, contactId: contact._id, sentAt: { $gt: since } }).sort({ sentAt: -1 });
  if (recent) throw new ledger.LedgerError("A reminder was already sent to this contact in the last 24 hours", 409, "REMINDER_LIMIT");
  const reminder = await Reminder.create({ ownerId, contactId: contact._id, text: input.text, sentAt: new Date() });
  return res.json({ success: true, data: reminder, message: "Reminder confirmation recorded" });
}

export { asyncRoute, listEntries, addManualEntry, undo, listVoiceNotes, listPending, confirmPending, cancelPending, getVoiceNote, streamVoiceAudio, rerunVoiceNote, getSettings, updateSettings, agingReport, monthlyReport, exportCsv, previewReminder, sendReminder };
