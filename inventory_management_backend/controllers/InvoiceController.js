

// controllers/invoiceController.js
const Invoice = require('../models/Invoice');
const InvoiceItem = require('../models/InvoiceItem');
const Supplier=require("../models/Supplier");
const Batch=require("../models/Batch");
const SystemSettings=require("../models/SystemSettings");
const Placement = require("../models/Placement");
const ProductPrice = require("../models/ProductPrice");
const { round2 } = require("../utils/money");
const { isValidObjectId } = require('mongoose');
const mongoose= require('mongoose');
const { Types: { ObjectId } } = mongoose;

exports.createInvoice = async (req, res) => {
  try {
    // Enhanced validation
    const requiredFields = ['supplier', 'invoiceNumber', 'items'];
    const missingFields = requiredFields.filter(field => !req.body[field]);
    
    if (missingFields.length > 0) {
      return res.status(400).json({
        message: `Missing required fields: ${missingFields.join(', ')}`,
        success: false
      });
    }

    // Validate items array
    if (!Array.isArray(req.body.items) || req.body.items.length === 0) {
      return res.status(400).json({
        message: 'At least one invoice item is required',
        success: false
      });
    }

    // Check if supplier exists
    const supplier = await Supplier.findById(req.body.supplier);
    if (!supplier) {
      return res.status(400).json({
        message: 'Supplier not found',
        success: false
      });
    }

    // Check for duplicate invoice number
    const existingInvoice = await Invoice.findOne({ 
      invoiceNumber: req.body.invoiceNumber 
    });
    
    if (existingInvoice) {
      return res.status(400).json({
        message: 'Invoice number already exists',
        success: false
      });
    }

    // Get system settings (VAT rate)
     const settings = await SystemSettings.getSettings();
    const vatRate = settings.vatRate; // Use the VAT rate from settings
    const currency = settings.currency; 


    // Create the invoice
    const invoice = new Invoice({
      supplier: req.body.supplier,
      supplierName: supplier.name,
      invoiceNumber: req.body.invoiceNumber,
      invoiceDate: new Date(req.body.invoiceDate),
      currency: currency
    });

    const savedInvoice = await invoice.save();

    // Create invoice items with enhanced validation
    // Create invoice items with enhanced validation
const invoiceItems = await Promise.all(
  req.body.items.map(async (item) => {
    if (!item.product || !item.buyPrice || !item.quantityBought) {
      throw new Error('Invalid item data');
    }
    
    const invoiceItem = new InvoiceItem({
      invoice: savedInvoice._id,
      product: item.product,
      buyPrice: parseFloat(item.buyPrice),
      quantityBought: parseInt(item.quantityBought),
      unitMode: item.unitMode || 'piece',
      piecesPerPack: item.piecesPerPack || 1,
      // Unplaced pieces (placements are counted in pieces).
      quantityRemaining: itemPieces(item.unitMode || 'piece', parseInt(item.quantityBought), item.piecesPerPack || 1),
      batchNumber: `${savedInvoice.invoiceNumber}-${item.product}`
    });
    
    const savedItem = await invoiceItem.save();

    // Create batch with all required fields
    await Batch.create({
      invoiceItem: savedItem._id,
      product: item.product, // Required field
      batchNumber: savedItem.batchNumber,
      originalQuantity: item.quantityBought,
      remainingQuantity: item.quantityBought, // Required field
      packSize: item.piecesPerPack || 1,
      purchasePrice: item.buyPrice,
      currentPrice: item.buyPrice * 1.2,
      // Optional fields
      location: req.body.location || 'main-store',
      availablePacks: Math.floor(item.quantityBought / (item.piecesPerPack || 1)),
      availablePieces: item.quantityBought % (item.piecesPerPack || 1)
    });
    
    return savedItem;
  })
);

    

    // Totals: buyPrice is per piece (as entered and shown in the app).
    const subtotal = round2(invoiceItems.reduce((sum, item) => sum + item.buyPrice * itemPieces(item.unitMode, item.quantityBought, item.piecesPerPack), 0));
    const vatAmount = round2(subtotal * vatRate);
    const total = round2(subtotal + vatAmount);

    // Update invoice with totals
    savedInvoice.subtotal = subtotal;
    savedInvoice.vatAmount = vatAmount;
    savedInvoice.total = total;
    await savedInvoice.save();

    res.status(201).json({
      message: 'Invoice created successfully',
      success: true,
      data: {
        invoice: savedInvoice,
        items: invoiceItems,
        nextStep: `/batch-placement/${savedInvoice._id}`
      }
    });
  } catch (error) {
    console.error('Invoice creation error:', error);
    res.status(500).json({
      message: error.message || 'Server error',
      success: false,
      error: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
};
exports.getAllInvoices = async (req, res) => {
  try {
    const invoices = await Invoice.find()
      .sort({ invoiceDate: -1 })
      .lean();
    
    const invoicesWithItems = await Promise.all(
      invoices.map(async (invoice) => {
        const items = await InvoiceItem.find({ invoice: invoice._id })
          .populate('product', 'name')
          .lean();
        return { 
          ...invoice, 
          items,
          supplierName: invoice.supplierName // Make sure this field is included
        };
      })
    );

    res.status(200).json({
      success: true,
      data: invoicesWithItems
    });
  } catch (error) {
    console.error('Error fetching invoices:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch invoices'
    });
  }
};


const itemPieces = (unitMode, quantity, piecesPerPack) => (unitMode === 'pack' ? quantity * (piecesPerPack || 1) : quantity);
const placedPiecesByItem = async (invoiceId, session) => {
  const placements = await Placement.find({ invoice: invoiceId }).session(session).lean();
  const byItem = {};
  for (const p of placements) {
    byItem[p.invoiceItem] = (byItem[p.invoiceItem] || 0) + (p.packs || 0) * (p.packSize || 1) + (p.pieces || 0);
  }
  return byItem;
};
const fail = (message, status = 400) => Object.assign(new Error(message), { status, expose: true });

// Delete invoice. Refused once any of its stock has been placed or priced, because the
// placed stock, its batches and price history would be left without a source.
exports.deleteInvoice = async (req, res) => {
  try {
    await mongoose.connection.transaction(async (session) => {
      const invoice = await Invoice.findById(req.params.id).session(session);
      if (!invoice) throw fail('Invoice not found', 404);
      if (await Placement.exists({ invoice: invoice._id }).session(session)) {
        throw fail('This invoice has stock placed in stores and cannot be deleted.', 409);
      }
      const items = await InvoiceItem.find({ invoice: invoice._id }).select('_id').session(session).lean();
      const itemIds = items.map((i) => i._id);
      const batchIds = (await Batch.find({ invoiceItem: { $in: itemIds } }).select('_id').session(session).lean()).map((b) => b._id);
      if (await ProductPrice.exists({ $or: [{ invoiceItem: { $in: itemIds } }, { batch: { $in: [...itemIds, ...batchIds] } }] }).session(session)) {
        throw fail('This invoice has price records and cannot be deleted.', 409);
      }
      await Batch.deleteMany({ _id: { $in: batchIds } }, { session });
      await InvoiceItem.deleteMany({ invoice: invoice._id }, { session });
      await Invoice.deleteOne({ _id: invoice._id }, { session });
    });
    res.status(200).json({ success: true, message: 'Invoice deleted successfully' });
  } catch (err) {
    if (err.expose) return res.status(err.status).json({ success: false, message: err.message, error: err.message });
    console.error('Delete invoice error:', err);
    res.status(500).json({ success: false, message: 'Failed to delete invoice' });
  }
};

// Update invoice. Lines that already have stock placed keep their unit and pack size, cannot be
// removed and cannot drop below what was placed; the unplaced remainder is recalculated rather
// than reset.
exports.updateInvoice = async (req, res) => {
  const { supplier, invoiceNumber, invoiceDate, items } = req.body || {};
  if (!supplier || !invoiceNumber || !invoiceDate || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ success: false, message: 'Missing required fields' });
  }
  for (const item of items) {
    const qty = Number(item.quantityBought);
    const price = Number(item.buyPrice);
    if (!item.product || !isValidObjectId(item.product) || !Number.isInteger(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) {
      return res.status(400).json({ success: false, message: 'All items must have a product, a buy price of zero or more and a whole quantity above zero' });
    }
  }
  if (new Set(items.map((i) => String(i.product))).size !== items.length) {
    return res.status(400).json({ success: false, message: 'Each product may appear only once per invoice' });
  }

  try {
    const updated = await mongoose.connection.transaction(async (session) => {
      const invoice = await Invoice.findById(req.params.id).session(session);
      if (!invoice) throw fail('Invoice not found', 404);
      const supplierDoc = await Supplier.findById(supplier).session(session);
      if (!supplierDoc) throw fail('Supplier not found');
      if (await Invoice.exists({ invoiceNumber, _id: { $ne: invoice._id } }).session(session)) {
        throw fail('Invoice number already exists');
      }

      const existing = await InvoiceItem.find({ invoice: invoice._id }).session(session);
      const placed = await placedPiecesByItem(invoice._id, session);
      const wanted = new Map(items.map((i) => [String(i.product), i]));

      for (const old of existing) {
        if (!wanted.has(String(old.product)) && placed[old._id]) {
          throw fail('A line with stock already placed cannot be removed from the invoice.', 409);
        }
      }
      for (const old of existing) {
        if (wanted.has(String(old.product))) continue;
        await Batch.deleteMany({ invoiceItem: old._id }, { session });
        await InvoiceItem.deleteOne({ _id: old._id }, { session });
      }

      for (const item of items) {
        const old = existing.find((e) => String(e.product) === String(item.product));
        const quantityBought = Number(item.quantityBought);
        const unitMode = item.unitMode || old?.unitMode || 'piece';
        const piecesPerPack = Number(item.piecesPerPack || old?.piecesPerPack || 1);
        const total = itemPieces(unitMode, quantityBought, piecesPerPack);
        if (old) {
          const placedPieces = placed[old._id] || 0;
          if (placedPieces > 0 && (unitMode !== old.unitMode || piecesPerPack !== (old.piecesPerPack || 1))) {
            throw fail('The unit or pack size of a line with stock already placed cannot be changed.', 409);
          }
          if (total < placedPieces) {
            throw fail(`Quantity cannot be lower than the ${placedPieces} pieces already placed.`, 409);
          }
          old.buyPrice = Number(item.buyPrice);
          old.quantityBought = quantityBought;
          old.unitMode = unitMode;
          old.piecesPerPack = piecesPerPack;
          old.quantityRemaining = total - placedPieces;
          await old.save({ session });
        } else {
          const [created] = await InvoiceItem.create([{
            invoice: invoice._id, product: item.product, buyPrice: Number(item.buyPrice), quantityBought,
            unitMode, piecesPerPack, quantityRemaining: total, batchNumber: `${invoiceNumber}-${item.product}`,
          }], { session });
          await Batch.create([{
            invoiceItem: created._id, product: item.product, batchNumber: created.batchNumber,
            packSize: piecesPerPack, purchasePrice: Number(item.buyPrice),
          }], { session });
        }
      }

      const settings = await SystemSettings.getSettings();
      const all = await InvoiceItem.find({ invoice: invoice._id }).session(session);
      const subtotal = round2(all.reduce((sum, i) => sum + i.buyPrice * itemPieces(i.unitMode, i.quantityBought, i.piecesPerPack), 0));
      invoice.supplier = supplierDoc._id;
      invoice.supplierName = supplierDoc.name;
      invoice.invoiceNumber = invoiceNumber;
      invoice.invoiceDate = new Date(invoiceDate);
      invoice.subtotal = subtotal;
      invoice.vatAmount = round2(subtotal * settings.vatRate);
      invoice.total = round2(subtotal + invoice.vatAmount);
      await invoice.save({ session });
      return invoice;
    });
    res.status(200).json({ success: true, message: 'Invoice updated successfully', data: updated });
  } catch (error) {
    if (error.expose) return res.status(error.status).json({ success: false, message: error.message });
    console.error('Update error:', error);
    res.status(400).json({ success: false, message: error.message });
  }
};


/// Add this to your invoiceController.js
exports.getInvoice = async (req, res) => {
  try {
    // Step 1: Fetch the invoice document by ID
    const invoice = await Invoice.findById(req.params.id)
      .populate('supplierName', 'name')
      .lean(); // use lean to get plain JS object

    if (!invoice) {
      return res.status(404).json({ message: 'Invoice not found' });
    }

    // Step 2: Fetch the associated invoice items separately
    const items = await InvoiceItem.find({ invoice: invoice._id })
      .populate('product', 'name')
      .lean();

    // Step 3: Merge and return
    res.status(200).json({
      success: true,
      data: {
        ...invoice,
        items
      }
    });
  } catch (error) {
    console.error('Error fetching invoice:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch invoice'
    });
  }
};



