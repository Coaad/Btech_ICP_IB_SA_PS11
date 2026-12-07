import mongoose from "mongoose";

const reminderSchema = new mongoose.Schema({
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: "Owner", required: true, index: true },
  contactId: { type: mongoose.Schema.Types.ObjectId, ref: "Contact", required: true, index: true },
  text: { type: String, required: true, maxlength: 1000 },
  sentAt: { type: Date, default: null },
  waMessageId: { type: String, default: null }
}, { timestamps: true });

reminderSchema.index({ ownerId: 1, contactId: 1, sentAt: -1 });

export default mongoose.models.Reminder || mongoose.model("Reminder", reminderSchema);
