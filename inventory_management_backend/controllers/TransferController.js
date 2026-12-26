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
const { readTransferRequest, applyTransfer, reverseTransfer, recordTransfer, isLegacyTransfer, recordTransferCorrection } = require('../Services/transferService');
const TransferCorrection = require('../models/TransferCorrection');

const sendError = (res, err, fallback) => {
    if (err instanceof stock.StockError) {
        return res.status(err.status).json({ success: false, error: err.message, message: err.message });
    }
    console.error(`${fallback}:`, err);
    return res.status(500).json({ success: false, error: fallback });
};

// @desc    Create new transfer (moves stock from a store to a shop)
// @route   POST /api/transfers
// @access  Private/Admin
exports.createTransfer = async (req, res) => {
    try {
        const transfer = await stock.runInTransaction((session) => recordTransfer(session, { user: req.user, body: req.body }));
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

// @desc    Transfers recorded before batch tracking, with their correction (if any)
// @route   GET /api/transfers/historical
exports.getHistoricalTransfers = async (req, res, next) => {
  try {
    const transfers = await Transfer.find({
      ...transferScope(req.user),
      products: { $elemMatch: { $or: [{ allocations: { $exists: false } }, { allocations: { $size: 0 } }] } },
    }).select('fromLocation toLocation transferDate products notes').sort({ transferDate: -1 }).lean();
    const corrections = await TransferCorrection.find({ transfer: { $in: transfers.map((t) => t._id) } }).select('transfer createdAt').lean();
    const corrected = new Map(corrections.map((c) => [String(c.transfer), c]));
    const ids = transfers.flatMap((t) => [t.fromLocation, t.toLocation]).filter((v) => mongoose.Types.ObjectId.isValid(v));
    const [stores, shops] = await Promise.all([
      Store.find({ _id: { $in: ids } }).select('name').lean(),
      Shop.find({ _id: { $in: ids } }).select('name').lean(),
    ]);
    const nameOf = new Map([...stores, ...shops].map((l) => [String(l._id), l.name]));
    res.status(200).json({
      success: true,
      data: transfers.map((t) => ({
        _id: t._id, transferDate: t.transferDate, notes: t.notes,
        from: nameOf.get(String(t.fromLocation)) || 'Unknown store',
        to: nameOf.get(String(t.toLocation)) || 'Unknown shop',
        products: (t.products || []).length,
        correctedAt: corrected.get(String(t._id))?.createdAt || null,
      })),
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Correct a historical transfer by returning its stock to the store (new linked record)
// @route   POST /api/transfers/:id/correction
exports.correctTransfer = async (req, res) => {
  try {
    const correction = await stock.runInTransaction((session) => recordTransferCorrection(session, {
      user: req.user, transferId: req.params.id, body: req.body || {},
    }));
    res.status(201).json({ success: true, data: correction });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ success: false, error: 'This transfer has already been corrected.' });
    sendError(res, err, 'Transfer correction failed');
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
    // Historical transfers (before batch tracking) cannot be edited; they can be corrected once.
    const data = transfer.toObject();
    data.legacy = isLegacyTransfer(data);
    data.correction = data.legacy ? await TransferCorrection.findOne({ transfer: transfer._id }).populate('createdBy', 'username').lean() : null;
    res.status(200).json({ success: true, data });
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