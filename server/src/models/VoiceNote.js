import mongoose from "mongoose";

const voiceNoteSchema = new mongoose.Schema({
  ownerId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  waMessageId: { type: String, required: true },
  from: { type: String, default: "" },
  kind: { type: String, enum: ["VOICE", "TEXT"], default: "VOICE" },
  audioPath: { type: String, default: null },
  durationSec: { type: Number, default: null },
  transcript: { type: String, default: "" },
  sttConfidence: { type: Number, min: 0, max: 1, default: null },
  llmJson: { type: mongoose.Schema.Types.Mixed, default: null },
  parserAmountPaise: { type: Number, default: null },
  matchCandidates: { type: [mongoose.Schema.Types.Mixed], default: [] },
  confidence: {
    stt: { type: Number, min: 0, max: 1, default: null },
    llm: { type: Number, min: 0, max: 1, default: null },
    checks: { type: Number, min: 0, max: 1, default: null },
    final: { type: Number, min: 0, max: 1, default: null },
  },
  status: { type: String, enum: ["RECEIVED", "TRANSCRIBED", "PARSED", "APPLIED", "AWAITING_CONFIRMATION", "FAILED"], default: "RECEIVED", index: true },
  action: { type: mongoose.Schema.Types.Mixed, default: null },
  latencyMs: {
    download: { type: Number, default: null }, stt: { type: Number, default: null },
    llm: { type: Number, default: null }, db: { type: Number, default: null },
    total: { type: Number, default: null },
  },
  error: { type: String, default: null },
}, { timestamps: true });

voiceNoteSchema.index({ ownerId: 1, waMessageId: 1 }, { unique: true });
voiceNoteSchema.index({ ownerId: 1, createdAt: -1 });

export default mongoose.models.VoiceNote || mongoose.model("VoiceNote", voiceNoteSchema);

