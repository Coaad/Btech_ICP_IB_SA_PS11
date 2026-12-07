import { beforeAll, afterAll, beforeEach, describe, expect, it } from "vitest";

import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import Contact from "../src/models/Contact.js";
import Entry from "../src/models/Entry.js";
import PendingAction from "../src/models/PendingAction.js";
import VoiceNote from "../src/models/VoiceNote.js";
import * as ledger from "../src/services/ledger.service.js";
import { processAnalysis, handlePendingReply } from "../src/pipeline/apply.js";

let mongo;
let ownerId;

async function makeContact(name, aliases = []) {
  const normalizedName = name.toLowerCase();
  return Contact.create({ ownerId, name, aliases, normalizedName });
}

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Promise.all([Contact, Entry, PendingAction, VoiceNote].map((model) => model.init()));
});

beforeEach(async () => {
  await Promise.all([Contact, Entry, PendingAction, VoiceNote].map((model) => model.deleteMany({})));
  ownerId = new mongoose.Types.ObjectId();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

describe("append-only ledger", () => {
  it("derives balance after credit and partial payment", async () => {
    const contact = await makeContact("Naman");
    await ledger.addEntry({ ownerId, contactId: contact._id, type: "CREDIT", amountPaise: 10000 });
    await ledger.addEntry({ ownerId, contactId: contact._id, type: "PAYMENT_RECEIVED", amountPaise: 3500 });
    expect(await ledger.getBalance(contact._id, ownerId)).toBe(6500);
    expect((await Contact.findById(contact._id)).balancePaise).toBe(6500);
  });

  it("undo adds a reversal and restores the previous balance", async () => {
    const contact = await makeContact("Naman");
    const original = await ledger.addEntry({ ownerId, contactId: contact._id, type: "CREDIT", amountPaise: 12500 });
    const undone = await ledger.undoEntry(original._id, ownerId);
    expect(undone.entry.type).toBe("REVERSAL");
    expect(undone.entry.direction).toBe(-1);
    expect(String(undone.entry.reversesEntryId)).toBe(String(original._id));
    expect(await Entry.countDocuments({ contactId: contact._id })).toBe(2);
    expect(await ledger.getBalance(contact._id, ownerId)).toBe(0);
  });

  it("rejects a second undo", async () => {
    const contact = await makeContact("Naman");
    const original = await ledger.addEntry({ ownerId, contactId: contact._id, type: "CREDIT", amountPaise: 100 });
    await ledger.undoEntry(original._id, ownerId);
    await expect(ledger.undoEntry(original._id, ownerId)).rejects.toMatchObject({ code: "ALREADY_UNDONE", statusCode: 409 });
  });
});

describe("analysis decisions", () => {
  it("creates a pending action for an amount over the configured threshold", async () => {
    const result = await processAnalysis(ownerId, { waMessageId: "big-amount-1", kind: "TEXT", transcript: "Naman ko 6000 udhaar" }, {
      transcript: "Naman ko 6000 udhaar", llm: { intent: "ADD_CREDIT", name: "Naman", amountPaise: 600000, confidence: 1 },
      parserAmountPaise: 600000, sttConf: 1, settings: { confThreshold: 0.75, bigAmountPaise: 500000 },
    });
    expect(result.status).toBe("AWAITING_CONFIRMATION");
    expect(result.pendingAction.prompt.toLowerCase()).toContain("confirm");
    expect(result.pendingAction.expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(await Contact.countDocuments({ ownerId })).toBe(0);
    const confirmed = await handlePendingReply(ownerId, "haan");
    expect(confirmed.status).toBe("APPLIED");
    expect(await Entry.countDocuments({ ownerId, type: "CREDIT", amountPaise: 600000 })).toBe(1);
  });

  it("creates two options for an ambiguous Raman/Naman match", async () => {
    await makeContact("Raman");
    await makeContact("Naman", ["Raman"]);
    const result = await processAnalysis(ownerId, { waMessageId: "ambiguous-1", kind: "VOICE" }, {
      transcript: "Raman ko 100 udhaar", llm: { intent: "ADD_CREDIT", name: "Raman", amountPaise: 10000, confidence: 1 },
      parserAmountPaise: 10000, sttConf: 1,
    });
    expect(result.status).toBe("AWAITING_CONFIRMATION");
    expect(result.pendingAction.options.map((option) => option.name)).toEqual(["Raman", "Naman"]);
    expect(result.pendingAction.prompt).toContain("1) Raman  2) Naman");
  });
});
