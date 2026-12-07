import mongoose from "mongoose";
import { z } from "zod";
import Contact from "./models/Contact.js";
import Owner from "./models/Owner.js";
import VoiceNote from "./models/VoiceNote.js";
import { analyze } from "./pipeline/index.js";
import { handlePendingReply, processAnalysis } from "./pipeline/apply.js";

const intents = [
  "ADD_CREDIT",
  "PAYMENT_RECEIVED",
  "ADD_DEBIT",
  "PAYMENT_MADE",
  "QUERY_BALANCE",
  "LIST_DUES",
  "ADD_CONTACT",
  "UNDO_LAST",
  "UNKNOWN"
];

const jobSchema = z.object({
  ownerId: z.string().refine(mongoose.isValidObjectId, "A valid ownerId is required"),
  waMessageId: z.string().trim().min(1).max(200),
  from: z.string().trim().min(1).max(100),
  kind: z.enum(["TEXT", "VOICE"]),
  text: z.string().optional(),
  audioPath: z.string().optional(),
  receivedAt: z.coerce.date().default(() => new Date())
});

const analysisSchema = z.object({
  transcript: z.string(),
  sttConf: z.number().min(0).max(1),
  llm: z.object({
    intent: z.enum(intents),
    name: z.string().nullable(),
    amountRupees: z.number().nullable(),
    note: z.string().nullable(),
    phone: z.string().nullable(),
    confidence: z.number().min(0).max(1)
  }),
  parserAmountPaise: z.number().int().positive().nullable(),
  latencyMs: z.object({
    stt: z.number().nonnegative(),
    llm: z.number().nonnegative()
  })
});

const resultSchema = z.object({
  status: z.enum(["APPLIED", "AWAITING_CONFIRMATION", "FAILED"]),
  replyText: z.string().min(1),
  action: z.unknown().optional()
});

const failedResult = {
  status: "FAILED",
  replyText: "Samajh nahi aaya, dobara bolein",
  action: null
};

function canHandlePendingReplyWithoutModel(text, pending) {
  const answer = String(text).trim().toLocaleLowerCase("en-IN");
  if (["nahi", "nahin", "no", "cancel"].includes(answer)) return true;
  if (pending.options.length && /^[12]$/.test(answer)) return true;
  if (pending.proposal?.missing === "amount") {
    return /^(?:₹|rs\.?\s*)?[0-9][0-9,]*(?:\.[0-9]{1,2})?$/i.test(answer);
  }
  return ["haan", "ha", "yes", "theek hai", "ok"].includes(answer);
}

function failureReply(error, kind) {
  if (["OLLAMA_CONFIG", "OLLAMA_DOWN", "OLLAMA_ERROR"].includes(error.code)) {
    return "Local AI abhi available nahi hai. Ollama start karke OLLAMA_MODEL wala model pull karein.";
  }
  if (kind === "VOICE" && ["STT_UNAVAILABLE", "AUDIO_CONVERSION_FAILED", "AUDIO_INVALID", "AUDIO_TOO_LONG", "AUDIO_SILENT"].includes(error.code)) {
    return "Voice note process nahi ho paya. STT service aur ffmpeg check karke chhota audio dobara bhejein.";
  }
  return failedResult.replyText;
}

export const processJob = async (job, ownerId = job?.ownerId) => {
  let voiceNote;
  let normalizedJob;
  try {
    const input = jobSchema.parse({
      ...job,
      ownerId: ownerId == null ? undefined : String(ownerId),
      kind: typeof job?.kind === "string" ? job.kind.trim().toUpperCase() : job?.kind
    });
    normalizedJob = { ...input, ownerId: new mongoose.Types.ObjectId(input.ownerId) };
    if (normalizedJob.kind === "TEXT" && !normalizedJob.text?.trim()) {
      throw Object.assign(new Error("Text job is missing its message"), { code: "INVALID_JOB" });
    }

    const owner = await Owner.findById(normalizedJob.ownerId);
    if (!owner) throw Object.assign(new Error("Owner not found"), { code: "OWNER_NOT_FOUND" });

    voiceNote = await VoiceNote.findOneAndUpdate(
      { ownerId: normalizedJob.ownerId, waMessageId: normalizedJob.waMessageId },
      {
        $setOnInsert: {
          ownerId: normalizedJob.ownerId,
          waMessageId: normalizedJob.waMessageId,
          from: normalizedJob.from,
          kind: normalizedJob.kind,
          status: "RECEIVED"
        }
      },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
    );

    const contacts = await Contact.find({ ownerId: normalizedJob.ownerId })
      .select("name aliases")
      .lean();
    const knownContactNames = contacts.flatMap(({ name, aliases }) => [name, ...aliases]);
    const jobWithVoiceNote = { ...normalizedJob, voiceNoteId: voiceNote._id };
    const pending = normalizedJob.kind === "TEXT"
      ? await PendingAction.findOne({
        ownerId: normalizedJob.ownerId,
        status: "PENDING",
        expiresAt: { $gt: new Date() },
      }).sort({ createdAt: -1 })
      : null;

    let applied;
    if (pending && canHandlePendingReplyWithoutModel(normalizedJob.text, pending)) {
      applied = await handlePendingReply(normalizedJob.ownerId, normalizedJob.text, {
        job: jobWithVoiceNote,
        by: normalizedJob.from,
      });
    } else {
      const analysis = analysisSchema.parse(await analyze(normalizedJob, knownContactNames));
      const analysisWithSettings = { ...analysis, settings: owner.settings };
      applied = normalizedJob.kind === "TEXT"
        ? await handlePendingReply(normalizedJob.ownerId, normalizedJob.text, {
          job: jobWithVoiceNote,
          analysis: analysisWithSettings,
          by: normalizedJob.from,
          reparse: async (text) => ({
            analysis: {
              ...analysisSchema.parse(await analyze({ ...normalizedJob, text }, knownContactNames)),
              settings: owner.settings,
            },
          }),
        })
        : await processAnalysis(normalizedJob.ownerId, jobWithVoiceNote, analysisWithSettings);
    }
    const result = resultSchema.parse({
      status: applied.status,
      replyText: applied.reply || "Samajh nahi aaya, dobara bolein",
      action: applied.action || applied.voiceNote?.action || null
    });

    await VoiceNote.updateOne({ _id: voiceNote._id }, {
      $set: {
        status: result.status,
        action: result.action ?? null
      }
    });
    return result;
  } catch (error) {
    if (voiceNote) {
      try {
        await VoiceNote.updateOne({ _id: voiceNote._id }, {
          $set: { status: "FAILED", error: error.message }
        });
      } catch (persistError) {
        console.error("Could not persist failed voice note:", persistError);
      }
    }
    console.error("Job processing failed:", error);
    return { ...failedResult, replyText: failureReply(error, normalizedJob?.kind || job?.kind) };
  }
};
