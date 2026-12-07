import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import whatsappWeb from "whatsapp-web.js";
import QRCode from "qrcode";
import Owner from "../models/Owner.js";
import { enqueueJob } from "./queue.service.js";
import { processJob } from "../orchestrator.js";

const MAX_AUDIO_BYTES = 15 * 1024 * 1024;
const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DATA_ROOT = path.resolve(process.env.APP_DATA_DIR || SERVER_ROOT);
const { Client, LocalAuth } = whatsappWeb;
const state = {
  status: "DISCONNECTED",
  qr: null,
  number: null,
  error: null,
  ownerId: null,
};
let client = null;
let connectionStart = null;
let connectionStartOwnerId = null;

export function normalizeWhatsappNumber(value) {
  return String(value || "").replace(/\D/g, "");
}

function findChromeExecutable() {
  const candidates = [
    process.env.CHROME_EXECUTABLE_PATH,
    process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, "Google", "Chrome", "Application", "chrome.exe"),
    process.env["PROGRAMFILES(X86)"] && path.join(process.env["PROGRAMFILES(X86)"], "Google", "Chrome", "Application", "chrome.exe"),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Google", "Chrome", "Application", "chrome.exe"),
    process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, "Microsoft", "Edge", "Application", "msedge.exe"),
  ].filter(Boolean);

  return candidates.find((candidate) => existsSync(candidate));
}

export function getWhatsappStatus(ownerId) {
  const ownsConnection = state.ownerId === null || state.ownerId === String(ownerId);
  return {
    status: ownsConnection ? state.status : "IN_USE",
    qr: ownsConnection ? state.qr : null,
    number: ownsConnection ? state.number : null,
    error: ownsConnection ? state.error : null,
  };
}

async function handleInboundMessage(message, ownerId, activeClient) {
  if (message.fromMe || !message.from || message.from.endsWith("@g.us") || message.from.includes("broadcast")) return;
  if (!["chat", "ptt", "audio"].includes(message.type)) return;

  const owner = await Owner.findById(ownerId);
  if (!owner || activeClient !== client) return;

  let sender = normalizeWhatsappNumber(message.author || message.from);
  if (!sender || message.from.endsWith("@lid")) {
    const contact = await message.getContact();
    sender = normalizeWhatsappNumber(contact.number);
  }
  if (!sender || !owner.whitelist.some((item) => normalizeWhatsappNumber(item.number) === sender)) {
    console.warn(`Ignored WhatsApp message from non-whitelisted sender ${sender || "(unknown)"}`);
    return;
  }

  const audioMessage = message.type === "ptt" || message.type === "audio";
  const messageId = message.id?._serialized || randomUUID();
  let audioPath;
  {
    let text = message.body || "";
    if (audioMessage) {
      const media = await message.downloadMedia();
      if (!media || !media.mimetype?.startsWith("audio/")) {
        await message.reply("Audio download nahi ho paya. Dobara bhejein.");
        return;
      }

      const audioBuffer = Buffer.from(media.data, "base64");
      if (audioBuffer.length > MAX_AUDIO_BYTES) {
        await message.reply("Audio file bahut badi hai. 15 MB se chhoti recording bhejein.");
        return;
      }

      const extension = media.mimetype.includes("ogg") ? ".ogg"
        : media.mimetype.includes("mpeg") ? ".mp3"
          : media.mimetype.includes("wav") ? ".wav"
            : ".m4a";
      const storageDirectory = path.join(DATA_ROOT, "storage", "audio");
      await mkdir(storageDirectory, { recursive: true });
      audioPath = path.join(storageDirectory, `${messageId.replace(/[^a-zA-Z0-9_-]/g, "_")}${extension}`);
      await writeFile(audioPath, audioBuffer, { flag: "w" });
    } else if (!text.trim()) {
      return;
    }

    const job = {
      ownerId,
      waMessageId: messageId,
      from: sender,
      kind: audioMessage ? "VOICE" : "TEXT",
      ...(audioMessage ? { audioPath } : { text }),
      receivedAt: message.timestamp ? new Date(message.timestamp * 1000) : new Date(),
    };
    await enqueueJob(job);
    const result = await processJob(job);
    await message.reply(result.replyText);
  }
}

export function connectWhatsapp(ownerId) {
  const normalizedOwnerId = String(ownerId);
  if (connectionStart) {
    if (connectionStartOwnerId !== normalizedOwnerId) {
      return Promise.reject(Object.assign(new Error("WhatsApp is already connecting for another owner"), { statusCode: 409, code: "WHATSAPP_IN_USE" }));
    }
    return connectionStart.then(() => getWhatsappStatus(ownerId));
  }

  if (state.ownerId && state.ownerId !== normalizedOwnerId && state.status !== "DISCONNECTED") {
    return Promise.reject(Object.assign(new Error("WhatsApp is already connected for another owner"), { statusCode: 409, code: "WHATSAPP_IN_USE" }));
  }

  if (client && state.ownerId === normalizedOwnerId && ["CONNECTING", "QR", "READY"].includes(state.status)) {
    return Promise.resolve(getWhatsappStatus(ownerId));
  }

  connectionStartOwnerId = normalizedOwnerId;
  const start = Promise.resolve().then(() => startWhatsappConnection(ownerId, normalizedOwnerId));
  connectionStart = start;
  return start.finally(() => {
    if (connectionStart === start) {
      connectionStart = null;
      connectionStartOwnerId = null;
    }
  });
}

