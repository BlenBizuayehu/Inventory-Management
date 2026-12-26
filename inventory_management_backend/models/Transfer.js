const mongoose = require('mongoose');

const transferSchema = new mongoose.Schema({
  fromLocation: { type: String, required: true },
  toLocation: { type: String, required: true },
  transferDate: { type: Date, default: Date.now },
  transferredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  notes: String,
  products: [{
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
    productName: String,
    packs: { type: Number, default: 0 },
    pieces: { type: Number, default: 0 },
    piecesPerPack: Number,
    // Exact store batches moved, so the transfer can be reversed on edit or delete.
    // Transfers recorded before this field existed have none and cannot be reversed.
    allocations: [{
      _id: false,
      batchNumber: String,
      packSize: Number,
      pieces: Number
    }]
  }],
  editHistory: [{
    editedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    editedAt: { type: Date, default: Date.now },
    previousState: {
      fromLocation: String,
      toLocation: String,
      transferDate: Date,
      transferredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      notes: String,
      products: [{
        product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
        productName: String,
        packs: Number,
        pieces: Number,
        piecesPerPack: Number
      }]
    }
  }]
}, { timestamps: true });

module.exports = mongoose.model('Transfer', transferSchema);