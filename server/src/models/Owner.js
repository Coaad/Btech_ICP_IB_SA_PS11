import mongoose from "mongoose";

const whitelistSchema = new mongoose.Schema({
  number: { type: String, required: true },
  role: { type: String, enum: ["owner", "staff"], default: "owner" },
  requiresApproval: { type: Boolean, default: false }
}, { _id: false });

const ownerSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  instanceKey: { type: String, default: "primary", unique: true, select: false },
  passwordHash: { type: String, required: true },
  waNumber: { type: String, default: "" },
  whitelist: { type: [whitelistSchema], default: [] },
  settings: {
    confThreshold: { type: Number, min: 0, max: 1, default: 0.75 },
    bigAmountPaise: { type: Number, min: 0, default: 500000 },
    model: { type: String, default: "qwen2.5:3b" },
    sttModel: { type: String, default: "small" },
    replyStyle: { type: String, default: "hinglish" }
  }
}, { timestamps: true });

export default mongoose.model("Owner", ownerSchema);