async function startWhatsappConnection(ownerId, normalizedOwnerId) {
  const owner = await Owner.findById(ownerId).select("whitelist");
  if (!owner) throw Object.assign(new Error("Owner not found"), { statusCode: 404, code: "OWNER_NOT_FOUND" });
  if (!owner.whitelist.length) {
    throw Object.assign(new Error("Add at least one approved sender number before connecting"), { statusCode: 400, code: "WHATSAPP_ALLOWLIST_EMPTY" });
  }

  if (client) {
    const previousClient = client;
    client = null;
    await previousClient.destroy();
  }

  const executablePath = findChromeExecutable();
  if (!executablePath) {
    throw Object.assign(
      new Error("Chrome or Edge was not found. Set CHROME_EXECUTABLE_PATH to its executable."),
      { statusCode: 503, code: "WHATSAPP_BROWSER_MISSING" }
    );
  }

  state.status = "CONNECTING";
  state.qr = null;
  state.number = null;
  state.error = null;
  state.ownerId = normalizedOwnerId;
  client = new Client({
    authStrategy: new LocalAuth({
      clientId: "munim-ai",
      dataPath: path.join(DATA_ROOT, ".wwebjs_auth"),
    }),
    puppeteer: {
      executablePath,
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
    },
  });
  const activeClient = client;

  activeClient.on("qr", async (qr) => {
    if (client !== activeClient) return;
    try {
      state.qr = await QRCode.toDataURL(qr, { errorCorrectionLevel: "M", margin: 2, width: 280 });
      if (client !== activeClient) return;
      state.status = "QR";
    } catch (error) {
      state.error = "Unable to generate WhatsApp QR code";
      state.status = "FAILED";
      console.error("WhatsApp QR generation failed:", error);
    }
  });
  activeClient.on("ready", () => {
    if (client !== activeClient) return;
    state.status = "READY";
    state.qr = null;
    state.number = activeClient.info?.wid?.user || null;
    state.error = null;
    console.log(`WhatsApp connected${state.number ? ` as ${state.number}` : ""}`);
  });
  activeClient.on("auth_failure", (message) => {
    if (client !== activeClient) return;
    state.status = "FAILED";
    state.qr = null;
    state.error = String(message || "WhatsApp authentication failed");
    console.error("WhatsApp authentication failed:", message);
  });
  activeClient.on("disconnected", (reason) => {
    if (client !== activeClient) return;
    state.status = "DISCONNECTED";
    state.qr = null;
    state.number = null;
    state.error = reason ? String(reason) : null;
    console.warn("WhatsApp disconnected:", reason);
  });
  activeClient.on("message", (message) => {
    void handleInboundMessage(message, normalizedOwnerId, activeClient).catch(async (error) => {
      console.error("WhatsApp message processing failed:", error);
      if (activeClient === client && !message.fromMe) {
        try {
          await message.reply("Hisaab process nahi ho paya. Thodi der baad dobara bhejein.");
        } catch (replyError) {
          console.error("Could not send WhatsApp error reply:", replyError);
        }
      }
    });
  });

  void activeClient.initialize().catch(async (error) => {
    if (client !== activeClient) return;
    console.error("WhatsApp initialization failed:", error);
    try {
      await activeClient.destroy();
    } catch (cleanupError) {
      console.error("WhatsApp browser cleanup failed:", cleanupError);
    }
    if (client !== activeClient) return;
    client = null;
    state.status = "FAILED";
    state.qr = null;
    state.error = error instanceof Error ? error.message : String(error || "WhatsApp initialization failed");
  });
  return getWhatsappStatus(ownerId);
}

export async function disconnectWhatsapp(ownerId) {
  if (state.ownerId && state.ownerId !== String(ownerId)) {
    throw Object.assign(new Error("WhatsApp is connected for another owner"), { statusCode: 409, code: "WHATSAPP_IN_USE" });
  }
  if (client) {
    const currentClient = client;
    client = null;
    try {
      await currentClient.destroy();
    } finally {
      state.status = "DISCONNECTED";
      state.qr = null;
      state.number = null;
      state.error = null;
      state.ownerId = null;
    }
  } else {
    state.status = "DISCONNECTED";
    state.qr = null;
    state.number = null;
    state.error = null;
    state.ownerId = null;
  }
  return getWhatsappStatus(ownerId);
}
