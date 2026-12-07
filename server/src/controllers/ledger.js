import { z } from "zod";
import Entry from "../models/Entry.js";
import Contact from "../models/Contact.js";
import { addEntry, undoEntry, getBalance } from "../services/ledger.service.js";

const entrySchema = z.object({
  type: z.enum(["ADD_CREDIT", "PAYMENT_RECEIVED", "ADD_DEBIT", "PAYMENT_MADE"]),
  amountPaise: z.number().int().positive(),
  note: z.string().max(500).optional().default(""),
  date: z.string().datetime().optional()
});

export const listEntries = async (req, res) => {
  const contact = await Contact.findOne({ _id: req.params.id, ownerId: req.ownerId }).lean();
  if (!contact) return res.status(404).json({
    success: false,
    error: { code: "NOT_FOUND", message: "Contact not found" }
  });
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  const filter = { ownerId: req.ownerId, contactId: contact._id };
  const [items, total] = await Promise.all([
    Entry.find(filter).sort({ date: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Entry.countDocuments(filter)
  ]);
  res.json({
    success: true,
    data: {
      items,
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      balancePaise: await getBalance(contact._id, req.ownerId)
    },
    message: "Khata fetched"
  });
};

export const createEntry = async (req, res) => {
  const input = entrySchema.parse(req.body);
  const entry = await addEntry({
    ownerId: req.ownerId,
    contactId: req.params.id,
    type: input.type,
    amountPaise: input.amountPaise,
    note: input.note,
    source: "manual",
    by: "owner"
  });
  res.status(201).json({ success: true, data: entry, message: "Entry added" });
};

export const undoEntryRoute = async (req, res) => {
  const reversal = await undoEntry(req.params.id, req.ownerId);
  res.status(201).json({ success: true, data: reversal, message: "Entry reversed" });
};
