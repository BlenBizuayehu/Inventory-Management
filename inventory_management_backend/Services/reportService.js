// services/reportService.js
//
// Every report returns the same shape, which the screen, the PDF and the Excel file all render,
// so the three always show the same figures:
//   { title, generatedAt, period: { startDate, endDate } | null, currency, filters,
//     summary: [{ label, value, type }],
//     tables: [{ key, title, columns: [{ key, label, type }], rows: [...] }],
//     notes: [string] }
// Column/summary types: text | number | money | date.
//
// Access: users without full access only ever see their own shops (sales, shop stock, shop
// movements, transfers into their shops). Warehouse (store) data is for owners and admins.
const mongoose = require('mongoose');
const InventoryStore = require('../models/InventoryStore');
const InventoryShop = require('../models/InventoryShop');
const InvoiceItem = require('../models/InvoiceItem');
const Sale = require('../models/Sale');
const Transfer = require('../models/Transfer');
const TransferCorrection = require('../models/TransferCorrection');
const InventoryActivity = require('../models/InventoryActivity');
const Product = require('../models/Product');
const Store = require('../models/Store');
const Shop = require('../models/Shop');
const SystemSettings = require('../models/SystemSettings');
const { isFullAccess, accessibleShopIds, canAccessShop } = require('../utils/access');
const { round2 } = require('../utils/money');

const DEFAULT_LOW_STOCK = 10;

