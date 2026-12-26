// Purchases: supplier invoices and placing their stock into stores. The HTTP controllers and
// the demo seeder both use these, so seeded purchases follow the same rules as real ones.
//
// Every function runs inside a transaction session supplied by the caller and throws a
// StockError (with an HTTP status) for anything the user can fix.
const mongoose = require('mongoose');
const Invoice = require('../models/Invoice');
const InvoiceItem = require('../models/InvoiceItem');
const Supplier = require('../models/Supplier');
const Batch = require('../models/Batch');
const Placement = require('../models/Placement');
const Store = require('../models/Store');
const InventoryActivity = require('../models/InventoryActivity');
const SystemSettings = require('../models/SystemSettings');
const { round2 } = require('../utils/money');
const stock = require('./stockService');

// Pieces bought on an invoice line (quantity is in packs or pieces per unitMode).
const itemPieces = (unitMode, quantity, piecesPerPack) => (unitMode === 'pack' ? quantity * (piecesPerPack || 1) : quantity);
const itemTotalPieces = (item) => itemPieces(item.unitMode, item.quantityBought, item.piecesPerPack);

// Records a supplier invoice with its items (and their legacy Batch records). Totals use the
// VAT rate and currency from settings; buyPrice is per piece. `id` is optional.
const recordInvoice = async (session, { body = {}, id }) => {
  const missingFields = ['supplier', 'invoiceNumber', 'items'].filter((field) => !body[field]);
  if (missingFields.length > 0) throw new stock.StockError(`Missing required fields: ${missingFields.join(', ')}`);
  if (!Array.isArray(body.items) || body.items.length === 0) throw new stock.StockError('At least one invoice item is required');

  const supplier = mongoose.Types.ObjectId.isValid(body.supplier) ? await Supplier.findById(body.supplier).session(session) : null;
  if (!supplier) throw new stock.StockError('Supplier not found');
  if (await Invoice.findOne({ invoiceNumber: body.invoiceNumber }).session(session)) {
    throw new stock.StockError('Invoice number already exists');
  }

  const settings = await SystemSettings.getSettings();
  const invoice = new Invoice({
    ...(id ? { _id: id } : {}),
    supplier: supplier._id,
    supplierName: supplier.name,
    invoiceNumber: body.invoiceNumber,
    invoiceDate: new Date(body.invoiceDate),
    currency: settings.currency,
  });
  await invoice.save({ session });

  const items = [];
  for (const item of body.items) {
    if (!item.product || !item.buyPrice || !item.quantityBought) throw new stock.StockError('Invalid item data');
    const unitMode = item.unitMode || 'piece';
    const piecesPerPack = item.piecesPerPack || 1;
    const quantityBought = parseInt(item.quantityBought, 10);
    const saved = await new InvoiceItem({
      invoice: invoice._id,
      product: item.product,
      buyPrice: parseFloat(item.buyPrice),
      quantityBought,
      unitMode,
      piecesPerPack,
      // Unplaced pieces (placements are counted in pieces).
      quantityRemaining: itemPieces(unitMode, quantityBought, piecesPerPack),
      batchNumber: `${invoice.invoiceNumber}-${item.product}`,
    }).save({ session });

    await Batch.create([{
      invoiceItem: saved._id,
      product: item.product,
      batchNumber: saved.batchNumber,
      originalQuantity: item.quantityBought,
      remainingQuantity: item.quantityBought,
      packSize: piecesPerPack,
      purchasePrice: item.buyPrice,
      currentPrice: item.buyPrice * 1.2,
      location: body.location || 'main-store',
      availablePacks: Math.floor(item.quantityBought / piecesPerPack),
      availablePieces: item.quantityBought % piecesPerPack,
    }], { session });
    items.push(saved);
  }

  const subtotal = round2(items.reduce((sum, item) => sum + item.buyPrice * itemTotalPieces(item), 0));
  invoice.subtotal = subtotal;
  invoice.vatAmount = round2(subtotal * settings.vatRate);
  invoice.total = round2(subtotal + invoice.vatAmount);
  await invoice.save({ session });
  return { invoice, items };
};

// Places received invoice stock into stores. Each line is checked against what is still
// unplaced on its invoice item; all lines succeed or none do. `date` is optional.
const placeInvoiceStock = async (session, { user, invoiceId, placements, date }) => {
  if (!invoiceId || !mongoose.Types.ObjectId.isValid(invoiceId)) throw new stock.StockError('A valid invoice ID is required.');
  if (!Array.isArray(placements) || placements.length === 0) throw new stock.StockError('Placements array is required.');

  const invoice = await Invoice.findById(invoiceId).session(session);
  if (!invoice) throw new stock.StockError('Invoice not found.', 404);

  const created = [];
  const placedNow = {}; // invoiceItem id -> pieces placed in this request
  for (const p of placements) {
    if (!mongoose.Types.ObjectId.isValid(p.invoiceItem) || !mongoose.Types.ObjectId.isValid(p.store)) {
      throw new stock.StockError('Each placement needs a valid invoice item and store.');
    }
    const item = await InvoiceItem.findOne({ _id: p.invoiceItem, invoice: invoice._id }).session(session);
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
      batchNumber, packs, pieces: loose, packSize, ...(date ? { placedAt: date } : {}),
    }], { session });
    created.push(placement);

    await stock.addToStore(session, {
      product: item.product, store: store._id,
      allocations: [{ batchNumber, packSize, pieces }],
    });
    await InventoryActivity.create([{
      store: store._id, type: 'placement', quantity: pieces, packs, pieces: loose, packSize,
      product: item.product, user: user._id, batch: batchNumber, direction: 'in',
      description: `Stock placed from invoice #${invoice.invoiceNumber}`,
      ...(date ? { createdAt: date } : {}),
    }], { session });
  }
  if (created.length === 0) throw new stock.StockError('No valid quantities were submitted for placement.');
  return created;
};

module.exports = { recordInvoice, placeInvoiceStock, itemPieces, itemTotalPieces };
