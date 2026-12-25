// Transfers: moving stock from a store (warehouse) to a shop. The HTTP controller and the demo
// seeder both use these. Every function runs inside a transaction session supplied by the
// caller and throws a StockError (with an HTTP status) for anything the user can fix.
const mongoose = require('mongoose');
const Transfer = require('../models/Transfer');
const Product = require('../models/Product');
const Shop = require('../models/Shop');
const Store = require('../models/Store');
const InventoryActivity = require('../models/InventoryActivity');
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

module.exports = { readTransferRequest, applyTransfer, reverseTransfer, recordTransfer };
