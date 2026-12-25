const Batch = require('../models/Batch');
const invoiceItem = require('../models/InvoiceItem');
const BatchAssignment = require('../models/BatchAssignment.js');
const InventoryStore = require('../models/InventoryStore');
const mongoose = require('mongoose');
const Invoice = require('../models/Invoice');
const Placement=require('../models/Placement.js');
const InventoryActivity=require('../models/InventoryActivity.js');
const asyncHandler = require('../middleware/async');
const Store = require('../models/Store');
const stock = require('../Services/stockService');

// Fetch batches for product (internal use)
exports.fetchBatchesForProduct = async (productId, location) => {
  try {
    const batches = await Batch.find({ 
      product: productId,
      'allocations.store': location,
      'allocations.quantity': { $gt: 0 }
    }).lean();
    return batches;
  } catch (err) {
    console.error("Failed to fetch batches:", err);
    return [];
  }
};

// Get batches with filtering
exports.getBatches = async (req, res) => {
  try {
    const { product, location } = req.query;
    
    const query = {};
    if (product) query.product = product;
    
    // If location specified, only show batches with allocations there
    if (location) {
      query['allocations.store'] = location;
      query['allocations.quantity'] = { $gt: 0 };
    }
    
    const batches = await Batch.find(query)
      .populate('product', 'name sku')
      .populate('allocations.store', 'name location')
      .populate('invoiceItem', 'invoiceNumber');
      
    res.status(200).json({
      success: true,
      data: batches
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
};

// Get batch distribution across locations
exports.getBatchLocations = async (req, res) => {
  try {
    const { batchId } = req.params;

    const batch = await Batch.findById(batchId)
      .populate('product', 'name sku')
      .populate('invoiceItem', 'invoiceDate invoiceNumber')
      .populate('allocations.store', 'name location');

    if (!batch) {
      return res.status(404).json({
        success: false,
        error: 'Batch not found'
      });
    }

    res.json({
      success: true,
      data: {
        batchInfo: {
          number: batch.batchNumber,
          product: batch.product,
          origin: batch.invoiceItem,
          totalRemaining: batch.remainingQuantity
        },
        allocations: batch.allocations.filter(a => a.quantity > 0)
      }
    });
  } catch (error) {
    res.status(500).json({ 
      success: false,
      error: error.message 
    });
  }
};

// controllers/BatchController.js

// controllers/BatchController.js

// Pieces bought on an invoice line (quantityBought is in packs or pieces per unitMode).
const itemTotalPieces = (item) => (item.unitMode === 'pack'
  ? item.quantityBought * (item.piecesPerPack || 1)
  : item.quantityBought);

// Places received invoice stock into stores. Each line is checked against what is still
// unplaced on its invoice item; all lines succeed or none do.
exports.createBatchPlacements = asyncHandler(async (req, res) => {
  const { invoiceId, placements } = req.body || {};
  if (!invoiceId || !mongoose.Types.ObjectId.isValid(invoiceId)) {
    return res.status(400).json({ success: false, error: 'A valid invoice ID is required.' });
  }
  if (!Array.isArray(placements) || placements.length === 0) {
    return res.status(400).json({ success: false, error: 'Placements array is required.' });
  }

  try {
    const results = await stock.runInTransaction(async (session) => {
      const invoice = await Invoice.findById(invoiceId).session(session);
      if (!invoice) throw new stock.StockError('Invoice not found.', 404);

      const created = [];
      const placedNow = {}; // invoiceItem id -> pieces placed in this request
      for (const p of placements) {
        if (!mongoose.Types.ObjectId.isValid(p.invoiceItem) || !mongoose.Types.ObjectId.isValid(p.store)) {
          throw new stock.StockError('Each placement needs a valid invoice item and store.');
        }
        const item = await invoiceItem.findOne({ _id: p.invoiceItem, invoice: invoice._id }).session(session);
        if (!item) throw new stock.StockError('Invoice item not found on this invoice.');
        if (p.product && String(p.product) !== String(item.product)) {
          throw new stock.StockError('Placement product does not match the invoice item.');
        }
        const packSize = item.piecesPerPack || 1;
        if (p.packSize !== undefined && Number(p.packSize) !== packSize) {
          throw new stock.StockError(`Pack size must match the invoice item (${packSize}).`);
        }
        const pieces = stock.parseQuantity(p, packSize, 'placement');
        if (pieces === 0) continue; // nothing entered for this line
        const store = await Store.findById(p.store).session(session);
        if (!store) throw new stock.StockError('Store not found.');
        const batchNumber = String(p.batchNumber || item.batchNumber || '').trim();
        if (!batchNumber) throw new stock.StockError('Batch number is required.');

        // Remaining = bought - already placed (from placement records, not the stored counter,
        // which older invoices kept in mixed units).
        const placedBefore = await Placement.find({ invoiceItem: item._id }).session(session).lean();
        const alreadyPlaced = placedBefore.reduce((sum, x) => sum + stock.piecesOf(x), 0) + (placedNow[item._id] || 0);
        const remaining = itemTotalPieces(item) - alreadyPlaced;
        if (pieces > remaining) {
          throw new stock.StockError(`Cannot place ${pieces} pieces: only ${Math.max(0, remaining)} remain unplaced on this invoice item.`, 409);
        }
        placedNow[item._id] = (placedNow[item._id] || 0) + pieces;
        // Writing the item also makes concurrent placements of it conflict (one retries).
        item.quantityRemaining = remaining - pieces;
        await item.save({ session });

        const { packs, pieces: loose } = stock.split(pieces, packSize);
        const [placement] = await Placement.create([{
          invoice: invoice._id, invoiceItem: item._id, product: item.product, store: store._id,
          batchNumber, packs, pieces: loose, packSize,
        }], { session });
        created.push(placement);

        await stock.addToStore(session, {
          product: item.product, store: store._id,
          allocations: [{ batchNumber, packSize, pieces }],
        });
        await InventoryActivity.create([{
          store: store._id, type: 'placement', quantity: pieces, packs, pieces: loose, packSize,
          product: item.product, user: req.user._id, batch: batchNumber, direction: 'in',
          description: `Stock placed from invoice #${invoice.invoiceNumber}`,
        }], { session });
      }
      if (created.length === 0) throw new stock.StockError('No valid quantities were submitted for placement.');
      return created;
    });
    res.status(201).json({ success: true, data: results });
  } catch (error) {
    if (error instanceof stock.StockError) {
      return res.status(error.status).json({ success: false, error: error.message, message: error.message });
    }
    console.error('Batch placement error:', error);
    res.status(500).json({ success: false, error: 'Placement failed' });
  }
});
// In your backend controller (e.g., batchesController.js)
// In batchesController.js
exports.getPlacementsByInvoice = asyncHandler(async (req, res) => {
  try {
    const { invoiceId } = req.query;
    
    if (!invoiceId) {
      return res.status(400).json({ 
        success: false,
        error: 'Invoice ID is required' 
      });
    }

    const placements = await Placement.find({ invoice: invoiceId })
      .populate('store', 'name')
      .populate('product', 'name');

    res.status(200).json({
      success: true,
      data: placements
    });
  } catch (error) {
    console.error('Error fetching placements:', error);
    res.status(500).json({ 
      success: false,
      error: 'Failed to fetch placements' 
    });
  }
});







const migratePlacementsToInventory = async () => {
  const session = await mongoose.startSession();
  session.startTransaction();
  
  try {
    const placements = await Placement.find().session(session);

    for (const placement of placements) {
      await InventoryStore.findOneAndUpdate(
        { product: placement.product, store: placement.store },
        {
          $push: {
            batchBreakdown: {
              batchNumber: placement.batchNumber,
              packs: placement.packs,
              pieces: placement.pieces,
              packSize: placement.packSize
            }
          },
          $set: { lastUpdated: new Date() }
        },
        { upsert: true, session }
      );
    }

    await session.commitTransaction();
    console.log('Successfully migrated placements to inventory');
  } catch (error) {
    await session.abortTransaction();
    console.error('Migration failed:', error);
    throw error;
  } finally {
    session.endSession();
  }
};

// Run with: 
// migratePlacementsToInventory().then(() => process.exit(0)).catch(() => process.exit(1));