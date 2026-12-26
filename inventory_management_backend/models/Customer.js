const mongoose = require('mongoose');

// A shop's customer. Sales and credits link to it; credits recorded before customers existed
// keep only their customerName and are never merged automatically.
const CustomerSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  phone: { type: String, trim: true, maxlength: 30 },
  shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
  notes: { type: String, maxlength: 500 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

// A phone number identifies at most one customer per shop (customers without one are allowed).
CustomerSchema.index({ shop: 1, phone: 1 }, { unique: true, partialFilterExpression: { phone: { $type: 'string' } } });
CustomerSchema.index({ shop: 1, name: 1 });

module.exports = mongoose.model('Customer', CustomerSchema);
