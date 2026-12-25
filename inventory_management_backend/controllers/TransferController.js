const mongoose = require('mongoose');
const Transfer = require('../models/Transfer');
const Product = require('../models/Product');
const Shop = require('../models/Shop');
const Store = require('../models/Store');
const InventoryActivity = require('../models/InventoryActivity');
const { accessibleShopIds, canAccessShop } = require('../utils/access');

// Users without full access only see transfers into their assigned shops.
const transferScope = (user) => {
    const ids = accessibleShopIds(user);
    return ids === null ? {} : { toLocation: { $in: ids } };
};
const canSeeTransfer = (user, transfer) => accessibleShopIds(user) === null || canAccessShop(user, transfer.toLocation);

const stock = require('../Services/stockService');

const sendError = (res, err, fallback) => {
    if (err instanceof stock.StockError) {
        return res.status(err.status).json({ success: false, error: err.message, message: err.message });
    }
    console.error(`${fallback}:`, err);
    return res.status(500).json({ success: false, error: fallback });
};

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

// @desc    Create new transfer (moves stock from a store to a shop)
// @route   POST /api/transfers
// @access  Private/Admin
exports.createTransfer = async (req, res) => {
    try {
        const transfer = await stock.runInTransaction(async (session) => {
            const { fromStore, toShop, lines } = await readTransferRequest(session, req.body);
            const transferId = new mongoose.Types.ObjectId();
            const date = req.body.transferDate ? new Date(req.body.transferDate) : new Date();
            const products = await applyTransfer(session, { transferId, fromStore, toShop, lines, userId: req.user._id, date });
            const doc = new Transfer({
                _id: transferId,
                fromLocation: String(fromStore._id),
                toLocation: String(toShop._id),
                transferDate: date,
                transferredBy: req.user._id,
                notes: req.body.notes || `Transfer from ${fromStore.name} to ${toShop.name}`,
                products,
            });
            await doc.save({ session });
            return doc;
        });
        res.status(201).json({ success: true, data: transfer });
    } catch (err) {
        sendError(res, err, 'Transfer failed');
    }
};

// @desc    Update transfer: reverse the original movement, then apply the edited one
// @route   PUT /api/transfers/:id
// @access  Private/Admin
exports.updateTransfer = async (req, res) => {
    try {
        const updated = await stock.runInTransaction(async (session) => {
            const transfer = await Transfer.findById(req.params.id).session(session);
            if (!transfer) throw new stock.StockError('Transfer not found', 404);
            const previousState = transfer.toObject();

            await reverseTransfer(session, transfer);
            const { fromStore, toShop, lines } = await readTransferRequest(session, req.body);
            const date = req.body.transferDate ? new Date(req.body.transferDate) : transfer.transferDate;
            const products = await applyTransfer(session, { transferId: transfer._id, fromStore, toShop, lines, userId: req.user._id, date });

            transfer.products = products;
            transfer.fromLocation = String(fromStore._id);
            transfer.toLocation = String(toShop._id);
            transfer.transferDate = date;
            if (req.body.notes !== undefined) transfer.notes = req.body.notes;
            transfer.editHistory.push({ editedBy: req.user._id, editedAt: new Date(), previousState });
            await transfer.save({ session });
            return transfer;
        });
        res.status(200).json({ success: true, data: updated });
    } catch (err) {
        sendError(res, err, 'Update failed');
    }
};

// @desc    Delete transfer and return its stock to the store
// @route   DELETE /api/transfers/:id
// @access  Private/Admin
exports.deleteTransfer = async (req, res) => {
    try {
        await stock.runInTransaction(async (session) => {
            const transfer = await Transfer.findById(req.params.id).session(session);
            if (!transfer) throw new stock.StockError('Transfer not found', 404);
            await reverseTransfer(session, transfer);
            await Transfer.deleteOne({ _id: transfer._id }, { session });
        });
        res.status(200).json({ success: true, data: { id: req.params.id } });
    } catch (err) {
        sendError(res, err, 'Delete failed');
    }
};


// @desc    Get all transfers
// @route   GET /api/transfers
// In controllers/transfers.js
exports.getTransfers = async (req, res, next) => {
  try {
    const transfers = await Transfer.find(transferScope(req.user))
      .populate([
        { path: 'products.product', select: 'name sku packSize' },
        { path: 'transferredBy', select: 'name email' },
        { path: 'fromLocation', select: 'name' },
        { path: 'toLocation', select: 'name' }
      ])
      .sort({ transferDate: -1 })
      .lean();

    res.status(200).json({ success: true, data: transfers });
  } catch (err) {
    next(err);
  }
};

exports.getTransfer = async (req, res, next) => {
  try {
    const transfer = await Transfer.findById(req.params.id)
      .populate([
        { path: 'products.product', select: 'name sku packSize' },
        { path: 'transferredBy', select: 'name email' },
        { path: 'editHistory.editedBy', select: 'name email' },
        { path: 'editHistory.previousState.products.product', select: 'name sku packSize' },
        { path: 'fromLocation', select: 'name' },
        { path: 'toLocation', select: 'name' }
      ]);

    if (!transfer || !canSeeTransfer(req.user, transfer)) {
      return res.status(404).json({ success: false, error: 'Transfer not found' });
    }
    res.status(200).json({ success: true, data: transfer });
  } catch (err) {
    next(err);
  }
};

// @desc    Get locations (shops and stores)
// @route   GET /api/locations
// @access  Private
exports.getLocations = async (req, res, next) => {
    try {
        // Staff only get their own shops; store names are needed to read their transfers.
        const ids = accessibleShopIds(req.user);
        const shops = await Shop.find(ids === null ? {} : { _id: { $in: ids } }).select('name location');
        const stores = await Store.find().select('name address');
        res.status(200).json({
            success: true,
            data: {
                shops: shops.map(s => ({ type: 'shop', id: s._id, name: s.name, location: s.location })),
                stores: stores.map(s => ({ type: 'store', id: s._id, name: s.name, address: s.address }))
            }
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Get transfer history (this is for the history page)
// @route   GET /api/transfers/:id/history
// @access  Private
exports.getTransferHistory = async (req, res, next) => {
    try {
        const transfer = await Transfer.findById(req.params.id)
            .populate('editHistory.editedBy', 'name email')
            .populate('editHistory.previousState.products.product', 'name sku packSize');

        if (!transfer || !canSeeTransfer(req.user, transfer)) {
            return res.status(404).json({ success: false, error: 'Transfer not found' });
        }
        res.status(200).json({ success: true, data: transfer.editHistory });
    } catch (err) {
        next(err);
    }
};