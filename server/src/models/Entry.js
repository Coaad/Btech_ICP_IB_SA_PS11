import mongoose from "mongoose";

const entrySchema = new mongoose.Schema({
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: "Owner", required: true, index: true },
  contactId: { type: mongoose.Schema.Types.ObjectId, ref: "Contact", required: true, index: true },
  type: { type: String, enum: ["CREDIT", "DEBIT", "ADD_CREDIT", "ADD_DEBIT", "PAYMENT_RECEIVED", "PAYMENT_MADE", "REVERSAL"], required: true },
  amountPaise: { type: Number, required: true, min: 1 },
  direction: { type: Number, enum: [1, -1], required: true },
  note: { type: String, default: "" },
  date: { type: Date, default: Date.now },
  source: { type: String, enum: ["WHATSAPP", "TEXT", "VOICE", "MANUAL", "whatsapp", "text", "voice", "manual"], default: "MANUAL" },
  voiceNoteId: { type: mongoose.Schema.Types.ObjectId, ref: "VoiceNote", default: null },
  by: { type: String, default: "owner" },
  reversesEntryId: { type: mongoose.Schema.Types.ObjectId, ref: "Entry", default: null }
}, { timestamps: true });

export default mongoose.model("Entry", entrySchema);
