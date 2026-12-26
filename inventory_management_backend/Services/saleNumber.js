// Sale numbers: consecutive, unique, and taken inside the sale's own transaction.
//
// The number is reserved by incrementing the counter document in the same transaction that
// saves the sale. If the sale fails or is rolled back, the increment is rolled back with it, so
// no number is used up. Two sales at the same moment both write the counter document; MongoDB
// lets one commit and retries the other, which then reads the new value, so numbers can never
// be handed out twice. The unique index on Sale.saleNumber is the final guard.
//
// The counter lives in the existing `counters` collection in the document the previous plugin
// (mongoose-sequence) created: { id: 'sale_counter', reference_value: null, seq }. Existing sale
// numbers are kept; the first sale ever is 1001.
const mongoose = require('mongoose');
const Sale = require('../models/Sale');
const { StockError } = require('./stockService');

const COUNTER_ID = 'sale_counter';
const FIRST_NUMBER = 1001;

const CounterSchema = new mongoose.Schema({
  id: { type: String, required: true },
  reference_value: { type: mongoose.Schema.Types.Mixed, default: null },
  seq: { type: Number, required: true },
}, { collection: 'counters', versionKey: false });
CounterSchema.index({ id: 1, reference_value: 1 }, { unique: true });
const Counter = mongoose.models.Counter || mongoose.model('Counter', CounterSchema);

const filter = { id: COUNTER_ID, reference_value: null };

// Makes sure the counter exists and is not behind the highest sale number already stored
// (e.g. after a restore without the counters collection). Run outside the sale transaction.
const ensureSaleCounter = async () => {
  const top = await Sale.findOne({ saleNumber: { $type: 'number' } }).sort({ saleNumber: -1 }).select('saleNumber').lean();
  const floor = Math.max(FIRST_NUMBER - 1, top ? top.saleNumber : 0);
  try {
    await Counter.updateOne(filter, { $max: { seq: floor } }, { upsert: true });
  } catch (err) {
    if (err.code !== 11000) throw err;
    await Counter.updateOne(filter, { $max: { seq: floor } }); // created concurrently
  }
};

// Reserves the next number inside `session`.
const nextSaleNumber = async (session) => {
  const counter = await Counter.findOneAndUpdate(filter, { $inc: { seq: 1 } }, { session, new: true }).lean();
  if (!counter) throw new StockError('Sale numbering is not ready. Please try again.', 503);
  return counter.seq;
};

const currentSaleCounter = async () => {
  const counter = await Counter.findOne(filter).lean();
  return counter ? counter.seq : null;
};

module.exports = { ensureSaleCounter, nextSaleNumber, currentSaleCounter, Counter, FIRST_NUMBER };
