import mongoose from "mongoose";
import Contact from "../models/Contact.js";
import Entry from "../models/Entry.js";

const DIRECTIONS = Object.freeze({
  CREDIT: 1, ADD_CREDIT: 1,
  PAYMENT_MADE: 1,
  PAYMENT_RECEIVED: -1,
  DEBIT: -1, ADD_DEBIT: -1,
});

class LedgerError extends Error {
  constructor(message, statusCode = 400, code = "LEDGER_ERROR") {
    super(message);
    this.name = "LedgerError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

function assertAmount(amountPaise) {
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    throw new LedgerError("amountPaise must be a positive safe integer", 400, "INVALID_AMOUNT");
  }
}

function isTransactionUnsupported(error) {
  const text = `${error?.message || ""} ${error?.codeName || ""}`.toLowerCase();
  return error?.code === 20 || error?.codeName === "IllegalOperation" ||
    text.includes("transaction numbers are only allowed") ||
    text.includes("does not support retryable writes") ||
    text.includes("transactions are not supported");
}

async function runInTransaction(work, fallback) {
  const session = await mongoose.startSession();
  try {
    let value;
    try {
      await session.withTransaction(async () => { value = await work(session); });
      return value;
    } catch (error) {
      if (!isTransactionUnsupported(error)) throw error;
      return await fallback();
    }
  } finally {
    await session.endSession();
  }
}

async function rebuildBalance(contactId, ownerId) {
  const filter = { _id: contactId };
  if (ownerId) filter.ownerId = ownerId;
  const totals = await Entry.aggregate([
    { $match: { contactId: new mongoose.Types.ObjectId(String(contactId)), ...(ownerId ? { ownerId: new mongoose.Types.ObjectId(String(ownerId)) } : {}) } },
    { $group: { _id: null, balancePaise: { $sum: { $multiply: ["$direction", "$amountPaise"] } }, lastEntryAt: { $max: "$date" } } },
  ]);
  const balancePaise = totals[0]?.balancePaise || 0;
  await Contact.updateOne(filter, { $set: { balancePaise, lastEntryAt: totals[0]?.lastEntryAt || null } });
  return balancePaise;
}

async function ensureContact(contactId, ownerId, session) {
  const query = Contact.findOne({ _id: contactId, ownerId });
  const contact = session ? await query.session(session) : await query;
  if (!contact) throw new LedgerError("Contact not found", 404, "CONTACT_NOT_FOUND");
  return contact;
}

async function addEntry(input) {
  const { ownerId, contactId, type, amountPaise, note = "", source = "MANUAL", by = "owner", voiceNoteId = null } = input;
  if (!ownerId || !contactId) throw new LedgerError("ownerId and contactId are required");
  assertAmount(amountPaise);
  const direction = DIRECTIONS[type];
  if (!direction) throw new LedgerError(`Unsupported entry type: ${type}`);
  if (!mongoose.isValidObjectId(ownerId) || !mongoose.isValidObjectId(contactId)) throw new LedgerError("Invalid ownerId or contactId");

  const create = async (session) => {
    await ensureContact(contactId, ownerId, session);
    const [entry] = await Entry.create([{
      ownerId, contactId, type: type === "ADD_CREDIT" ? "CREDIT" : type === "ADD_DEBIT" ? "DEBIT" : type,
      amountPaise, direction, note, source, by: String(by), voiceNoteId,
    }], session ? { session } : {});
    if (session) {
      await Contact.updateOne({ _id: contactId, ownerId }, { $inc: { balancePaise: direction * amountPaise }, $set: { lastEntryAt: entry.date } }, { session });
    }
    return entry;
  };

  return runInTransaction(create, async () => {
    await ensureContact(contactId, ownerId);
    const entry = await create(null);
    await rebuildBalance(contactId, ownerId);
    return entry;
  });
}

async function getBalance(contactId, ownerId) {
  if (!mongoose.isValidObjectId(contactId) || !mongoose.isValidObjectId(ownerId)) throw new LedgerError("Invalid contactId or ownerId");
  await ensureContact(contactId, ownerId);
  const totals = await Entry.aggregate([
    { $match: { contactId: new mongoose.Types.ObjectId(String(contactId)), ownerId: new mongoose.Types.ObjectId(String(ownerId)) } },
    { $group: { _id: null, balancePaise: { $sum: { $multiply: ["$direction", "$amountPaise"] } } } },
  ]);
  return totals[0]?.balancePaise || 0;
}

async function undoEntry(entryId, ownerId, metadata = {}) {
  if (!mongoose.isValidObjectId(entryId) || !mongoose.isValidObjectId(ownerId)) throw new LedgerError("Invalid entryId or ownerId");
  const doUndo = async (session) => {
    const query = Entry.findOne({ _id: entryId, ownerId });
    const original = session ? await query.session(session) : await query;
    if (!original) throw new LedgerError("Entry not found", 404, "ENTRY_NOT_FOUND");
    if (original.type === "REVERSAL") throw new LedgerError("A reversal cannot be undone", 409, "REVERSAL_CANNOT_BE_UNDONE");
    const existingReversalQuery = Entry.findOne({ reversesEntryId: original._id });
    const existingReversal = session ? await existingReversalQuery.session(session) : await existingReversalQuery;
    const alreadyUndone = Boolean(existingReversal);
    if (alreadyUndone) throw new LedgerError("Entry has already been undone", 409, "ALREADY_UNDONE");
    await ensureContact(original.contactId, ownerId, session);
    const [reversal] = await Entry.create([{
      ownerId, contactId: original.contactId, type: "REVERSAL", amountPaise: original.amountPaise,
      direction: -original.direction, note: metadata.note || `Reversal of ${original._id}`,
      source: metadata.source || original.source, by: String(metadata.by || "owner"),
      voiceNoteId: metadata.voiceNoteId || original.voiceNoteId, reversesEntryId: original._id,
    }], session ? { session } : {});
    if (session) await Contact.updateOne({ _id: original.contactId, ownerId }, { $inc: { balancePaise: -original.direction * original.amountPaise }, $set: { lastEntryAt: reversal.date } }, { session });
    return { entry: reversal, original };
  };

  try {
    const result = await runInTransaction(doUndo, async () => {
      const result = await doUndo(null);
      await rebuildBalance(result.original.contactId, ownerId);
      return result;
    });
    return { ...result, balancePaise: await getBalance(result.original.contactId, ownerId) };
  } catch (error) {
    if (error?.code === 11000 || error?.codeName === "DuplicateKey") throw new LedgerError("Entry has already been undone", 409, "ALREADY_UNDONE");
    throw error;
  }
}

async function getTotals(ownerId) {
  if (!mongoose.isValidObjectId(ownerId)) throw new LedgerError("Invalid ownerId");
  const [totals] = await Entry.aggregate([
    { $match: { ownerId: new mongoose.Types.ObjectId(String(ownerId)) } },
    { $group: { _id: "$contactId", balancePaise: { $sum: { $multiply: ["$direction", "$amountPaise"] } } } },
    { $group: {
      _id: null,
      netPaise: { $sum: "$balancePaise" },
      lenaPaise: { $sum: { $cond: [{ $gt: ["$balancePaise", 0] }, "$balancePaise", 0] } },
      denaPaise: { $sum: { $cond: [{ $lt: ["$balancePaise", 0] }, { $abs: "$balancePaise" }, 0] } },
    } },
  ]);
  return { lenaPaise: totals?.lenaPaise || 0, denaPaise: totals?.denaPaise || 0, netPaise: totals?.netPaise || 0 };
}

export { DIRECTIONS, LedgerError, addEntry, getBalance, undoEntry, getTotals, rebuildBalance, isTransactionUnsupported };
