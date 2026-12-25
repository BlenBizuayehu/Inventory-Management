const Sale = require('../models/Sale');
const Product = require('../models/Product');
const InventoryShop = require('../models/InventoryShop');
const InvoiceItem = require('../models/InvoiceItem');
const Batch = require('../models/Batch');
const mongoose = require('mongoose');
const Credit=require('../models/Credit');
const InventoryActivity = require('../models/InventoryActivity');
const SystemSettings = require('../models/SystemSettings');
const { canAccessShop, shopScope } = require('../utils/access');
const stock = require('../Services/stockService');

/**
 * @desc    Create a new sale
 * @route   POST /api/sales
 * @access  Private
 */


exports.createSale = async (req, res) => {
  // Sellers may only sell in shops they are assigned to (owners and admins: any shop).
  if (!req.body?.shop) {
    return res.status(400).json({ success: false, error: 'Shop ID is required' });
  }
  if (!canAccessShop(req.user, req.body.shop)) {
    return res.status(403).json({ success: false, error: 'Not authorized to sell in this shop' });
  }
  try {
    const savedSale = await stock.runInTransaction(async (session) => {
    const { items = [], paymentMethod, shop, discount = 0, customerName = '', customerContact = '', paymentDetails = '', notes = '', batchTrackingEnabled = false } = req.body;
    const userId = req.user._id; // Get user ID from protect middleware

    if (items.length === 0) throw new Error('At least one sale item is required.');
    if (paymentMethod === 'Credit' && !customerName) throw new Error('Customer name is required for credit sales.');
    
    // ... (your VAT and currency logic)
    const VAT_RATE = 0.10; // Placeholder
    const CURRENCY = 'USD'; // Placeholder

    const processedItems = [];
    let subtotal = 0;
    let totalVAT = 0;

    for (const item of items) {
      const product = await Product.findById(item.product).session(session);
      if (!product) throw new Error(`Product not found.`);
      
      const packSize = product.piecesPerPack || 1;
      const quantity = (Number(item.packs || 0) * packSize) + Number(item.pieces || 0);
      if (quantity <= 0) throw new Error(`Quantity must be > 0.`);
      
      const unitPriceBeforeVAT = item.unitPrice;
      const unitVAT = parseFloat((unitPriceBeforeVAT * VAT_RATE).toFixed(2));
      const unitPriceWithVAT = unitPriceBeforeVAT + unitVAT;
      const lineTotal = parseFloat((unitPriceWithVAT * quantity).toFixed(2));
      
      subtotal += (unitPriceBeforeVAT * quantity);
      totalVAT += (unitVAT * quantity);
      
      processedItems.push({
          product: product._id, productName: product.name, productSku: product.sku, quantity, unitPriceBeforeVAT, unitVAT, unitPrice: unitPriceWithVAT, totalPrice: lineTotal, packs: item.packs, pieces: item.pieces, packSize,
      });
    }

    // Stock deduction (FIFO by batch); fails without writing anything if stock is short.
    for (const item of processedItems) {
        await stock.removeFromShop(session, { product: item.product, shop, pieces: item.quantity, label: item.productName });
        await InventoryActivity.create([{
            type: 'sale',
            shop: shop,
            product: item.product,
            quantity: item.quantity,
            packs: item.packs,
            pieces: item.pieces,
            packSize: item.packSize,
            user: userId,
            direction: 'out',
            description: `Sale to ${customerName || 'customer'}.`
        }], { session });
    }

    const finalTotal = parseFloat(((subtotal + totalVAT) - discount).toFixed(2));

    const sale = new Sale({
        shop, customerName, items: processedItems, subtotal, totalVAT, tax: totalVAT, discount, total: finalTotal, paymentMethod, paymentDetails, notes, batchTrackingEnabled, createdBy: userId, currency: CURRENCY,
    });
    const saved = await sale.save({ session });

    if (saved.paymentMethod === 'Credit') {
        const creditRecord = new Credit({
            sale: saved._id, shop: saved.shop, customerName: saved.customerName, customerContact, totalAmount: saved.total, outstandingBalance: saved.total, createdBy: userId,
        });
        await creditRecord.save({ session });
        saved.credit = creditRecord._id;
        await saved.save({ session });
    }
    return saved;
    });
    res.status(201).json({ success: true, data: savedSale });

  } catch (error) {
    if (error instanceof stock.StockError) {
      return res.status(error.status).json({ success: false, error: error.message });
    }
    console.error('Sale creation error:', error);
    res.status(400).json({ success: false, error: error.message });
  }
};
/**
 * @desc    Get sales with optional filters
 * @route   GET /api/sales
 * @access  Private
 */
// controllers/SalesController.js

