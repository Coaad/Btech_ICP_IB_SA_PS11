import mongoose from "mongoose";

const queueJobSchema = new mongoose.Schema({
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: "Owner", required: true, index: true },
  waMessageId: { type: String, required: true },
  from: { type: String, required: true },
  kind: { type: String, enum: ["TEXT", "VOICE"], required: true },
  text: { type: String, default: null },
  audioPath: { type: String, default: null },
  receivedAt: { type: Date, default: Date.now },
  status: { type: String, enum: ["RECEIVED", "PROCESSING", "DONE", "FAILED"], default: "RECEIVED", index: true },
  attempts: { type: Number, default: 0 },
  error: { type: String, default: null }
}, { timestamps: true });

queueJobSchema.index({ ownerId: 1, waMessageId: 1 }, { unique: true });
queueJobSchema.index({ ownerId: 1, status: 1, createdAt: 1 });

export default mongoose.models.QueueJob || mongoose.model("QueueJob", queueJobSchema);
