import "dotenv/config";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { env } from "../src/config/env.js";
import Owner from "../src/models/Owner.js";
import Contact from "../src/models/Contact.js";
import Entry from "../src/models/Entry.js";
import VoiceNote from "../src/models/VoiceNote.js";

const seedEmail = "owner@munim.local";
const names = [
  "Raman", "Naman", "Amit", "Priya", "Suresh", "Geeta", "Rahul", "Pooja", "Imran", "Kavita",
  "Arjun", "Meera", "Vikas", "Anjali", "Deepak", "Rekha", "Mohit", "Neha", "Sanjay", "Ritu",
  "Karan", "Shalini", "Rajesh", "Sunita", "Manoj"
];

try {
  await mongoose.connect(env.MONGO_URI);
  const existingOwner = await Owner.findOne();
  if (existingOwner && existingOwner.email !== seedEmail) {
    throw new Error(`Refusing to seed over existing owner ${existingOwner.email}`);
  }

  const owner = await Owner.findOneAndUpdate(
    { email: seedEmail },
    {
      $set: {
        name: "Munim Owner",
        passwordHash: await bcrypt.hash("Munim@123", 12),
        waNumber: "919999999999",
        whitelist: [{ number: "919999999999", role: "owner", requiresApproval: false }]
      }
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
  );

  const contacts = [];
  for (const [index, name] of names.entries()) {
    const contact = await Contact.findOneAndUpdate(
      { ownerId: owner._id, normalizedName: name.toLowerCase() },
      {
        $set: {
          name,
          aliases: index < 2 ? [name === "Raman" ? "Ramu" : "Namu"] : [],
          phone: `919800000${String(index).padStart(3, "0")}`,
          isActive: true
        },
        $setOnInsert: { ownerId: owner._id, normalizedName: name.toLowerCase(), balancePaise: 0 }
      },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
    );
    contacts.push(contact);
  }

  await Entry.deleteMany({ ownerId: owner._id, note: /^Seed entry \d+$/ });
  const entries = Array.from({ length: 150 }, (_, index) => {
    const contact = contacts[index % contacts.length];
    const credit = index % 3 !== 0;
    return {
      ownerId: owner._id,
      contactId: contact._id,
      type: credit ? "CREDIT" : "PAYMENT_RECEIVED",
      amountPaise: (index + 1) * 100,
      direction: credit ? 1 : -1,
      note: `Seed entry ${index + 1}`,
      date: new Date(Date.now() - index * 86400000),
      source: index % 4 === 0 ? "VOICE" : "MANUAL",
      by: "owner"
    };
  });
  await Entry.insertMany(entries);

  for (const contact of contacts) {
    const [balance] = await Entry.aggregate([
      { $match: { ownerId: owner._id, contactId: contact._id } },
      { $group: {
        _id: null,
        balancePaise: { $sum: { $multiply: ["$amountPaise", "$direction"] } },
        lastEntryAt: { $max: "$date" }
      } }
    ]);
    await Contact.updateOne({ _id: contact._id, ownerId: owner._id }, {
      $set: { balancePaise: balance?.balancePaise || 0, lastEntryAt: balance?.lastEntryAt || null }
    });
  }
  await VoiceNote.deleteMany({ ownerId: owner._id, waMessageId: /^seed-voice-/ });
  await VoiceNote.insertMany(Array.from({ length: 15 }, (_, index) => ({
    ownerId: owner._id,
    waMessageId: `seed-voice-${index + 1}`,
    from: "919999999999",
    kind: index % 3 === 0 ? "VOICE" : "TEXT",
    transcript: index % 3 === 0
      ? `${names[index % names.length]} ko sau rupaye udhaar`
      : `${names[index % names.length]} ka balance`,
    sttConfidence: index % 3 === 0 ? 0.9 : 1,
    llmJson: { intent: "ADD_CREDIT", name: names[index % names.length], confidence: 0.9 },
    parserAmountPaise: index % 3 === 0 ? 10000 : null,
    status: "APPLIED",
    latencyMs: { stt: index % 3 === 0 ? 120 : 0, llm: 80, db: 20, total: 220 }
  })));

  const seededEntryCount = await Entry.countDocuments({ ownerId: owner._id, note: /^Seed entry \d+$/ });
  console.log(JSON.stringify({
    owner: { email: owner.email, password: "Munim@123" },
    contacts: contacts.length,
    entries: seededEntryCount
  }, null, 2));
} finally {
  await mongoose.disconnect();
}
