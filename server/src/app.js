
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import authRoutes from "./routes/auth.js";
import contactRoutes from "./routes/contacts.js";
import ledgerRoutes from "./routes/ledger.routes.js";
import whatsappRoutes from "./routes/whatsapp.routes.js";
import { env } from "./config/env.js";
import rateLimit from "express-rate-limit";
import Owner from "./models/Owner.js";
import { getWhatsappStatus } from "./services/whatsapp.service.js";
import { getQueueDepth } from "./services/queue.service.js";

const app = express();

app.use(helmet());
app.use(cors({
  origin: env.DASHBOARD_URL,
  credentials: true
}));
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use("/api/v1/auth", rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
}));

app.get(["/", "/health", "/api/v1/health"], async (req, res) => {
  let ollama = false;
  let stt = false;
  let bot = "DISCONNECTED";
  let queueDepth = 0;
  try {
    const ollamaResponse = await fetch(`${env.OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(1500) });
    ollama = ollamaResponse.ok;
  } catch {}
  try {
    if (env.STT_URL) {
      const sttBase = env.STT_URL.replace(/\/transcribe\/?$/, "/health");
      const sttResponse = await fetch(sttBase, { signal: AbortSignal.timeout(1500) });
      stt = sttResponse.ok;
    }
  } catch {}
  try {
    const owner = await Owner.findOne().select("_id");
    if (owner) {
      const status = getWhatsappStatus(owner._id);
      bot = status.status;
      queueDepth = await getQueueDepth(owner._id);
    }
  } catch {}
  res.status(200).json({
    success: true,
    data: { status: "ok", ollama, stt, bot, queueDepth },
    message: "Munim AI API is running"
  });
});

app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/contacts", contactRoutes);
app.use("/api/v1/whatsapp", whatsappRoutes);
app.use("/api/v1/wa", whatsappRoutes);
app.use("/api/v1", ledgerRoutes);

app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: { code: "NOT_FOUND", message: `Route not found: ${req.originalUrl}` }
  });
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const isValidationError = err.name === "ZodError" || err.type === "entity.parse.failed";
  const statusCode = err.statusCode || err.status || (isValidationError ? 400 : 500);
  const code = err.code === "entity.parse.failed"
    ? "VALIDATION_ERROR"
    : err.code || (isValidationError ? "VALIDATION_ERROR" : "INTERNAL_ERROR");
  if (process.env.NODE_ENV !== "test") {
    if (isValidationError) console.error(`Request validation failed: ${err.message}`);
    else console.error(err);
  }
  res.status(statusCode).json({
    success: false,
    error: {
      code,
      message: err.name === "ZodError" ? err.issues[0]?.message || "Invalid request" : isValidationError ? "Malformed JSON request body" : err.message
    }
  });
});

export default app;
