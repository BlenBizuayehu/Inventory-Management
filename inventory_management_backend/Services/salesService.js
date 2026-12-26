// Sales and credit payments. The HTTP controllers and the demo seeder both use these, so a
// seeded sale goes through exactly the same pricing, stock and credit rules as a real one.
//
// Every function runs inside a transaction session supplied by the caller and throws a
// StockError (with an HTTP status) for anything the user can fix.
const mongoose = require('mongoose');
const Sale = require('../models/Sale');
const Product = require('../models/Product');
const InvoiceItem = require('../models/InvoiceItem');
const Credit = require('../models/Credit');
const Customer = require('../models/Customer');
const InventoryActivity = require('../models/InventoryActivity');
const SystemSettings = require('../models/SystemSettings');
const { canAccessShop } = require('../utils/access');
const { round2, isMoney } = require('../utils/money');
const stock = require('./stockService');
const { nextSaleNumber } = require('./saleNumber');

const SALE_PAYMENT_METHODS = ['Cash', 'Bank Transfer', 'Check', 'Credit', 'Other'];
const CREDIT_PAYMENT_METHODS = ['Cash', 'Bank Transfer', 'Check', 'Other'];

// Cost per piece of each batch number, from the invoice line that created it.
const batchCosts = async (session, productId, batchNumbers) => {
  const items = await InvoiceItem.find({ product: productId, batchNumber: { $in: batchNumbers } })
    .select('batchNumber buyPrice').session(session).lean();
  return Object.fromEntries(items.map((i) => [i.batchNumber, i.buyPrice]));
};

// Records a sale. Prices, VAT and currency come from the server (product price and system
// settings); the body only says what and how much. `id` and `date` are optional (the seeder
// uses them for stable ids and past dates). Call saleNumber.ensureSaleCounter() before the
// transaction.
const recordSale = async (session, { user, body = {}, id, date }) => {
  if (!body.shop || !mongoose.Types.ObjectId.isValid(body.shop)) throw new stock.StockError('Shop ID is required');
  if (!canAccessShop(user, body.shop)) throw new stock.StockError('Not authorized to sell in this shop', 403);
  const { items, paymentMethod, shop, paymentDetails = '', notes = '', batchTrackingEnabled = false } = body;
  if (!Array.isArray(items) || items.length === 0) throw new stock.StockError('At least one sale item is required.');
  if (!SALE_PAYMENT_METHODS.includes(paymentMethod)) {
    throw new stock.StockError(`Payment method must be one of: ${SALE_PAYMENT_METHODS.join(', ')}.`);
  }
  const discount = Number(body.discount || 0);
  if (!isMoney(discount)) throw new stock.StockError('Discount must be an amount of zero or more.');

  const userId = user._id;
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
      ...(date ? { createdAt: date } : {}),
    }], { session });
  }

  subtotal = round2(subtotal);
  totalVAT = round2(totalVAT);
  const isOwner = user.role === 'owner';
  const maxDiscount = isOwner ? round2(subtotal + totalVAT) : round2(subtotal * (settings.maxDiscountPercent ?? 10) / 100);
  if (discount > maxDiscount) {
    throw new stock.StockError(`Discount cannot exceed ${maxDiscount.toFixed(2)} ${settings.currency}${isOwner ? '' : ` (${settings.maxDiscountPercent ?? 10}% of the subtotal)`}.`);
  }
  const total = round2(subtotal + totalVAT - discount);

  const sale = new Sale({
    saleNumber: await nextSaleNumber(session),
    ...(id ? { _id: id } : {}),
    ...(date ? { createdAt: date } : {}),
    shop, customer: customer?._id, customerName, items: processedItems, subtotal, totalVAT, tax: totalVAT, discount, total,
    totalCost: costKnown ? round2(totalCost) : undefined,
    grossProfit: costKnown ? round2(subtotal - discount - totalCost) : undefined,
    paymentMethod, paymentDetails, notes, batchTrackingEnabled: Boolean(batchTrackingEnabled), createdBy: userId, currency: settings.currency,
  });
  const saved = await sale.save({ session });

  if (paymentMethod === 'Credit') {
    const [credit] = await Credit.create([{
      ...(date ? { createdAt: date } : {}),
      sale: saved._id, shop, customer: customer?._id, customerName, customerContact,
      totalAmount: total, outstandingBalance: total, status: total > 0 ? 'Outstanding' : 'Paid', createdBy: userId,
    }], { session });
    saved.credit = credit._id;
    await saved.save({ session });
  }
  return saved;
};

// Records a payment against a credit (receivable). Credits in shops the user cannot access are
// reported as not found. `id` (for the payment) and `date` are optional.
const recordPayment = async (session, { user, creditId, amount, method, notes, date, id }) => {
  if (!mongoose.Types.ObjectId.isValid(creditId)) throw new stock.StockError('Credit record not found.', 404);
  const paymentAmount = Number(amount);
  if (!isMoney(paymentAmount) || paymentAmount <= 0) {
    throw new stock.StockError('Payment amount must be more than zero, with at most 2 decimals.');
  }
  if (!CREDIT_PAYMENT_METHODS.includes(method)) {
    throw new stock.StockError(`Payment method must be one of: ${CREDIT_PAYMENT_METHODS.join(', ')}.`);
  }
  const credit = await Credit.findById(creditId).session(session);
  if (!credit || !canAccessShop(user, credit.shop)) throw new stock.StockError('Credit record not found.', 404);
  if (credit.status === 'Paid' || credit.outstandingBalance <= 0) {
    throw new stock.StockError('This credit has already been fully paid.', 409);
  }
  if (paymentAmount > round2(credit.outstandingBalance)) {
    throw new stock.StockError(`Payment cannot be more than the outstanding balance (${round2(credit.outstandingBalance).toFixed(2)}).`);
  }
  credit.payments.push({
    amount: paymentAmount, method, notes: notes ? String(notes).slice(0, 500) : undefined, receivedBy: user._id,
    ...(date ? { date } : {}),
    ...(id ? { _id: id } : {}),
  });
  credit.amountPaid = round2(credit.amountPaid + paymentAmount);
  credit.outstandingBalance = round2(credit.outstandingBalance - paymentAmount);
  if (credit.outstandingBalance <= 0) {
    credit.outstandingBalance = 0;
    credit.status = 'Paid';
  }
  // Concurrent payments on the same credit conflict; the retry re-reads the balance.
  return credit.save({ session });
};

module.exports = { recordSale, recordPayment, SALE_PAYMENT_METHODS, CREDIT_PAYMENT_METHODS };
