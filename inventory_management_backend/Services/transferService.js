// Transfers: moving stock from a store (warehouse) to a shop. The HTTP controller and the demo
// seeder both use these. Every function runs inside a transaction session supplied by the
// caller and throws a StockError (with an HTTP status) for anything the user can fix.
const mongoose = require('mongoose');
const Transfer = require('../models/Transfer');
const Product = require('../models/Product');
const Shop = require('../models/Shop');
const Store = require('../models/Store');
const InventoryActivity = require('../models/InventoryActivity');
const TransferCorrection = require('../models/TransferCorrection');
const InventoryShop = require('../models/InventoryShop');
const stock = require('./stockService');

// Validates the locations and lines of a transfer request. Returns normalized lines.
const readTransferRequest = async (session, body) => {
    const { products, fromLocation, toLocation } = body || {};
    if (!Array.isArray(products) || products.length === 0) throw new stock.StockError('Products array is required.');
    if (!mongoose.Types.ObjectId.isValid(fromLocation) || !mongoose.Types.ObjectId.isValid(toLocation)) {
        throw new stock.StockError('Invalid source or destination location.');
    }
    const fromStore = await Store.findById(fromLocation).select('name').session(session).lean();
    const toShop = await Shop.findById(toLocation).select('name').session(session).lean();
    if (!fromStore || !toShop) throw new stock.StockError('Invalid source or destination location.');

    const lines = [];
    for (const item of products) {
        if (!mongoose.Types.ObjectId.isValid(item.product)) throw new stock.StockError('Invalid product.');
        const product = await Product.findById(item.product).select('name piecesPerPack').session(session).lean();
        if (!product) throw new stock.StockError('Product not found.');
        const packSize = product.piecesPerPack || 1;
        const pieces = stock.parseQuantity(item, packSize, product.name);
        if (pieces === 0) continue;
        lines.push({ product, packSize, pieces, packs: Number(item.packs || 0), loose: Number(item.pieces || 0) });
    }
    if (lines.length === 0) throw new stock.StockError('Enter a quantity for at least one product.');
    return { fromStore, toShop, lines };
};

// Moves the lines from the store to the shop and records activities. Returns transfer products.
const applyTransfer = async (session, { transferId, fromStore, toShop, lines, userId, date }) => {
    const transferProducts = [];
    for (const line of lines) {
        const productId = line.product._id;
        const allocations = await stock.removeFromStore(session, {
            product: productId, store: fromStore._id, pieces: line.pieces, label: line.product.name,
        });
        await stock.addToShop(session, { product: productId, shop: toShop._id, allocations, sourceTransfer: transferId });
        transferProducts.push({
            product: productId, productName: line.product.name, packs: line.packs, pieces: line.loose,
            piecesPerPack: line.packSize, allocations,
        });
        const common = {
            product: productId, packs: line.packs, pieces: line.loose, packSize: line.packSize,
            quantity: line.pieces, user: userId, transfer: transferId,
        };
        await InventoryActivity.create([{
            ...common, type: 'transfer', store: fromStore._id, direction: 'out',
            description: `Transferred ${line.pieces} pieces to ${toShop.name}`,
            destination: toShop._id, destinationModel: 'Shop', createdAt: date,
        }, {
            ...common, type: 'receipt', shop: toShop._id, direction: 'in',
            description: `Received ${line.pieces} pieces from ${fromStore.name}`,
            source: fromStore._id, sourceModel: 'Store', createdAt: date,
        }], { session, ordered: true });
    }
    return transferProducts;
};

// Puts a transfer's stock back: out of the shop (exact batches) and into the store.
const reverseTransfer = async (session, transfer) => {
    const legacy = transfer.products.some((p) => !p.allocations || p.allocations.length === 0);
    if (legacy) {
        throw new stock.StockError('This transfer was recorded before batch tracking and cannot be reversed automatically. Adjust stock with a new transfer instead.', 409);
    }
    for (const item of transfer.products) {
        const allocations = item.allocations.map((a) => ({ batchNumber: a.batchNumber, packSize: a.packSize, pieces: a.pieces }));
        await stock.removeExactFromShop(session, {
            product: item.product, shop: transfer.toLocation, allocations, sourceTransfer: transfer._id, label: item.productName || 'product',
        });
        await stock.addToStore(session, { product: item.product, store: transfer.fromLocation, allocations });
    }
    await InventoryActivity.deleteMany({ transfer: transfer._id }, { session });
};

// Creates a transfer: validates it, moves the stock and saves the record. `id` is optional
// (the seeder uses stable ids).
const recordTransfer = async (session, { user, body = {}, id }) => {
    const { fromStore, toShop, lines } = await readTransferRequest(session, body);
    const transferId = id || new mongoose.Types.ObjectId();
    const date = body.transferDate ? new Date(body.transferDate) : new Date();
    const products = await applyTransfer(session, { transferId, fromStore, toShop, lines, userId: user._id, date });
    const doc = new Transfer({
      _id: transferId,
      fromLocation: String(fromStore._id),
      toLocation: String(toShop._id),
      transferDate: date,
      transferredBy: user._id,
      notes: body.notes || `Transfer from ${fromStore.name} to ${toShop.name}`,
      products,
    });
    await doc.save({ session });
    return doc;
};

// Transfers saved before batch tracking have products without allocations; they cannot be
// reversed exactly, only corrected (below).
const isLegacyTransfer = (transfer) => (transfer.products || []).some((p) => !p.allocations || p.allocations.length === 0);