exports.getSales = async (req, res) => {
  try {
    const { startDate, endDate, shop, batchTracking } = req.query;
    
    const filter = {};
    
    if (startDate && endDate) {
      // Add validation for dates if necessary
      filter.createdAt = {
        $gte: new Date(startDate),
        $lte: new Date(endDate)
      };
    }
    
    // Limit to the user's shops; a requested shop outside them matches nothing.
    Object.assign(filter, shopScope(req.user));
    if (shop) {
      filter.shop = canAccessShop(req.user, shop) ? shop : { $in: [] };
    }
    
    if (batchTracking) {
      filter.batchTrackingEnabled = batchTracking === 'true';
    }
    
    // --- THIS IS THE CORRECTED PART ---
    const sales = await Sale.find(filter)
      // Populate the full documents. This is safer. If a referenced document (e.g., a deleted user)
      // is not found, the populated field will be `null` instead of crashing the query.
      .populate('customer') // Populates the entire customer document
      .populate('items.product') // Populates the product within each item
      .populate('createdBy', 'username email role') // never the password hash
      .populate('shop') // Also populate the shop for display
      .sort({ createdAt: -1 });
    // --- END OF CORRECTION ---
    
    res.status(200).json({
      success: true,
      count: sales.length,
      data: sales
    });
  } catch (error) {
    // --- ADDED BETTER ERROR LOGGING ---
    // This will print the detailed error to your backend console, helping you debug.
    console.error('CRITICAL ERROR in getSales controller:', error);
    
    // Send a generic, user-friendly error message to the frontend.
    res.status(500).json({
      success: false,
      error: 'An internal server error occurred while fetching sales data.'
    });
  }
};

/**
 * @desc    Get sale by ID
 * @route   GET /api/sales/:id
 * @access  Private
 */
exports.getSale = async (req, res) => {
  try {
    const sale = await Sale.findById(req.params.id)
      .populate('customer', 'name phone email')
      .populate('items.product', 'name sku currentSellPrice')
      .populate('items.batch', 'batchNumber buyPrice')
      .populate('createdBy', 'name')
      .populate('shop', 'name location');
    
    // Sales in other shops are reported as not found.
    if (!sale || !canAccessShop(req.user, sale.shop?._id || sale.shop)) {
      return res.status(404).json({
        success: false,
        error: 'Sale not found'
      });
    }
    
    res.status(200).json({
      success: true,
      data: sale
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
};

/**
 * @desc    Get batches for a product
 * @route   GET /api/sales/batches/:productId
 * @access  Private
 */
exports.getProductBatches = async (req, res) => {
  try {
    const { productId } = req.params;
    const { shop } = req.query;

    if (!shop) {
      return res.status(400).json({ success: false, error: 'Shop ID is required' });
    }
    if (!canAccessShop(req.user, shop)) {
      return res.status(403).json({ success: false, error: 'Not authorized to access this shop' });
    }
    if (!mongoose.Types.ObjectId.isValid(productId) || !mongoose.Types.ObjectId.isValid(shop)) {
      return res.status(400).json({ success: false, error: 'Invalid product or shop ID' });
    }

    // Shop stock is kept in InventoryShop, per batch number (read only here).
    const [inventory, product] = await Promise.all([
      InventoryShop.findOne({ product: productId, shop }).lean(),
      Product.findById(productId).select('currentSellPrice').lean(),
    ]);
    if (!inventory || !product) {
      return res.status(200).json({ success: true, data: [] });
    }

    const batchNumbers = [...new Set(inventory.batchBreakdown.map(b => b.batchNumber))];
    const invoiceItems = await InvoiceItem.find({ product: productId, batchNumber: { $in: batchNumbers } })
      .select('batchNumber buyPrice')
      .lean();
    const buyPriceByBatch = Object.fromEntries(invoiceItems.map(i => [i.batchNumber, i.buyPrice]));

    const totals = {};
    for (const b of inventory.batchBreakdown) {
      const pieces = (b.packs || 0) * (b.packSize || 1) + (b.pieces || 0);
      if (pieces <= 0) continue;
      totals[b.batchNumber] = (totals[b.batchNumber] || 0) + pieces;
    }

    const availableBatches = Object.entries(totals).map(([batchNumber, availableQuantity]) => ({
      batchId: batchNumber, // batches are identified by number in shop stock
      batchNumber,
      currentPrice: product.currentSellPrice || 0,
      buyPrice: buyPriceByBatch[batchNumber] ?? null,
      availableQuantity,
    }));

    res.status(200).json({ success: true, data: availableBatches });
  } catch (error) {
    console.error('Error fetching product batches:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch batches' });
  }
};

// Add this new endpoint to get today's sales
exports.getTodaysSales = async (req, res) => {
  try {
    const { shop } = req.query;
    
    if (!shop) {
      return res.status(400).json({ 
        success: false, 
        error: 'Shop ID is required' 
      });
    }

    // Validate shop ID format
    if (!mongoose.Types.ObjectId.isValid(shop)) {
      return res.status(400).json({ 
        success: false, 
        error: 'Invalid shop ID format' 
      });
    }

    if (!canAccessShop(req.user, shop)) {
      return res.status(403).json({ success: false, error: 'Not authorized to access this shop' });
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const sales = await Sale.find({
      shop,
      createdAt: { $gte: today, $lt: tomorrow }
    })
      .populate('items.product', 'name sku')
      .sort({ createdAt: -1 });

    // Calculate daily totals
    const dailyTotals = sales.reduce((acc, sale) => {
      acc.subtotal += sale.subtotal || 0;
      acc.tax += sale.tax || 0;
      acc.total += sale.total || 0;
      return acc;
    }, { subtotal: 0, tax: 0, total: 0 });

    res.status(200).json({
      success: true,
      data: {
        sales,
        dailyTotals
      }
    });
  } catch (error) {
    console.error('Error fetching today\'s sales:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch today\'s sales'
    });
  }
};