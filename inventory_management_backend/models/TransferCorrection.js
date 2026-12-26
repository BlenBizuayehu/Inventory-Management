// A correction of a transfer recorded before batch tracking, which cannot be edited or undone
// automatically. The original transfer is never changed: this separate record returns stock
// from the shop to the store it came from, and points at the transfer it corrects. One
// correction per transfer (unique index).
const mongoose = require('mongoose');

const AllocationSchema = new mongoose.Schema({
  batchNumber: { type: String, required: true },
  packSize: { type: Number, required: true, min: 1 },
  pieces: { type: Number, required: true, min: 1 },
}, { _id: false });

const TransferCorrectionSchema = new mongoose.Schema({
  transfer: { type: mongoose.Schema.Types.ObjectId, ref: 'Transfer', required: true },
  shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true }, // stock taken from
  store: { type: mongoose.Schema.Types.ObjectId, ref: 'Store', required: true }, // stock returned to
  products: [{
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    productName: String,
    pieces: { type: Number, required: true, min: 1 },
    allocations: [AllocationSchema],
  }],
  reason: { type: String, required: true, trim: true, maxlength: 500 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

TransferCorrectionSchema.index({ transfer: 1 }, { unique: true });

module.exports = mongoose.models.TransferCorrection || mongoose.model('TransferCorrection', TransferCorrectionSchema);
