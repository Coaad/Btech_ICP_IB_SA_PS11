import mongoose from "mongoose";

const pendingActionSchema = new mongoose.Schema({
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: "Owner", required: true, index: true },
  voiceNoteId: { type: String, default: null, index: true },
  proposal: { type: mongoose.Schema.Types.Mixed, required: true },
  options: { type: [mongoose.Schema.Types.Mixed], default: [] },
  prompt: { type: String, default: "", maxlength: 1000 },
  status: { type: String, enum: ["PENDING", "PROCESSING", "CONFIRMED", "CANCELLED", "EXPIRED"], default: "PENDING", index: true },
  result: { type: mongoose.Schema.Types.Mixed, default: null },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });

pendingActionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
pendingActionSchema.index({ ownerId: 1, status: 1, createdAt: -1 });

export default mongoose.models.PendingAction || mongoose.model("PendingAction", pendingActionSchema);

