import "dotenv/config";
import mongoose from "mongoose";
import { env } from "../src/config/env.js";
import Owner from "../src/models/Owner.js";
import Contact from "../src/models/Contact.js";
import { processJob } from "../src/orchestrator.js";
import { getBalance } from "../src/services/ledger.service.js";

const apiBaseUrl = `http://127.0.0.1:${env.PORT}/api/v1`;

const request = async (path, { method = "GET", token, body } = {}) => {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(`${method} ${path} failed (${response.status}): ${payload.error?.message || "Request failed"}`);
  }
  return payload.data;
};

try {
  await mongoose.connect(env.MONGO_URI);
  const owner = await Owner.findOne({ email: "owner@munim.local" });
  if (!owner) throw new Error("Run npm run seed before the smoke test");
  const naman = await Contact.findOne({ ownerId: owner._id, normalizedName: "naman" });
  if (!naman) throw new Error("Seed contact Naman was not found");

  const login = await request("/auth/login", {
    method: "POST",
    body: { email: owner.email, password: "Munim@123" }
  });
  const token = login.accessToken;

  const manualEntry = await request(`/contacts/${naman._id}/entries`, {
    method: "POST",
    token,
    body: { type: "CREDIT", amountPaise: 10000, note: "M1-3 smoke-test manual entry" }
  });
  console.log("Manual entry:", JSON.stringify(manualEntry.entry));

  const result = await processJob({
    ownerId: owner._id,
    waMessageId: `smoke-${Date.now()}`,
    from: owner.waNumber,
    kind: "TEXT",
    text: "Naman ke naam pe sau rupaye udhaar",
    receivedAt: new Date()
  });
  if (result.status !== "APPLIED") throw new Error(`Text job failed: ${result.replyText}`);

  const balance = await getBalance(naman._id, owner._id);
  console.log("Process result:", JSON.stringify(result));
  console.log("Naman balance paise:", balance);
  console.log("Naman balance rupees:", (balance / 100).toFixed(2));
} finally {
  await mongoose.disconnect();
}
