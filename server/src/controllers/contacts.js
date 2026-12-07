import { z } from "zod";
import Contact from "../models/Contact.js";

const contactSchema = z.object({
  name: z.string().trim().min(1).max(80),
  aliases: z.array(z.string().trim().min(1).max(80)).max(20).optional().default([]),
  phone: z.string().trim().max(40).optional().default("")
});

const listContactsSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).default("")
});

const normalizeName = (value) => value
  .normalize("NFKC")
  .toLowerCase()
  .replace(/[^\p{L}\p{N}\s]/gu, "")
  .replace(/\s+/g, " ")
  .trim();

export const listContacts = async (req, res) => {
  const { page, limit, search } = listContactsSchema.parse(req.query);
  const filter = { ownerId: req.ownerId };
  if (search) {
    const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ name: regex }, { aliases: regex }, { phone: regex }];
  }
  const [items, total] = await Promise.all([
    Contact.find(filter).sort({ name: 1 }).skip((page - 1) * limit).limit(limit).lean(),
    Contact.countDocuments(filter)
  ]);
  res.json({
    success: true,
    data: { items, page, limit, total, totalPages: Math.ceil(total / limit) },
    message: "Contacts fetched"
  });
};

export const createContact = async (req, res) => {
  const input = contactSchema.parse(req.body);
  const normalizedName = normalizeName(input.name);
  const existing = await Contact.findOne({ ownerId: req.ownerId, normalizedName });
  if (existing) {
    return res.status(409).json({
      success: false,
      error: { code: "CONTACT_EXISTS", message: "A contact with this name already exists" }
    });
  }
  try {
    const contact = await Contact.create({
      ownerId: req.ownerId,
      name: input.name,
      aliases: input.aliases,
      phone: input.phone,
      normalizedName
    });
    return res.status(201).json({ success: true, data: contact, message: "Contact created" });
  } catch (error) {
    if (error.code !== 11000) throw error;
    return res.status(409).json({
      success: false,
      error: { code: "CONTACT_EXISTS", message: "A contact with this name already exists" }
    });
  }
};

export const updateContact = async (req, res) => {
  const schema = z.object({
    name: z.string().trim().min(1).max(80).optional(),
    phone: z.string().trim().max(40).optional(),
    aliases: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
    isActive: z.boolean().optional()
  }).strict();
  const input = schema.parse(req.body);
  const contact = await Contact.findOne({ _id: req.params.id, ownerId: req.ownerId });
  if (!contact) return res.status(404).json({
    success: false,
    error: { code: "NOT_FOUND", message: "Contact not found" }
  });

  if (input.name) {
    contact.name = input.name;
    contact.normalizedName = normalizeName(input.name);
  }
  if (input.phone !== undefined) contact.phone = input.phone;
  if (input.aliases !== undefined) contact.aliases = input.aliases;
  if (input.isActive !== undefined) contact.isActive = input.isActive;
  try {
    await contact.save();
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({
      success: false,
      error: { code: "CONTACT_EXISTS", message: "A contact with this name or phone already exists" }
    });
    throw error;
  }
  res.json({ success: true, data: contact, message: "Contact updated" });
};