exports.getInvoiceItemsByProduct = async (req, res) => {
  try {
    const { productId } = req.params;
    
    const invoiceItems = await InvoiceItem.find({ product: productId })
      .select('batchNumber buyPrice quantityBought quantityRemaining')
      .sort({ createdAt: -1 });

    if (!invoiceItems || invoiceItems.length === 0) {
      return res.status(404).json({ 
        success: false, 
        message: 'No invoice items found for this product' 
      });
    }

    res.status(200).json({
      success: true,
      data: invoiceItems
    });
  } catch (error) {
    res.status(500).json({ 
      success: false, 
      message: error.message 
    });
  }
};

// in controllers/invoiceController.js

/**
 * Get invoices with unpriced items (items without corresponding ProductPrice entries)
 */
// Get invoices with unpriced items
/**
 * Get invoices with unpriced items
 */
// In your invoiceController.js
exports.getInvoicesWithUnpricedItems = async (req, res) => {
  try {
    const invoices = await Invoice.aggregate([
      {
        $lookup: {
          from: "invoiceitems",
          localField: "_id",
          foreignField: "invoice",
          as: "items"
        }
      },
      {
        $lookup: {
          from: "productprices",
          localField: "items._id",
          foreignField: "batch",
          as: "prices"
        }
      },
      {
        $addFields: {
          unpricedItems: {
            $filter: {
              input: "$items",
              as: "item",
              cond: {
                $not: {
                  $in: ["$$item._id", "$prices.batch"]
                }
              }
            }
          }
        }
      },
      {
        $match: {
          "unpricedItems.0": { $exists: true } // Has at least one unpriced item
        }
      }
    ]);

    res.json({ success: true, data: invoices });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};
/**
 * Get unpriced items for a specific invoice
 */
/**
 * Get unpriced items for a specific invoice
 */
exports.getUnpricedItemsForInvoice = async (req, res) => {
  try {
    const { invoiceId } = req.params;

    // Modern way to create ObjectId
    const { Types: { ObjectId } } = mongoose;
    
    // Find items that don't have corresponding product prices
    const items = await InvoiceItem.aggregate([
      {
        $match: { 
          invoice: new ObjectId(invoiceId) // Use new keyword here
        }
      },
      {
        $lookup: {
          from: 'productprices',
          localField: '_id',
          foreignField: 'batch',
          as: 'price'
        }
      },
      {
        $match: {
          price: { $size: 0 } // Items with no price records
        }
      },
      {
        $lookup: {
          from: 'products',
          localField: 'product',
          foreignField: '_id',
          as: 'product'
        }
      },
      {
        $unwind: {
          path: '$product',
          preserveNullAndEmptyArrays: true
        }
      }
    ]);

    const invoice = await Invoice.findById(invoiceId)
      .select('invoiceNumber supplierName invoiceDate');
    
    res.json({
      success: true,
      data: {
        invoice,
        unpricedItems: items
      }
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      success: false,
      error: 'Server Error'
    });
  }
};

// Add this to your existing controller
exports.distributeToStores = async (req, res) => {
  try {
    const { invoiceId } = req.params;
    const { distributions } = req.body;

    // Validate input
    if (!distributions || !Array.isArray(distributions)) {
      return res.status(400).json({ message: 'Invalid distribution data' });
    }

    const invoice = await Invoice.findById(invoiceId);
    if (!invoice) {
      return res.status(404).json({ message: 'Invoice not found' });
    }

    // Update each item with store distributions
    await Promise.all(distributions.map(async (distribution) => {
      const { itemId, storeDistributions } = distribution;
      
      await InvoiceItem.findByIdAndUpdate(itemId, {
        $set: { storeDistributions }
      });
    }));

    res.status(200).json({
      success: true,
      message: 'Items distributed to stores successfully'
    });
  } catch (error) {
    console.error('Distribution error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to distribute items'
    });
  }
};