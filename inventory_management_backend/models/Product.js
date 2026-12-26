const mongoose = require('mongoose');

const ProductSchema = new mongoose.Schema({
  name: { 
    type: String, 
    required: [true, 'Please add a product name'],
    trim: true,
    maxlength: [100, 'Name cannot be more than 100 characters']
  },
  description: {
    type: String,
    maxlength: [500, 'Description cannot be more than 500 characters']
  },
  category: {
    type: mongoose.Schema.ObjectId,
    ref: 'Category',
    required: [true, 'Please select a category']
  },
  unit: {
    type: String,
    required: [true, 'Please specify a unit of measurement'],
    enum: ['piece', 'gallon', 'kg', 'liter', 'box', 'pack', 'set', 'pair', 'meter', 'gram'], // Common units
    default: 'piece'
  },
  piecesPerPack: {
    type: Number,
    min: [1, 'Pieces per pack must be at least 1'],
    default: 1
  },
    currentSellPrice: {
    type: Number,
    min: 0,
    default: 0,
  },
  imageUrl: {
    type: String,
    default: ''
  },
  // Optional catalogue fields (older products simply do not have them).
  sku: { type: String, trim: true, maxlength: 60 },
  brand: { type: String, trim: true, maxlength: 60 },
  packagingSize: { type: String, trim: true, maxlength: 40 }, // e.g. "4 L", "18 kg"
  reorderLevel: { type: Number, min: 0 },                   // pieces; low-stock threshold
  referencePurchasePrice: { type: Number, min: 0 },         // per piece, informational
  catalogueKey: { type: String, trim: true, maxlength: 120 }, // set by the catalogue import
  createdAt: {
    type: Date,
    default: Date.now
  }
}, {
  // updatedAt shows whether a product changed after a given moment (used by demo cleanup);
  // createdAt keeps its own field above.
  timestamps: { createdAt: false, updatedAt: 'updatedAt' },
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// SKUs and catalogue keys are unique when present; products without them are unaffected.
ProductSchema.index({ sku: 1 }, { unique: true, partialFilterExpression: { sku: { $type: 'string' } } });
ProductSchema.index({ catalogueKey: 1 }, { unique: true, partialFilterExpression: { catalogueKey: { $type: 'string' } } });
ProductSchema.index({ name: 1 });

// Add to your ProductSchema
ProductSchema.statics.updateCurrentPrices = async function(priceUpdates, session = null) {
  const ops = priceUpdates.map(({ productId, price }) => ({
    updateOne: {
      filter: { _id: productId },
      update: { $set: { currentSellPrice: price } }
    }
  }));

  const options = session ? { session } : {};
  return this.bulkWrite(ops, options);
};

ProductSchema.methods.getPriceHistory = function() {
  return mongoose.model('ProductPrice').find({ product: this._id })
    .sort({ effectiveDate: -1 })
    .populate('createdBy', 'name');
};
module.exports = mongoose.model('Product', ProductSchema);