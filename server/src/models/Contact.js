import mongoose from "mongoose";

const contactSchema = new mongoose.Schema({
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: "Owner", required: true, index: true },
  name: { type: String, required: true, trim: true },
  aliases: { type: [String], default: [] },
  phone: { type: String, default: "" },
  normalizedName: { type: String, required: true, index: true },
  balancePaise: { type: Number, default: 0 },
  lastEntryAt: { type: Date, default: null },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

contactSchema.index({ ownerId: 1, normalizedName: 1 });

export default mongoose.model("Contact", contactSchema);
