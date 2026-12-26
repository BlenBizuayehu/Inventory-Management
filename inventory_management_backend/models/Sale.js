const mongoose = require('mongoose');
const Schema = mongoose.Schema;


// --- SaleItemSchema (The sub-document for each item in a sale) ---
const SaleItemSchema = new Schema({
  product: {
    type: Schema.Types.ObjectId,
    ref: 'Product',
    required: true
  },
  // NEW: A field to explicitly store the price before tax for accurate records.
  unitPriceBeforeVAT: {
    type: Number,
    required: true,
  },
  // NEW: Store the calculated VAT amount for a single item.
  unitVAT: {
      type: Number,
      required: true,
  },
  // MODIFIED: Your existing 'unitPrice' field will now store the final price PER UNIT (including VAT).
  // This ensures no existing data is broken. Your controller will calculate this.
  unitPrice: {
    type: Number,
    required: true,
    min: 0
  },
  quantity: {
    type: Number,
    required: true,
    min: 1
  },
  totalPrice: {
    type: Number,
    required: true,
    min: 0
  },
  // --- No changes to these existing fields ---
  batch: { type: Schema.Types.ObjectId, ref: 'Batch', required: false },
  batchNumber: { type: String, required: false },
  // Cost per piece (weighted over the batches sold); absent when a batch's cost is unknown.
  costPrice: { type: Number, required: false },
  // Batches the pieces came from, with their cost per piece.
  batches: [{
    _id: false,
    batchNumber: String,
    pieces: Number,
    costPrice: Number
  }]
});


// --- SaleSchema (The main document for the entire sale) ---
const SaleSchema = new Schema({
  // Consecutive number, reserved inside the sale's transaction (Services/saleNumber.js).
  saleNumber: {
    type: Number,
    unique: true,
  },
  // NEW: A field to store the total VAT for the entire sale. This is better for reporting.
  totalVAT: {
    type: Number,
    required: true,
    default: 0
  },
   currency: {
        type: String,
        required: true,
        default: 'ETB' // Your system's default
    },
  // Your existing 'tax' field is kept for backward compatibility. Your controller
  // should populate both 'tax' and 'totalVAT' with the same value.
  tax: {
    type: Number,
    default: 0
  },
  // MODIFIED: This enum was already correct from your last version. Confirming it here.
  paymentMethod: {
    type: String,
    enum: ['Cash', 'Bank Transfer', 'Check', 'Credit', 'Other'],
    required: true
  },
  // This 'credit' field was already correct from your last version. Confirming it here.
  credit: {
    type: Schema.Types.ObjectId,
    ref: 'Credit',
    required: false
  },
  // --- No changes to these existing fields ---
  customer: { type: Schema.Types.ObjectId, ref: 'Customer', required: false },
  customerName: { type: String, required: false },
  items: [SaleItemSchema],
  subtotal: { type: Number, required: true, min: 0 },
  discount: { type: Number, default: 0 },
  total: { type: Number, required: true, min: 0 },
  // Cost of goods sold and profit before VAT, after discount (absent if any cost is unknown).
  totalCost: { type: Number, required: false },
  grossProfit: { type: Number, required: false },
  paymentDetails: { type: String, required: false },
  notes: { type: String, required: false },
  batchTrackingEnabled: { type: Boolean, default: false },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  shop: { type: Schema.Types.ObjectId, ref: 'Shop', required: true }
}, { timestamps: true });


module.exports = mongoose.model('Sale', SaleSchema);