class ReportError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Dates are calendar days (YYYY-MM-DD, UTC); the end date is inclusive.
const parsePeriod = ({ startDate, endDate }, required = true) => {
  if (!startDate && !endDate && !required) return null;
  if (!startDate || !endDate) throw new ReportError('Start date and end date are required');
  if (!DATE_RE.test(startDate) || !DATE_RE.test(endDate)) throw new ReportError('Dates must be in YYYY-MM-DD format');
  const start = new Date(`${startDate}T00:00:00.000Z`);
  const end = new Date(`${endDate}T23:59:59.999Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new ReportError('Invalid date');
  if (start > end) throw new ReportError('Start date must be on or before end date');
  return { startDate, endDate, start, end };
};

// Shop ids this report may include, honouring an optional ?shop= filter.
const shopIdsFor = (user, shop) => {
  if (shop) {
    if (!mongoose.Types.ObjectId.isValid(shop)) throw new ReportError('Invalid shop');
    if (!canAccessShop(user, shop)) throw new ReportError('Not authorized to access this shop', 403);
    return [String(shop)];
  }
  return accessibleShopIds(user); // null = all shops
};
const shopFilter = (ids, field = 'shop') => (ids === null ? {} : { [field]: { $in: ids } });

const piecesOf = (b) => (b.packs || 0) * (b.packSize || 1) + (b.pieces || 0);
const dayOf = (date) => new Date(date).toISOString().slice(0, 10);

const base = async (title, period, filters = {}) => {
  const settings = await SystemSettings.getSettings();
  return {
    title,
    generatedAt: new Date().toISOString(),
    period: period ? { startDate: period.startDate, endDate: period.endDate } : null,
    currency: settings.currency,
    filters,
    summary: [],
    tables: [],
    notes: [],
  };
};

// Cost per piece for each product+batch: the invoice buy price, else the product's
// reference purchase price, else unknown.
const costLookup = async (entries) => {
  const productIds = [...new Set(entries.map((e) => String(e.product?._id || e.product)))];
  const items = await InvoiceItem.find({ product: { $in: productIds } }).select('product batchNumber buyPrice').lean();
  const byBatch = new Map(items.map((i) => [`${i.product}:${i.batchNumber}`, i.buyPrice]));
  return (product, batchNumber) => {
    const id = String(product?._id || product);
    if (byBatch.has(`${id}:${batchNumber}`)) return byBatch.get(`${id}:${batchNumber}`);
    if (typeof product?.referencePurchasePrice === 'number') return product.referencePurchasePrice;
    return undefined;
  };
};

const stockRows = (docs, locationField, costOf) => {
  let value = 0;
  let unknown = 0;
  const rows = docs.map((doc) => {
    let rowValue = 0;
    let known = true;
    const quantity = (doc.batchBreakdown || []).reduce((sum, b) => {
      const pieces = piecesOf(b);
      const cost = costOf(doc.product, b.batchNumber);
      if (cost === undefined) known = known && pieces === 0;
      else rowValue += pieces * cost;
      return sum + pieces;
    }, 0);
    if (known) value += rowValue; else unknown += 1;
    const reorderLevel = doc.product?.reorderLevel ?? DEFAULT_LOW_STOCK;
    return {
      product: doc.product?.name || 'Unknown product',
      location: doc[locationField]?.name || 'Unknown location',
      quantity,
      batches: (doc.batchBreakdown || []).filter((b) => piecesOf(b) > 0).length,
      reorderLevel,
      value: known ? round2(rowValue) : null,
      status: quantity === 0 ? 'Out of stock' : quantity < reorderLevel ? 'Low stock' : 'OK',
    };
  }).sort((a, b) => a.location.localeCompare(b.location) || a.product.localeCompare(b.product));
  return { rows, value: round2(value), unknown };
};

const STOCK_COLUMNS = [
  { key: 'product', label: 'Product', type: 'text' },
  { key: 'location', label: 'Location', type: 'text' },
  { key: 'quantity', label: 'Pieces', type: 'number' },
  { key: 'batches', label: 'Batches', type: 'number' },
  { key: 'reorderLevel', label: 'Reorder level', type: 'number' },
  { key: 'value', label: 'Value at cost', type: 'money' },
  { key: 'status', label: 'Status', type: 'text' },
];

class ReportService {
  // Current stock and its value at cost. The period is optional and only recorded.
  static async getInventoryReportData(query, user) {
    const period = parsePeriod(query, false);
    const ids = shopIdsFor(user, query.shop);
    const full = isFullAccess(user) && !query.shop;
    const report = await base('Inventory Report', period, { shop: query.shop || null });

    const shopDocs = await InventoryShop.find(shopFilter(ids)).populate('product', 'name reorderLevel referencePurchasePrice').populate('shop', 'name').lean();
    const storeDocs = full ? await InventoryStore.find().populate('product', 'name reorderLevel referencePurchasePrice').populate('store', 'name').lean() : [];
    const costOf = await costLookup([...shopDocs, ...storeDocs]);
    const shops = stockRows(shopDocs, 'shop', costOf);
    const stores = stockRows(storeDocs, 'store', costOf);
    const alerts = shops.rows.filter((r) => r.status !== 'OK');

    report.summary = [
      { label: 'Products in catalogue', value: await Product.countDocuments(), type: 'number' },
      { label: 'Shop stock lines', value: shops.rows.length, type: 'number' },
      { label: 'Low stock lines', value: alerts.filter((r) => r.status === 'Low stock').length, type: 'number' },
      { label: 'Out of stock lines', value: alerts.filter((r) => r.status === 'Out of stock').length, type: 'number' },
      { label: 'Shop stock value at cost', value: shops.value, type: 'money' },
    ];
    if (full) {
      report.summary.push({ label: 'Store (warehouse) stock value at cost', value: stores.value, type: 'money' });
      report.summary.push({ label: 'Total stock value at cost', value: round2(shops.value + stores.value), type: 'money' });
    }
    report.tables.push({ key: 'lowStock', title: 'Low and out of stock (shops)', columns: STOCK_COLUMNS, rows: alerts });
    report.tables.push({ key: 'shopStock', title: 'Shop stock', columns: STOCK_COLUMNS, rows: shops.rows });
    if (full) report.tables.push({ key: 'storeStock', title: 'Store (warehouse) stock', columns: STOCK_COLUMNS, rows: stores.rows });
    if (shops.unknown + stores.unknown > 0) {
      report.notes.push(`${shops.unknown + stores.unknown} stock line(s) have a batch without a known cost; they are left out of the values.`);
    }
    report.notes.push('Value at cost uses the invoice buy price of each batch, or the product reference purchase price.');
    return report;
  }

  static async getSalesReportData(query, user) {
    const period = parsePeriod(query);
    const ids = shopIdsFor(user, query.shop);
    const report = await base('Sales Report', period, { shop: query.shop || null });
    const sales = await Sale.find({ createdAt: { $gte: period.start, $lte: period.end }, ...shopFilter(ids) })
      .populate('shop', 'name').populate('items.product', 'name').sort({ createdAt: 1 }).lean();

    const byCurrency = {};
    const daily = {};
    const byShop = {};
    const byMethod = {};
    const products = {};
    const bump = (map, key, init) => map[key] || (map[key] = init);
    for (const s of sales) {
      const cur = s.currency || report.currency;
      const total = s.total || 0;
      const t = bump(byCurrency, cur, { currency: cur, transactions: 0, subtotal: 0, vat: 0, discount: 0, total: 0 });
      t.transactions += 1;
      t.subtotal += s.subtotal || 0;
      t.vat += s.totalVAT ?? s.tax ?? 0;
      t.discount += s.discount || 0;
      t.total += total;
      const day = dayOf(s.createdAt);
      const d = bump(daily, `${day}|${cur}`, { date: day, currency: cur, transactions: 0, total: 0 });
      d.transactions += 1; d.total += total;
      const shopName = s.shop?.name || 'Unknown shop';
      const sh = bump(byShop, `${shopName}|${cur}`, { shop: shopName, currency: cur, transactions: 0, total: 0 });
      sh.transactions += 1; sh.total += total;
      const m = bump(byMethod, `${s.paymentMethod}|${cur}`, { paymentMethod: s.paymentMethod, currency: cur, transactions: 0, total: 0 });
      m.transactions += 1; m.total += total;
      for (const item of s.items || []) {
        const name = item.product?.name || 'Unknown product';
        const p = bump(products, `${name}|${cur}`, { product: name, currency: cur, quantity: 0, revenue: 0 });
        p.quantity += item.quantity || 0;
        p.revenue += item.totalPrice || 0;
      }
    }
    const money = (rows, keys) => rows.map((r) => { for (const k of keys) r[k] = round2(r[k]); return r; });
    const totals = money(Object.values(byCurrency), ['subtotal', 'vat', 'discount', 'total']);
    const main = totals.find((t) => t.currency === report.currency) || { transactions: 0, total: 0 };

    report.summary = [
      { label: 'Transactions', value: sales.length, type: 'number' },
      { label: `Total sales (${report.currency})`, value: round2(main.total), type: 'money' },
      { label: `Average sale (${report.currency})`, value: main.transactions ? round2(main.total / main.transactions) : 0, type: 'money' },
    ];
    const cur = { key: 'currency', label: 'Currency', type: 'text' };
    const tx = { key: 'transactions', label: 'Transactions', type: 'number' };
    const tot = { key: 'total', label: 'Total', type: 'money' };
    report.tables.push({ key: 'totals', title: 'Totals by currency', columns: [cur, tx, { key: 'subtotal', label: 'Subtotal', type: 'money' }, { key: 'vat', label: 'VAT', type: 'money' }, { key: 'discount', label: 'Discount', type: 'money' }, tot], rows: totals });
    report.tables.push({ key: 'daily', title: 'Daily sales', columns: [{ key: 'date', label: 'Date', type: 'date' }, cur, tx, tot], rows: money(Object.values(daily), ['total']) });
    report.tables.push({ key: 'byShop', title: 'Sales by shop', columns: [{ key: 'shop', label: 'Shop', type: 'text' }, cur, tx, tot], rows: money(Object.values(byShop), ['total']).sort((a, b) => b.total - a.total) });
    report.tables.push({ key: 'byPaymentMethod', title: 'Sales by payment method', columns: [{ key: 'paymentMethod', label: 'Payment method', type: 'text' }, cur, tx, tot], rows: money(Object.values(byMethod), ['total']) });
    report.tables.push({ key: 'topProducts', title: 'Top products by revenue (incl. VAT, before sale discounts)', columns: [{ key: 'product', label: 'Product', type: 'text' }, cur, { key: 'quantity', label: 'Pieces', type: 'number' }, { key: 'revenue', label: 'Revenue', type: 'money' }], rows: money(Object.values(products), ['revenue']).sort((a, b) => b.revenue - a.revenue).slice(0, 20) });
    if (totals.length > 1) report.notes.push('Sales were recorded in more than one currency. Amounts are shown in their own currency and are not converted.');
    report.notes.push('Days are calendar days in UTC.');
    return report;
  }

  static async getProfitReportData(query, user) {
    const period = parsePeriod(query);
    const ids = shopIdsFor(user, query.shop);
    const report = await base('Profit Report', period, { shop: query.shop || null });
    const sales = await Sale.find({ createdAt: { $gte: period.start, $lte: period.end }, ...shopFilter(ids) })
      .populate('items.product', 'name').lean();

    const products = {};
    let revenue = 0; let cost = 0; let discount = 0; let unknownLines = 0; let otherCurrency = 0;
    for (const s of sales) {
      if ((s.currency || report.currency) !== report.currency) { otherCurrency += 1; continue; }
      discount += s.discount || 0;
      for (const item of s.items || []) {
        const name = item.product?.name || 'Unknown product';
        const p = products[name] || (products[name] = { product: name, quantity: 0, revenue: 0, cost: 0, unknownCostPieces: 0 });
        const lineRevenue = (item.unitPriceBeforeVAT ?? 0) * (item.quantity || 0);
        p.quantity += item.quantity || 0;
        if (typeof item.costPrice === 'number') {
          const lineCost = item.costPrice * item.quantity;
          p.revenue += lineRevenue; p.cost += lineCost;
          revenue += lineRevenue; cost += lineCost;
        } else {
          p.unknownCostPieces += item.quantity || 0;
          unknownLines += 1;
        }
      }
    }
    const rows = Object.values(products).map((p) => ({
      ...p, revenue: round2(p.revenue), cost: round2(p.cost), profit: round2(p.revenue - p.cost),
      margin: p.revenue > 0 ? round2(((p.revenue - p.cost) / p.revenue) * 100) : null,
    })).sort((a, b) => b.profit - a.profit);
    report.summary = [
      { label: 'Revenue before VAT (lines with known cost)', value: round2(revenue), type: 'money' },
      { label: 'Cost of goods sold', value: round2(cost), type: 'money' },
      { label: 'Gross profit before discounts', value: round2(revenue - cost), type: 'money' },
      { label: 'Discounts given', value: round2(discount), type: 'money' },
      { label: 'Gross profit after discounts', value: round2(revenue - cost - discount), type: 'money' },
    ];
    report.tables.push({ key: 'byProduct', title: 'Profit by product', columns: [
      { key: 'product', label: 'Product', type: 'text' }, { key: 'quantity', label: 'Pieces sold', type: 'number' },
      { key: 'revenue', label: 'Revenue (ex VAT)', type: 'money' }, { key: 'cost', label: 'Cost', type: 'money' },
      { key: 'profit', label: 'Profit', type: 'money' }, { key: 'margin', label: 'Margin %', type: 'number' },
      { key: 'unknownCostPieces', label: 'Pieces without cost', type: 'number' },
    ], rows });
    if (unknownLines) report.notes.push(`${unknownLines} sale line(s) have no recorded cost (sales made before costs were recorded, or stock without a known batch) and are left out of revenue and profit.`);
    if (otherCurrency) report.notes.push(`${otherCurrency} sale(s) in another currency are not included.`);
    return report;
  }

  static async getTransferReportData(query, user) {
    const period = parsePeriod(query);
    const ids = shopIdsFor(user, query.shop);
    const report = await base('Transfer Report', period, { shop: query.shop || null });
    const transfers = await Transfer.find({ transferDate: { $gte: period.start, $lte: period.end }, ...shopFilter(ids, 'toLocation') })
      .populate('transferredBy', 'username').populate('products.product', 'name').sort({ transferDate: 1 }).lean();

    const idList = (field) => transfers.map((t) => t[field]).filter((v) => mongoose.Types.ObjectId.isValid(v));
    const [stores, shops] = await Promise.all([
      Store.find({ _id: { $in: idList('fromLocation') } }).select('name').lean(),
      Shop.find({ _id: { $in: idList('toLocation') } }).select('name').lean(),
    ]);
    const nameOf = new Map([...stores, ...shops].map((l) => [String(l._id), l.name]));
    const linePieces = (p) => (p.packs || 0) * (p.piecesPerPack || 1) + (p.pieces || 0);
    const frequent = {};
    const rows = transfers.map((t) => {
      for (const p of t.products || []) {
        const name = p.product?.name || p.productName || 'Unknown product';
        const f = frequent[name] || (frequent[name] = { product: name, transfers: 0, pieces: 0 });
        f.transfers += 1; f.pieces += linePieces(p);
      }
      return {
        date: dayOf(t.transferDate),
        from: nameOf.get(String(t.fromLocation)) || 'Unknown store',
        to: nameOf.get(String(t.toLocation)) || 'Unknown shop',
        products: (t.products || []).length,
        pieces: (t.products || []).reduce((s, p) => s + linePieces(p), 0),
        by: t.transferredBy?.username || 'Unknown',
        edited: (t.editHistory || []).length > 0 ? 'Yes' : 'No',
      };
    });
    report.summary = [
      { label: 'Transfers', value: rows.length, type: 'number' },
      { label: 'Pieces transferred', value: rows.reduce((s, r) => s + r.pieces, 0), type: 'number' },
      { label: 'Edited transfers', value: rows.filter((r) => r.edited === 'Yes').length, type: 'number' },
    ];
    // Corrections of historical transfers in the period (stock returned from shops to stores).
    const corrections = await TransferCorrection.find({ createdAt: { $gte: period.start, $lte: period.end }, ...shopFilter(ids, 'shop') })
      .populate('createdBy', 'username').populate('shop', 'name').populate('store', 'name').sort({ createdAt: 1 }).lean();
    const correctionRows = corrections.map((c) => ({
      date: dayOf(c.createdAt), from: c.shop?.name || 'Unknown shop', to: c.store?.name || 'Unknown store',
      pieces: c.products.reduce((s, p) => s + p.pieces, 0), reason: c.reason, by: c.createdBy?.username || 'Unknown',
    }));
    report.summary.push({ label: 'Pieces returned by corrections', value: correctionRows.reduce((s, r) => s + r.pieces, 0), type: 'number' });
    report.tables.push({ key: 'transfers', title: 'Transfers', columns: [
      { key: 'date', label: 'Date', type: 'date' }, { key: 'from', label: 'From store', type: 'text' }, { key: 'to', label: 'To shop', type: 'text' },
      { key: 'products', label: 'Products', type: 'number' }, { key: 'pieces', label: 'Pieces', type: 'number' },
      { key: 'by', label: 'By', type: 'text' }, { key: 'edited', label: 'Edited', type: 'text' },
    ], rows });
    report.tables.push({ key: 'frequent', title: 'Most transferred products', columns: [
      { key: 'product', label: 'Product', type: 'text' }, { key: 'transfers', label: 'Transfers', type: 'number' }, { key: 'pieces', label: 'Pieces', type: 'number' },
    ], rows: Object.values(frequent).sort((a, b) => b.pieces - a.pieces).slice(0, 20) });
    report.tables.push({ key: 'corrections', title: 'Corrections of historical transfers (returned to store)', columns: [
      { key: 'date', label: 'Date', type: 'date' }, { key: 'from', label: 'From shop', type: 'text' }, { key: 'to', label: 'To store', type: 'text' },
      { key: 'pieces', label: 'Pieces', type: 'number' }, { key: 'reason', label: 'Reason', type: 'text' }, { key: 'by', label: 'By', type: 'text' },
    ], rows: correctionRows });
    return report;
  }

  static async getProductMovementData(query, user) {
    const period = parsePeriod(query);
    const filter = { createdAt: { $gte: period.start, $lte: period.end } };
    if (query.shop) {
      filter.shop = shopIdsFor(user, query.shop)[0];
    } else if (!isFullAccess(user)) {
      // Own shops only: no warehouse activity for users without full access.
      filter.shop = { $in: accessibleShopIds(user) };
    }
    if (query.product) {
      if (!mongoose.Types.ObjectId.isValid(query.product)) throw new ReportError('Invalid product');
      filter.product = query.product;
    }
    const report = await base('Product Movement Report', period, { shop: query.shop || null, product: query.product || null });
    const activities = await InventoryActivity.find(filter)
      .populate('product', 'name').populate('shop', 'name').populate('store', 'name').populate('user', 'username')
      .sort({ createdAt: 1 }).lean();

    const DEFAULT_DIRECTION = { placement: 'in', receipt: 'in', transfer: 'out', sale: 'out' };
    const perProduct = {};
    const counts = { placement: 0, receipt: 0, transfer: 0, sale: 0 };
    const rows = activities.map((a) => {
      const quantity = a.quantity ?? piecesOf(a);
      const direction = a.direction || DEFAULT_DIRECTION[a.type] || '';
      counts[a.type] = (counts[a.type] || 0) + 1;
      const name = a.product?.name || 'Unknown product';
      const location = a.shop?.name || a.store?.name || 'Unknown location';
      const key = `${name}|${location}`;
      const p = perProduct[key] || (perProduct[key] = { product: name, location, in: 0, out: 0 });
      if (direction === 'in') p.in += quantity; else if (direction === 'out') p.out += quantity;
      return { date: new Date(a.createdAt).toISOString(), product: name, type: a.type, direction, quantity, location, user: a.user?.username || 'Unknown' };
    });
    report.summary = [
      { label: 'Movements', value: rows.length, type: 'number' },
      { label: 'Placements into stores', value: counts.placement, type: 'number' },
      { label: 'Transfers out of stores', value: counts.transfer, type: 'number' },
      { label: 'Receipts into shops', value: counts.receipt, type: 'number' },
      { label: 'Sales', value: counts.sale, type: 'number' },
    ];
    report.tables.push({ key: 'byProduct', title: 'Movement by product and location', columns: [
      { key: 'product', label: 'Product', type: 'text' }, { key: 'location', label: 'Location', type: 'text' },
      { key: 'in', label: 'Pieces in', type: 'number' }, { key: 'out', label: 'Pieces out', type: 'number' },
    ], rows: Object.values(perProduct).sort((a, b) => a.product.localeCompare(b.product) || a.location.localeCompare(b.location)) });
    report.tables.push({ key: 'activities', title: 'Movements', columns: [
      { key: 'date', label: 'Date', type: 'date' }, { key: 'product', label: 'Product', type: 'text' }, { key: 'type', label: 'Type', type: 'text' },
      { key: 'direction', label: 'In/Out', type: 'text' }, { key: 'quantity', label: 'Pieces', type: 'number' },
      { key: 'location', label: 'Location', type: 'text' }, { key: 'user', label: 'User', type: 'text' },
    ], rows });
    return report;
  }
}

ReportService.ReportError = ReportError;
module.exports = ReportService;
