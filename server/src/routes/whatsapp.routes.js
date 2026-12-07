import { Router } from "express";
import { z } from "zod";
import { authOwner } from "../middleware/authOwner.js";
import Owner from "../models/Owner.js";
import {
  connectWhatsapp,
  disconnectWhatsapp,
  getWhatsappStatus,
  normalizeWhatsappNumber,
} from "../services/whatsapp.service.js";

const router = Router();
const allowlistSchema = z.object({
  numbers: z.array(z.string().trim().min(1).max(30)).max(50),
}).strict();

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

router.use(authOwner);

router.get("/status", (req, res) => {
  res.json({ success: true, data: getWhatsappStatus(req.ownerId), message: "WhatsApp status fetched" });
});

router.post("/connect", asyncRoute(async (req, res) => {
  const data = await connectWhatsapp(req.ownerId);
  res.json({ success: true, data, message: "WhatsApp connection started" });
}));

router.post("/disconnect", asyncRoute(async (req, res) => {
  const data = await disconnectWhatsapp(req.ownerId);
  res.json({ success: true, data, message: "WhatsApp connection stopped" });
}));

router.get("/allowlist", asyncRoute(async (req, res) => {
  const owner = await Owner.findById(req.ownerId).select("waNumber whitelist");
  res.json({
    success: true,
    data: { waNumber: owner.waNumber, numbers: owner.whitelist.map((item) => item.number) },
    message: "WhatsApp allowlist fetched",
  });
}));

router.put("/allowlist", asyncRoute(async (req, res) => {
  const input = allowlistSchema.parse(req.body);
  const numbers = input.numbers.map(normalizeWhatsappNumber);
  if (numbers.some((number) => number.length < 8 || number.length > 15)) {
    return res.status(400).json({
      success: false,
      error: { code: "VALIDATION_ERROR", message: "WhatsApp numbers must contain 8 to 15 digits, including country code" },
    });
  }
  if (new Set(numbers).size !== numbers.length) {
    return res.status(400).json({
      success: false,
      error: { code: "VALIDATION_ERROR", message: "WhatsApp numbers must be unique" },
    });
  }

  const owner = await Owner.findById(req.ownerId).select("waNumber whitelist");
  const ownerNumber = normalizeWhatsappNumber(owner.waNumber);
  owner.whitelist = numbers.map((number) => ({
    number,
    role: number === ownerNumber ? "owner" : "staff",
    requiresApproval: false,
  }));
  await owner.save();
  res.json({
    success: true,
    data: { numbers },
    message: "WhatsApp allowlist updated",
  });
}));

export default router;
