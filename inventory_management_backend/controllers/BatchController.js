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
const { placeInvoiceStock } = require('../Services/purchaseService');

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

// Places received invoice stock into stores (Services/purchaseService.placeInvoiceStock).
exports.createBatchPlacements = asyncHandler(async (req, res) => {
  const { invoiceId, placements } = req.body || {};
  try {
    const results = await stock.runInTransaction((session) => placeInvoiceStock(session, { user: req.user, invoiceId, placements }));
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