const linePieces = (line) => (line.packs || 0) * (line.piecesPerPack || 1) + (line.pieces || 0);

// Corrects a historical transfer by returning stock from its shop to its store, as a new linked
// record. The original transfer is not modified. Quantities default to the whole transfer and
// can be lowered per product (e.g. when part was sold); the shop must hold the stock, so stock
// can never go negative. One correction per transfer.
const recordTransferCorrection = async (session, { user, transferId, body = {}, id }) => {
  if (!mongoose.Types.ObjectId.isValid(transferId)) throw new stock.StockError('Transfer not found', 404);
  const transfer = await Transfer.findById(transferId).session(session).lean();
  if (!transfer) throw new stock.StockError('Transfer not found', 404);
  if (!isLegacyTransfer(transfer)) {
    throw new stock.StockError('This transfer has batch tracking: edit or delete it instead of correcting it.', 409);
  }
  if (await TransferCorrection.exists({ transfer: transfer._id }).session(session)) {
    throw new stock.StockError('This transfer has already been corrected.', 409);
  }
  const reason = String(body.reason || '').trim();
  if (!reason) throw new stock.StockError('A reason for the correction is required.');
  if (reason.length > 500) throw new stock.StockError('The reason must be at most 500 characters.');

  const store = mongoose.Types.ObjectId.isValid(transfer.fromLocation) ? await Store.findById(transfer.fromLocation).select('name').session(session).lean() : null;
  const shop = mongoose.Types.ObjectId.isValid(transfer.toLocation) ? await Shop.findById(transfer.toLocation).select('name').session(session).lean() : null;
  if (!store || !shop) throw new stock.StockError('The store or shop of this transfer no longer exists, so it cannot be corrected.', 409);

  // Original pieces per product.
  const original = new Map();
  for (const line of transfer.products) {
    const key = String(line.product);
    const prev = original.get(key) || { pieces: 0, name: line.productName };
    original.set(key, { pieces: prev.pieces + linePieces(line), name: prev.name || line.productName });
  }
  let lines;
  if (Array.isArray(body.products) && body.products.length) {
    lines = [];
    for (const item of body.products) {
      const orig = original.get(String(item.product));
      if (!orig) throw new stock.StockError('A corrected product is not part of this transfer.');
      const product = await Product.findById(item.product).select('name piecesPerPack').session(session).lean();
      if (!product) throw new stock.StockError('Product not found.');
      const pieces = stock.parseQuantity(item, product.piecesPerPack || 1, product.name);
      const line = lines.find((l) => String(l.product) === String(product._id));
      const total = (line ? line.pieces : 0) + pieces;
      if (total > orig.pieces) throw new stock.StockError(`Cannot return more ${product.name} than the transfer moved (${orig.pieces} pieces).`);
      if (line) line.pieces = total;
      else if (pieces > 0) lines.push({ product: product._id, name: product.name, pieces });
    }
  } else {
    lines = [...original].map(([product, o]) => ({ product, name: o.name, pieces: o.pieces })).filter((l) => l.pieces > 0);
  }
  if (!lines.length) throw new stock.StockError('Enter a quantity to return for at least one product.');

  const correctionId = id || new mongoose.Types.ObjectId();
  const products = [];
  for (const line of lines) {
    const label = line.name || 'product';
    // Stock without batch tracking (labelled UNTRACKED) is returned first; the rest oldest first.
    const shopDoc = await InventoryShop.findOne({ product: line.product, shop: shop._id }).session(session).lean();
    const untracked = shopDoc ? shopDoc.batchBreakdown
      .filter((b) => !b.batchNumber || b.batchNumber === stock.LEGACY_BATCH)
      .reduce((sum, b) => sum + stock.piecesOf(b), 0) : 0;
    const first = Math.min(untracked, line.pieces);
    const allocations = [
      ...(first ? await stock.removeFromShop(session, { product: line.product, shop: shop._id, pieces: first, label, batchNumber: stock.LEGACY_BATCH }) : []),
      ...(line.pieces > first ? await stock.removeFromShop(session, { product: line.product, shop: shop._id, pieces: line.pieces - first, label }) : []),
    ];
    await stock.addToStore(session, { product: line.product, store: store._id, allocations });
    products.push({ product: line.product, productName: line.name, pieces: line.pieces, allocations });
    const common = { product: line.product, quantity: line.pieces, user: user._id, transferCorrection: correctionId };
    await InventoryActivity.create([{
      ...common, type: 'transfer', shop: shop._id, direction: 'out',
      description: `Returned ${line.pieces} pieces to ${store.name} (correction of a historical transfer)`,
      destination: store._id, destinationModel: 'Store',
    }, {
      ...common, type: 'receipt', store: store._id, direction: 'in',
      description: `Returned ${line.pieces} pieces from ${shop.name} (correction of a historical transfer)`,
      source: shop._id, sourceModel: 'Shop',
    }], { session, ordered: true });
  }
  const [correction] = await TransferCorrection.create([{
    _id: correctionId, transfer: transfer._id, shop: shop._id, store: store._id, products, reason, createdBy: user._id,
  }], { session });
  return correction;
};

module.exports = {
  readTransferRequest, applyTransfer, reverseTransfer, recordTransfer, isLegacyTransfer, recordTransferCorrection,
};
