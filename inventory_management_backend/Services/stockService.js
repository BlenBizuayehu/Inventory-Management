// Shared stock service: every change to store (warehouse) and shop stock goes through here.
//
// Rules kept by this module:
// - Stock is counted in pieces. A batch entry holds `packs` full packs plus `pieces` loose
//   pieces (always fewer than `packSize`).
// - Totals (`InventoryStore.quantity`, `InventoryShop.totalQuantity`) are recomputed from the
//   batch breakdown by the models' pre-save hooks, so they always equal the breakdown.
// - Stock never goes negative: a removal that cannot be covered fails with a StockError and
//   nothing is written.
// - Callers run these helpers inside `runInTransaction`. Two transactions that change the same
//   inventory document conflict; the loser is retried and re-reads the stock, so concurrent
//   sales cannot oversell.
const mongoose = require('mongoose');
const InventoryStore = require('../models/InventoryStore');
const InventoryShop = require('../models/InventoryShop');

class StockError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'StockError';
    this.status = status;
  }
}

const isNonNegativeInteger = (v) => Number.isInteger(v) && v >= 0;

const piecesOf = (entry) => (entry.packs || 0) * (entry.packSize || 1) + (entry.pieces || 0);

const split = (pieces, packSize) => ({
  packs: Math.floor(pieces / packSize),
  pieces: pieces % packSize,
});

// Reads packs/pieces from a request item. Both must be whole, non-negative numbers and loose
// pieces must be fewer than a pack. Returns the total in pieces.
const parseQuantity = ({ packs = 0, pieces = 0 }, packSize, label = 'item') => {
  const p = Number(packs);
  const q = Number(pieces);
  if (!isNonNegativeInteger(p) || !isNonNegativeInteger(q)) {
    throw new StockError(`Packs and pieces for ${label} must be whole numbers of zero or more.`);
  }
  if (!isNonNegativeInteger(packSize) || packSize < 1) {
    throw new StockError(`Pack size for ${label} must be a whole number of at least 1.`);
  }
  if (q >= packSize && packSize > 1) {
    throw new StockError(`Pieces for ${label} must be fewer than the pack size (${packSize}).`);
  }
  return p * packSize + q;
};

// Runs `fn(session)` in a transaction, retrying transient conflicts (MongoDB's own rules).
const runInTransaction = (fn) => mongoose.connection.transaction(fn);

// Adds `allocations` ([{ batchNumber, packSize, pieces }]) to the target's breakdown, merging
// into an entry with the same batch, pack size (and source transfer for shops).
const addEntries = (doc, allocations, extra = {}) => {
  for (const a of allocations) {
    if (!a.pieces) continue;
    const match = doc.batchBreakdown.find((b) => b.batchNumber === a.batchNumber
      && (b.packSize || 1) === a.packSize
      && String(b.sourceTransfer || '') === String(extra.sourceTransfer || ''));
    if (match) {
      Object.assign(match, split(piecesOf(match) + a.pieces, a.packSize));
    } else {
      doc.batchBreakdown.push({ batchNumber: a.batchNumber, packSize: a.packSize, ...split(a.pieces, a.packSize), ...extra });
    }
  }
};

// Takes `pieces` from the breakdown, oldest entries first (only `batchNumber` when given).
// Returns the batches used.
const takeFifo = (doc, pieces, label, batchNumber) => {
  const usable = (b) => !batchNumber || b.batchNumber === batchNumber;
  const available = doc ? doc.batchBreakdown.filter(usable).reduce((sum, b) => sum + piecesOf(b), 0) : 0;
  if (available < pieces) {
    throw new StockError(`Insufficient stock for ${label}: ${available} pieces available, ${pieces} requested.`, 409);
  }
  const used = [];
  let left = pieces;
  for (const b of doc.batchBreakdown) {
    if (left <= 0) break;
    if (!usable(b)) continue;
    const have = piecesOf(b);
    const take = Math.min(have, left);
    if (take <= 0) continue;
    const packSize = b.packSize || 1;
    Object.assign(b, split(have - take, packSize));
    used.push({ batchNumber: b.batchNumber, packSize, pieces: take });
    left -= take;
  }
  doc.batchBreakdown = doc.batchBreakdown.filter((b) => piecesOf(b) > 0);
  return used;
};

