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
const Customer = require('../models/Customer');
const { round2, isMoney } = require('../utils/money');

const PAYMENT_METHODS = ['Cash', 'Bank Transfer', 'Check', 'Credit', 'Other'];

// Cost per piece of each batch number, from the invoice line that created it.
const batchCosts = async (session, productId, batchNumbers) => {
  const items = await InvoiceItem.find({ product: productId, batchNumber: { $in: batchNumbers } })
    .select('batchNumber buyPrice').session(session).lean();
  return Object.fromEntries(items.map((i) => [i.batchNumber, i.buyPrice]));
};

/**
 * @desc    Create a new sale. Prices, VAT and currency come from the server (product price and
 *          system settings); the client only says what and how much. Stock, sale and credit
 *          are written in one transaction.
 * @route   POST /api/sales
 * @access  Private (owner, admin, or sales.create in an assigned shop)
 */
exports.createSale = async (req, res) => {
  const body = req.body || {};
  if (!body.shop || !mongoose.Types.ObjectId.isValid(body.shop)) {
    return res.status(400).json({ success: false, error: 'Shop ID is required' });
  }
  if (!canAccessShop(req.user, body.shop)) {
    return res.status(403).json({ success: false, error: 'Not authorized to sell in this shop' });
  }
  const { items, paymentMethod, shop, paymentDetails = '', notes = '', batchTrackingEnabled = false } = body;
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ success: false, error: 'At least one sale item is required.' });
  }
  if (!PAYMENT_METHODS.includes(paymentMethod)) {
    return res.status(400).json({ success: false, error: `Payment method must be one of: ${PAYMENT_METHODS.join(', ')}.` });
  }
  const discount = Number(body.discount || 0);
  if (!isMoney(discount)) {
    return res.status(400).json({ success: false, error: 'Discount must be an amount of zero or more.' });
  }

  try {
    const savedSale = await stock.runInTransaction(async (session) => {
      const userId = req.user._id;
      const settings = await SystemSettings.getSettings();
      const vatRate = settings.vatRate;

      let customer = null;
      if (body.customer) {
        if (!mongoose.Types.ObjectId.isValid(body.customer)) throw new stock.StockError('Invalid customer.');
        customer = await Customer.findById(body.customer).session(session);
        if (!customer || String(customer.shop) !== String(shop)) throw new stock.StockError('Customer not found in this shop.');
      }
      const customerName = (customer ? customer.name : String(body.customerName || '')).trim();
      const customerContact = (customer ? customer.phone || '' : String(body.customerContact || '')).trim();
      if (paymentMethod === 'Credit' && !customerName) throw new stock.StockError('Customer name is required for credit sales.');

      const processedItems = [];
      let subtotal = 0;
      let totalVAT = 0;
      let totalCost = 0;
      let costKnown = true;

      for (const item of items) {
        if (!mongoose.Types.ObjectId.isValid(item.product)) throw new stock.StockError('Invalid product.');
        const product = await Product.findById(item.product).session(session);
        if (!product) throw new stock.StockError('Product not found.');
        const packSize = product.piecesPerPack || 1;
        const quantity = stock.parseQuantity(item, packSize, product.name);
        if (quantity <= 0) throw new stock.StockError(`Quantity for ${product.name} must be more than zero.`);
        const unitPriceBeforeVAT = round2(product.currentSellPrice || 0);
        if (unitPriceBeforeVAT <= 0) throw new stock.StockError(`${product.name} has no selling price set.`);

        const batchNumber = batchTrackingEnabled && item.batchNumber ? String(item.batchNumber) : undefined;
        const used = await stock.removeFromShop(session, { product: product._id, shop, pieces: quantity, label: product.name, batchNumber });
        const costs = await batchCosts(session, product._id, used.map((u) => u.batchNumber));
        const batches = used.map((u) => ({ batchNumber: u.batchNumber, pieces: u.pieces, costPrice: costs[u.batchNumber] }));
        const lineCostKnown = batches.every((b) => typeof b.costPrice === 'number');
        const lineCost = lineCostKnown ? round2(batches.reduce((s, b) => s + b.pieces * b.costPrice, 0)) : undefined;
        if (lineCostKnown) totalCost += lineCost; else costKnown = false;

        const unitVAT = round2(unitPriceBeforeVAT * vatRate);
        const unitPrice = round2(unitPriceBeforeVAT + unitVAT);
        subtotal += round2(unitPriceBeforeVAT * quantity);
        totalVAT += round2(unitVAT * quantity);
        processedItems.push({
          product: product._id, quantity, unitPriceBeforeVAT, unitVAT, unitPrice,
          totalPrice: round2(unitPrice * quantity),
          batchNumber: batches.length === 1 ? batches[0].batchNumber : undefined,
          costPrice: lineCostKnown ? Math.round((lineCost / quantity) * 10000) / 10000 : undefined,
          batches,
        });

        await InventoryActivity.create([{
          type: 'sale', shop, product: product._id, quantity, packs: Number(item.packs || 0), pieces: Number(item.pieces || 0),
          packSize, user: userId, direction: 'out', description: `Sale to ${customerName || 'customer'}.`,
        }], { session });
      }

      subtotal = round2(subtotal);
      totalVAT = round2(totalVAT);
      const isOwner = req.user.role === 'owner';
      const maxDiscount = isOwner ? round2(subtotal + totalVAT) : round2(subtotal * (settings.maxDiscountPercent ?? 10) / 100);
      if (discount > maxDiscount) {
        throw new stock.StockError(`Discount cannot exceed ${maxDiscount.toFixed(2)} ${settings.currency}${isOwner ? '' : ` (${settings.maxDiscountPercent ?? 10}% of the subtotal)`}.`);
      }
      const total = round2(subtotal + totalVAT - discount);

      const sale = new Sale({
        shop, customer: customer?._id, customerName, items: processedItems, subtotal, totalVAT, tax: totalVAT, discount, total,
        totalCost: costKnown ? round2(totalCost) : undefined,
        grossProfit: costKnown ? round2(subtotal - discount - totalCost) : undefined,
        paymentMethod, paymentDetails, notes, batchTrackingEnabled: Boolean(batchTrackingEnabled), createdBy: userId, currency: settings.currency,
      });
      const saved = await sale.save({ session });

      if (paymentMethod === 'Credit') {
        const [credit] = await Credit.create([{
          sale: saved._id, shop, customer: customer?._id, customerName, customerContact,
          totalAmount: total, outstandingBalance: total, status: total > 0 ? 'Outstanding' : 'Paid', createdBy: userId,
        }], { session });
        saved.credit = credit._id;
        await saved.save({ session });
      }
      return saved;
    });
    res.status(201).json({ success: true, data: savedSale });
  } catch (error) {
    if (error instanceof stock.StockError) {
      return res.status(error.status).json({ success: false, error: error.message });
    }
    if (error.name === 'ValidationError') {
      return res.status(400).json({ success: false, error: error.message });
    }
    console.error('Sale creation error:', error);
    res.status(500).json({ success: false, error: 'Sale failed' });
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
      .populate('createdBy', 'username')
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