// Older records can hold entries without a batch number (early transfers wrote them without
// validation) or with loose pieces that fill a pack. Label and carry them so the record can be
// saved; the piece count is unchanged.
const LEGACY_BATCH = 'UNTRACKED';
const prepare = (doc) => {
  if (!doc) return doc;
  for (const b of doc.batchBreakdown) {
    if (!b.batchNumber) b.batchNumber = LEGACY_BATCH;
    const size = b.packSize || 1;
    if ((b.pieces || 0) >= size) Object.assign(b, split(piecesOf(b), size));
  }
  return doc;
};

const loadStore = async (session, product, store) => prepare(await InventoryStore.findOne({ product, store }).session(session));
const loadShop = async (session, product, shop) => prepare(await InventoryShop.findOne({ product, shop }).session(session));

const findOrNewStore = async (session, product, store) => (await loadStore(session, product, store))
  || new InventoryStore({ product, store, batchBreakdown: [] });

const findOrNewShop = async (session, product, shop) => (await loadShop(session, product, shop))
  || new InventoryShop({ product, shop, batchBreakdown: [] });

const addToStore = async (session, { product, store, allocations }) => {
  const doc = await findOrNewStore(session, product, store);
  addEntries(doc, allocations);
  await doc.save({ session });
  return doc;
};

const removeFromStore = async (session, { product, store, pieces, label = 'product' }) => {
  const doc = await loadStore(session, product, store);
  const used = takeFifo(doc, pieces, label);
  await doc.save({ session });
  return used;
};

const addToShop = async (session, { product, shop, allocations, sourceTransfer }) => {
  const doc = await findOrNewShop(session, product, shop);
  addEntries(doc, allocations, sourceTransfer ? { sourceTransfer } : {});
  await doc.save({ session });
  return doc;
};

const removeFromShop = async (session, { product, shop, pieces, label = 'product', batchNumber }) => {
  const doc = await loadShop(session, product, shop);
  const used = takeFifo(doc, pieces, batchNumber ? `${label} (batch ${batchNumber})` : label, batchNumber);
  await doc.save({ session });
  return used;
};

// Removes exactly the given batches from a shop (used to reverse a transfer). Entries that came
// from `sourceTransfer` are used first. Fails if the shop no longer holds them (e.g. sold).
const removeExactFromShop = async (session, { product, shop, allocations, sourceTransfer, label = 'product' }) => {
  const doc = await loadShop(session, product, shop);
  if (!allocations.length) return;
  for (const a of allocations) {
    let left = a.pieces;
    const candidates = doc ? doc.batchBreakdown
      .filter((b) => b.batchNumber === a.batchNumber && (b.packSize || 1) === a.packSize)
      .sort((x, y) => Number(String(y.sourceTransfer) === String(sourceTransfer)) - Number(String(x.sourceTransfer) === String(sourceTransfer)))
      : [];
    for (const b of candidates) {
      if (left <= 0) break;
      const take = Math.min(piecesOf(b), left);
      Object.assign(b, split(piecesOf(b) - take, a.packSize));
      left -= take;
    }
    if (left > 0) {
      throw new StockError(`Cannot reverse the transfer of ${label}: the shop no longer holds ${left} of those pieces (already sold or moved).`, 409);
    }
  }
  doc.batchBreakdown = doc.batchBreakdown.filter((b) => piecesOf(b) > 0);
  await doc.save({ session });
};

module.exports = {
  StockError,
  piecesOf,
  split,
  parseQuantity,
  runInTransaction,
  addToStore,
  removeFromStore,
  addToShop,
  removeFromShop,
  removeExactFromShop,
  LEGACY_BATCH,
};
