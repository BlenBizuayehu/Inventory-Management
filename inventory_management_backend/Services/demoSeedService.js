// Removable demo transactions for demonstrations.
//
// What the demo adds (all with stable ids, so it can be re-run and removed):
//   - its own locations: 1 store and 2 shops, named "(demo data)". Demo stock only ever lives
//     in these, so it never mixes with real stock;
//   - 3 suppliers, 8 customers, 2 purchase invoices (placed into the demo store),
//     4 transfers, 25 sales over the last four weeks (8 on credit) and 5 credit payments;
//   - optional demo users, only when DEMO_ADMIN_PASSWORD / DEMO_STAFF_PASSWORD are set;
//   - illustrative selling prices (data/illustrative-prices-etb.json) on demo catalogue
//     products that have no price yet. Each price it sets is recorded, and removal resets it
//     only while it is still the demo value.
//
// Rules:
//   - planDemo only reads.
//   - applyDemo writes each record in its own transaction together with its stock movement,
//     through the same services the API uses (purchaseService, transferService, salesService).
//     A record that already exists is skipped, so re-running never repeats a stock movement.
//     A record that collides with a real one (same supplier name, invoice number, username...)
//     is skipped and reported; real records are never overwritten.
//   - removeDemo deletes demo records only, in one transaction, and refuses (writing nothing)
//     if real records use the demo locations. Catalogue products are never deleted.
//   - Dates are relative to the day the demo is applied.
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const Product = require('../models/Product');
const ProductPrice = require('../models/ProductPrice');
const Store = require('../models/Store');
const Shop = require('../models/Shop');
const Supplier = require('../models/Supplier');
const Customer = require('../models/Customer');
const Invoice = require('../models/Invoice');
const InvoiceItem = require('../models/InvoiceItem');
const Batch = require('../models/Batch');
const Placement = require('../models/Placement');
const Transfer = require('../models/Transfer');
const Sale = require('../models/Sale');
const Credit = require('../models/Credit');
const InventoryActivity = require('../models/InventoryActivity');
const InventoryStore = require('../models/InventoryStore');
const InventoryShop = require('../models/InventoryShop');
const User = require('../models/User');
const UserShop = require('../models/UserShop');
const stock = require('./stockService');
const { recordInvoice, placeInvoiceStock } = require('./purchaseService');
const { recordTransfer } = require('./transferService');
const { recordSale, recordPayment } = require('./salesService');
const { ensureSaleCounter, currentSaleCounter, Counter } = require('./saleNumber');

const PRICES_FILE = path.join(__dirname, '..', 'data', 'illustrative-prices-etb.json');
const STATE_COLLECTION = 'demo_seed_state';
const STATE_ID = 'inventory-demo';
const PRODUCT_COUNT = 10;
const MIN_PASSWORD_LENGTH = 12;

// Stable ObjectId for a demo record key.
const demoId = (key) => new mongoose.Types.ObjectId(crypto.createHash('sha1').update(`inventory-demo:v1:${key}`).digest('hex').slice(0, 24));

const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (now, days, hour = 10) => {
  const d = new Date(now.getTime() - days * DAY);
  d.setHours(hour, 0, 0, 0);
  return d;
};

// ---------------------------------------------------------------------------------------------
// The demo's content. Pure data: products are chosen by catalogue key.
// ---------------------------------------------------------------------------------------------
const loadPrices = () => JSON.parse(fs.readFileSync(PRICES_FILE, 'utf8'));

const LOCATIONS = {
  store: { key: 'store:main', name: 'Demo Warehouse (demo data)', address: 'Kality, Addis Ababa (demo)' },
  shops: [
    { key: 'shop:a', name: 'Demo Shop Piassa (demo data)', location: 'Piassa, Addis Ababa (demo)' },
    { key: 'shop:b', name: 'Demo Shop Bole (demo data)', location: 'Bole, Addis Ababa (demo)' },
  ],
};

const SUPPLIERS = [
  { key: 'supplier:1', name: 'Demo Supplier - Addis Lubricant Traders', contactPerson: 'Demo contact', phone: '0900000001' },
  { key: 'supplier:2', name: 'Demo Supplier - Awash Oil Distribution', contactPerson: 'Demo contact', phone: '0900000002' },
  { key: 'supplier:3', name: 'Demo Supplier - Merkato Auto Supplies', contactPerson: 'Demo contact', phone: '0900000003' },
];

const CUSTOMERS = [
  { key: 'customer:a1', shop: 'shop:a', name: 'Abebe Garage (demo)', phone: '0900000101' },
  { key: 'customer:a2', shop: 'shop:a', name: 'Tsehay Transport (demo)', phone: '0900000102' },
  { key: 'customer:a3', shop: 'shop:a', name: 'Kebede Taxi Service (demo)', phone: '0900000103' },
  { key: 'customer:a4', shop: 'shop:a', name: 'Meron Motors (demo)', phone: '0900000104' },
  { key: 'customer:b1', shop: 'shop:b', name: 'Bole Auto Care (demo)', phone: '0900000201' },
  { key: 'customer:b2', shop: 'shop:b', name: 'Selam Logistics (demo)', phone: '0900000202' },
  { key: 'customer:b3', shop: 'shop:b', name: 'Dawit Construction (demo)', phone: '0900000203' },
  { key: 'customer:b4', shop: 'shop:b', name: 'Hanna Delivery (demo)', phone: '0900000204' },
];

const DEMO_USERS = [
  { key: 'user:admin', env: 'DEMO_ADMIN_PASSWORD', username: 'demo_admin', role: 'admin', permissions: {} },
  {
    key: 'user:staff', env: 'DEMO_STAFF_PASSWORD', username: 'demo_cashier', role: 'staff', shop: 'shop:a',
    permissions: {
      sales: { view: true, create: true }, products: { view: true }, inventoryManagement: { view: true },
    },
  },
];

const PAYMENT_CYCLE = ['Cash', 'Bank Transfer', 'Cash', 'Check', 'Cash', 'Other'];
const CREDIT_SALES = new Set([2, 5, 8, 11, 14, 17, 20, 23]);
const SALE_COUNT = 25;

// Builds every demo step in order. `products` are the demo catalogue products (with
// piecesPerPack), `prices` the illustrative price map.
const buildSteps = ({ products, prices, now }) => {
  const P = products;
  const qty = (product, pieces) => {
    const size = product.piecesPerPack || 1;
    return { packs: Math.floor(pieces / size), pieces: pieces % size };
  };
  const steps = [];
  steps.push({ type: 'store', key: LOCATIONS.store.key, label: LOCATIONS.store.name });
  for (const s of LOCATIONS.shops) steps.push({ type: 'shop', key: s.key, label: s.name });
  for (const s of SUPPLIERS) steps.push({ type: 'supplier', key: s.key, label: s.name });
  for (const c of CUSTOMERS) steps.push({ type: 'customer', key: c.key, label: c.name });
  for (const u of DEMO_USERS) steps.push({ type: 'user', key: u.key, label: u.username });
  for (const p of P) steps.push({ type: 'price', key: `price:${p.catalogueKey}`, label: p.name, product: p });

  const invoiceLines = (list, pieces) => list.map((p) => {
    const size = p.piecesPerPack || 1;
    return {
      product: p._id, buyPrice: prices[p.catalogueKey].referencePurchasePrice,
      unitMode: size > 1 ? 'pack' : 'piece', piecesPerPack: size,
      quantityBought: size > 1 ? Math.ceil(pieces / size) : pieces,
    };
  });
  steps.push({
    type: 'invoice', key: 'invoice:1', label: 'DEMO-INV-0001', supplier: 'supplier:1',
    date: daysAgo(now, 30, 9), placeDate: daysAgo(now, 29, 11), lines: invoiceLines(P.slice(0, 6), 60),
  });
  steps.push({
    type: 'invoice', key: 'invoice:2', label: 'DEMO-INV-0002', supplier: 'supplier:2',
    date: daysAgo(now, 15, 9), placeDate: daysAgo(now, 14, 11), lines: invoiceLines(P.slice(3, 10), 48),
  });

  const transfer = (key, shop, days, list, pieces) => ({
    type: 'transfer', key, label: `${key} to ${shop}`, shop, date: daysAgo(now, days, 8),
    lines: list.map((p) => ({ product: p._id, ...qty(p, pieces) })),
  });
  steps.push(transfer('transfer:1', 'shop:a', 28, P.slice(0, 6), 20));
  steps.push(transfer('transfer:2', 'shop:b', 27, P.slice(0, 6), 15));
  steps.push(transfer('transfer:3', 'shop:a', 13, P.slice(3, 10), 15));
  steps.push(transfer('transfer:4', 'shop:b', 12, P.slice(6, 10), 15));

  // Products on each shop's shelf on a given day (after the transfers above).
  const shelf = (shop, days) => {
    if (shop === 'shop:a') return days <= 13 ? P.slice(0, 10) : P.slice(0, 6);
    return days <= 12 ? P.slice(0, 10) : P.slice(0, 6);
  };
  const shopCustomers = (shop) => CUSTOMERS.filter((c) => c.shop === shop);
  let creditIndex = 0;
  for (let i = 0; i < SALE_COUNT; i += 1) {
    const days = 26 - i; // 26 .. 2 days ago
    const shop = i % 2 === 0 ? 'shop:a' : 'shop:b';
    const available = shelf(shop, days);
    const items = [available[(i * 7) % available.length]];
    if (i % 3 === 0) {
      const second = available[(i * 7 + 3) % available.length];
      if (second !== items[0]) items.push(second);
    }
    const credit = CREDIT_SALES.has(i);
    const customers = shopCustomers(shop);
    const customer = credit ? customers[creditIndex++ % customers.length] : (i % 4 === 1 ? customers[i % customers.length] : null);
    steps.push({
      type: 'sale', key: `sale:${String(i + 1).padStart(2, '0')}`, label: `${credit ? 'credit' : 'cash'} sale in ${shop}`,
      shop, credit, customer: customer && customer.key, date: daysAgo(now, days, 9 + ((i * 3) % 8)),
      paymentMethod: credit ? 'Credit' : PAYMENT_CYCLE[i % PAYMENT_CYCLE.length],
      discount: i === 6 ? 10 : 0,
      items: items.map((p, n) => ({ product: p._id, ...qty(p, 1 + ((i + n) % 3)) })),
    });
  }

  // Payments on the first four credit sales: partial, full, partial + rest, partial.
  const creditSaleKeys = [...CREDIT_SALES].slice(0, 4).map((i) => ({ key: `sale:${String(i + 1).padStart(2, '0')}`, days: 26 - i }));
  const pay = (sale, n, share, method, afterDays) => ({
    type: 'payment', key: `payment:${sale.key}:${n}`, label: `${share === 'rest' ? 'remaining' : `${share * 100}%`} payment on ${sale.key}`,
    sale: sale.key, share, method, date: daysAgo(now, sale.days - afterDays, 15),
  });
  steps.push(pay(creditSaleKeys[0], 1, 0.4, 'Cash', 3));
  steps.push(pay(creditSaleKeys[1], 1, 'rest', 'Bank Transfer', 4));
  steps.push(pay(creditSaleKeys[2], 1, 0.5, 'Cash', 2));
  steps.push(pay(creditSaleKeys[2], 2, 'rest', 'Cash', 7));
  steps.push(pay(creditSaleKeys[3], 1, 0.25, 'Check', 5));
  return steps;
};

// ---------------------------------------------------------------------------------------------
// Reading the current state (no writes)
// ---------------------------------------------------------------------------------------------
const readState = async (session) => {
  const doc = await mongoose.connection.db.collection(STATE_COLLECTION).findOne({ _id: STATE_ID }, session ? { session } : {});
  return doc || { _id: STATE_ID, pricesSet: [] };
};

const saleCounter = currentSaleCounter;

// Demo catalogue products: the first PRODUCT_COUNT illustrative-price keys that exist in the
// database (from the catalogue import).
const findDemoProducts = async (prices) => {
  const keys = Object.keys(prices.prices);
  const found = await Product.find({ catalogueKey: { $in: keys } }).select('_id name catalogueKey piecesPerPack currentSellPrice').lean();
  const byKey = Object.fromEntries(found.map((p) => [p.catalogueKey, p]));
  return keys.map((k) => byKey[k]).filter(Boolean).slice(0, PRODUCT_COUNT);
};

const findOwner = () => User.findOne({ role: 'owner' }).sort({ createdAt: 1 }).select('_id username role').lean();

// What a step would do now: 'create', 'exists' or 'conflict' (with a reason).
const stepStatus = async (step, { env, state }) => {
  const id = demoId(step.key);
  switch (step.type) {
    case 'store': return (await Store.exists({ _id: id })) ? 'exists' : 'create';
    case 'shop': return (await Shop.exists({ _id: id })) ? 'exists' : 'create';
    case 'supplier': {
      if (await Supplier.exists({ _id: id })) return 'exists';
      return (await Supplier.exists({ name: step.label })) ? { conflict: `a supplier named "${step.label}" already exists` } : 'create';
    }
    case 'customer': return (await Customer.exists({ _id: id })) ? 'exists' : 'create';
    case 'user': {
      if (await User.exists({ _id: id })) return 'exists';
      const def = DEMO_USERS.find((u) => u.key === step.key);
      if (!env[def.env]) return { conflict: `not created: ${def.env} is not set` };
      if (String(env[def.env]).length < MIN_PASSWORD_LENGTH) return { conflict: `not created: ${def.env} must be at least ${MIN_PASSWORD_LENGTH} characters` };
      if (await User.exists({ $or: [{ username: def.username }, { email: `${def.username}@demo.invalid` }] })) {
        return { conflict: `a user named "${def.username}" already exists and is left unchanged` };
      }
      return 'create';
    }
    case 'price': {
      const set = state.pricesSet.find((p) => String(p.product) === String(step.product._id));
      if (set) return 'exists';
      return step.product.currentSellPrice > 0 ? { conflict: 'product already has a price; the demo uses it' } : 'create';
    }
    case 'invoice': {
      if (await Invoice.exists({ _id: id })) return 'exists';
      return (await Invoice.exists({ invoiceNumber: step.label })) ? { conflict: `invoice number ${step.label} is already used` } : 'create';
    }
    case 'transfer': return (await Transfer.exists({ _id: id })) ? 'exists' : 'create';
    case 'sale': return (await Sale.exists({ _id: id })) ? 'exists' : 'create';
    case 'payment': return (await Credit.exists({ 'payments._id': id })) ? 'exists' : 'create';
    default: throw new Error(`Unknown demo step ${step.type}`);
  }
};

// Read-only preview of what applyDemo would do.
const planDemo = async ({ env = {}, now = new Date() } = {}) => {
  const prices = loadPrices();
  const products = await findDemoProducts(prices);
  const owner = await findOwner();
  const problems = [];
  if (products.length < PRODUCT_COUNT) problems.push(`Only ${products.length} of ${PRODUCT_COUNT} demo catalogue products are in the database. Run the catalogue import first.`);
  if (!owner) problems.push('No owner account exists. Create one first (npm run create-owner).');
  if (problems.length) return { ready: false, problems, steps: [], counts: {} };

  const state = await readState();
  const steps = buildSteps({ products, prices: prices.prices, now });
  const counts = {};
  for (const step of steps) {
    step.status = await stepStatus(step, { env, state });
    const s = typeof step.status === 'string' ? step.status : 'conflict';
    counts[step.type] = counts[step.type] || { create: 0, exists: 0, conflict: 0 };
    counts[step.type][s] += 1;
  }
  return {
    ready: true, problems, steps, counts, owner: owner.username,
    saleCounter: await saleCounter(),
    saleNumbersNeeded: steps.filter((s) => s.type === 'sale' && s.status === 'create').length,
  };
};

// ---------------------------------------------------------------------------------------------
// Applying
// ---------------------------------------------------------------------------------------------
// Unique indexes the demo relies on. createIndexes only adds missing indexes (never drops).
const INDEXED_MODELS = [Product, InventoryStore, InventoryShop, Sale, Counter, Credit, Customer, Supplier, User, UserShop];
const REQUIRED_UNIQUE = [
  [InventoryStore, { product: 1, store: 1 }],
  [InventoryShop, { product: 1, shop: 1 }],
  [Credit, { sale: 1 }],
  [Supplier, { name: 1 }],
  [User, { username: 1 }],
  [User, { email: 1 }],
  [UserShop, { user: 1, shop: 1 }],
  [Sale, { saleNumber: 1 }],
  [Counter, { id: 1, reference_value: 1 }],
];

const ensureIndexes = async () => {
  for (const model of INDEXED_MODELS) {
    try {
      await model.createIndexes();
    } catch (err) {
      throw new Error(`Could not build the ${model.modelName} indexes (${err.message}). Fix the duplicates first (npm run stock:check shows inventory duplicates). Nothing else was written.`);
    }
  }
  for (const [model, key] of REQUIRED_UNIQUE) {
    const indexes = await model.collection.indexes();
    const ok = indexes.some((ix) => ix.unique && JSON.stringify(ix.key) === JSON.stringify(key));
    if (!ok) throw new Error(`Required unique index ${model.modelName} ${JSON.stringify(key)} is missing. Nothing else was written.`);
  }
};

const run = (fn) => stock.runInTransaction(fn);

const applyStep = async (step, ctx) => {
  const id = demoId(step.key);
  const { owner, env } = ctx;
  switch (step.type) {
    case 'store':
      return run((session) => Store.create([{ _id: id, name: step.label, address: LOCATIONS.store.address }], { session }));
    case 'shop': {
      const def = LOCATIONS.shops.find((s) => s.key === step.key);
      return run((session) => Shop.create([{ _id: id, name: def.name, location: def.location }], { session }));
    }
    case 'supplier': {
      const def = SUPPLIERS.find((s) => s.key === step.key);
      return run((session) => Supplier.create([{ _id: id, name: def.name, contactPerson: def.contactPerson, phone: def.phone }], { session }));
    }
    case 'customer': {
      const def = CUSTOMERS.find((c) => c.key === step.key);
      return run((session) => Customer.create([{
        _id: id, name: def.name, phone: def.phone, shop: demoId(def.shop), notes: 'Demo customer', createdBy: owner._id,
      }], { session }));
    }
    case 'user': {
      const def = DEMO_USERS.find((u) => u.key === step.key);
      const passwordHash = await bcrypt.hash(String(env[def.env]), 12);
      return run(async (session) => {
        await User.create([{
          _id: id, username: def.username, email: `${def.username}@demo.invalid`, passwordHash, role: def.role,
          permissions: def.permissions, showInTeam: false,
        }], { session });
        if (def.shop) await UserShop.create([{ user: id, shop: demoId(def.shop), role: 'cashier', isActive: true }], { session });
      });
    }
    case 'price': {
      const sellPrice = ctx.prices[step.product.catalogueKey].sellPrice;
      return run(async (session) => {
        // Only a product that still has no price is given the demo price.
        const res = await Product.updateOne(
          { _id: step.product._id, $or: [{ currentSellPrice: { $exists: false } }, { currentSellPrice: { $lte: 0 } }] },
          { $set: { currentSellPrice: sellPrice } }, { session },
        );
        if (res.modifiedCount !== 1) throw new stock.StockError('product already has a price; the demo uses it', 409);
        // Ownership evidence: the product's updatedAt from this very write. Any later change to
        // the product, or any later price-history entry, means the price is no longer the demo's.
        const { updatedAt } = await Product.findById(step.product._id).select('updatedAt').session(session).lean();
        await mongoose.connection.db.collection(STATE_COLLECTION).updateOne(
          { _id: STATE_ID },
          { $push: { pricesSet: { product: step.product._id, sellPrice, setAt: updatedAt } }, $setOnInsert: { createdAt: new Date() } },
          { upsert: true, session },
        );
      });
    }
    case 'invoice':
      return run(async (session) => {
        const { invoice, items } = await recordInvoice(session, {
          id,
          body: { supplier: demoId(step.supplier), invoiceNumber: step.label, invoiceDate: step.date, items: step.lines, location: 'demo' },
        });
        const store = demoId(LOCATIONS.store.key);
        await placeInvoiceStock(session, {
          user: owner, invoiceId: invoice._id, date: step.placeDate,
          placements: items.map((item) => {
            const size = item.piecesPerPack || 1;
            const pieces = item.unitMode === 'pack' ? item.quantityBought * size : item.quantityBought;
            return { invoiceItem: item._id, store, packs: Math.floor(pieces / size), pieces: pieces % size };
          }),
        });
      });
    case 'transfer':
      return run((session) => recordTransfer(session, {
        user: owner, id,
        body: {
          fromLocation: demoId(LOCATIONS.store.key), toLocation: demoId(step.shop), transferDate: step.date,
          notes: 'Demo transfer', products: step.lines,
        },
      }));
    case 'sale':
      await ensureSaleCounter();
      return run((session) => recordSale(session, {
        user: owner, id, date: step.date,
        body: {
          shop: demoId(step.shop), items: step.items, paymentMethod: step.paymentMethod, discount: step.discount,
          customer: step.customer ? demoId(step.customer) : undefined, notes: 'Demo sale',
        },
      }));
    case 'payment':
      return run(async (session) => {
        const credit = await Credit.findOne({ sale: demoId(step.sale) }).session(session);
        if (!credit) throw new stock.StockError(`credit for ${step.sale} not found (the sale was skipped)`, 409);
        const amount = step.share === 'rest' ? credit.outstandingBalance : Math.round(credit.totalAmount * step.share * 100) / 100;
        await recordPayment(session, { user: owner, creditId: credit._id, amount, method: step.method, notes: 'Demo payment', date: step.date, id });
      });
    default:
      throw new Error(`Unknown demo step ${step.type}`);
  }
};

// Applies the demo. Returns per-step results and the number of sale numbers used.
const applyDemo = async ({ env = {}, now = new Date() } = {}) => {
  const plan = await planDemo({ env, now });
  if (!plan.ready) return { ...plan, applied: false };
  await ensureIndexes();
  const owner = await User.findOne({ role: 'owner' }).sort({ createdAt: 1 });
  const ctx = { owner, env, prices: loadPrices().prices };
  const before = await saleCounter();
  const results = [];
  for (const step of plan.steps) {
    // Re-check just before writing (an earlier step may have changed the answer).
    const status = await stepStatus(step, { env, state: await readState() });
    if (status !== 'create') {
      results.push({ key: step.key, type: step.type, label: step.label, result: status === 'exists' ? 'exists' : 'skipped', reason: status.conflict });
      continue;
    }
    try {
      await applyStep(step, ctx);
      results.push({ key: step.key, type: step.type, label: step.label, result: 'created' });
    } catch (err) {
      if (!(err instanceof stock.StockError) && err.code !== 11000) throw err;
      results.push({ key: step.key, type: step.type, label: step.label, result: 'skipped', reason: err.message });
    }
  }
  const after = await saleCounter();
  // The first sale ever is 1001 (counter 1000 before it). Numbers are reserved inside each
  // sale's transaction, so skipped or failed sales use none.
  const start = before === null ? 1000 : before;
  return {
    applied: true, ready: true, results,
    saleNumbersConsumed: after === null ? 0 : after - start,
    saleCounterBefore: before, saleCounterAfter: after,
  };
};

// ---------------------------------------------------------------------------------------------
// Removing
// ---------------------------------------------------------------------------------------------
const allDemoIds = () => {
  const ids = (prefix, n) => Array.from({ length: n }, (_, i) => demoId(`${prefix}${String(i + 1).padStart(2, '0')}`));
  return {
    store: demoId(LOCATIONS.store.key),
    shops: LOCATIONS.shops.map((s) => demoId(s.key)),
    suppliers: SUPPLIERS.map((s) => demoId(s.key)),
    customers: CUSTOMERS.map((c) => demoId(c.key)),
    users: DEMO_USERS.map((u) => demoId(u.key)),
    invoices: [demoId('invoice:1'), demoId('invoice:2')],
    transfers: [1, 2, 3, 4].map((n) => demoId(`transfer:${n}`)),
    sales: ids('sale:', SALE_COUNT),
  };
};

// Read-only: what removal would delete, and anything that blocks it.
const planRemoval = async () => {
  const d = allDemoIds();
  const shopIds = d.shops;
  const shopStrings = shopIds.map(String);
  const blockers = [];
  const realIn = async (model, filter, what) => {
    const n = await model.countDocuments(filter);
    if (n) blockers.push(`${n} real ${what} use the demo locations`);
  };
  await realIn(Sale, { shop: { $in: shopIds }, _id: { $nin: d.sales } }, 'sale(s)');
  await realIn(Credit, { shop: { $in: shopIds }, sale: { $nin: d.sales } }, 'credit record(s)');
  await realIn(Customer, { shop: { $in: shopIds }, _id: { $nin: d.customers } }, 'customer(s)');
  await realIn(Transfer, {
    $or: [{ toLocation: { $in: shopStrings } }, { fromLocation: String(d.store) }], _id: { $nin: d.transfers },
  }, 'transfer(s)');
  await realIn(Placement, { store: d.store, invoice: { $nin: d.invoices } }, 'placement(s)');
  await realIn(UserShop, { shop: { $in: shopIds }, user: { $nin: d.users } }, 'shop assignment(s)');

  // Demo suppliers and users that real records refer to are kept.
  const keepSuppliers = (await Invoice.find({ supplier: { $in: d.suppliers }, _id: { $nin: d.invoices } }).distinct('supplier')).map(String);
  const keepUsers = [];
  for (const u of d.users) {
    const used = await Sale.exists({ createdBy: u, _id: { $nin: d.sales } })
      || await Transfer.exists({ transferredBy: u, _id: { $nin: d.transfers } })
      || await Credit.exists({ $or: [{ createdBy: u }, { 'payments.receivedBy': u }], sale: { $nin: d.sales } })
      || await Customer.exists({ createdBy: u, _id: { $nin: d.customers } })
      || await InventoryActivity.exists({ user: u, store: { $ne: d.store }, shop: { $nin: shopIds } });
    if (used) keepUsers.push(String(u));
  }
  const state = await readState();
  // A demo price is reset only when every piece of evidence says it is still the demo's: same
  // value, the product untouched since the demo set it, and no price-history entry since then
  // (price management writes one even when the owner enters the same number).
  const prices = [];
  for (const p of state.pricesSet) {
    const product = await Product.findById(p.product).select('name currentSellPrice updatedAt').lean();
    if (!product) continue;
    let keep = null;
    if (!p.setAt) keep = 'no ownership record';
    else if (product.currentSellPrice !== p.sellPrice) keep = 'price changed since the demo';
    else if (await ProductPrice.exists({ product: p.product, createdAt: { $gte: p.setAt } })) keep = 'price set again since the demo';
    else if (!product.updatedAt || product.updatedAt.getTime() !== new Date(p.setAt).getTime()) keep = 'product edited since the demo';
    prices.push({ product: p.product, name: product.name, sellPrice: p.sellPrice, setAt: p.setAt, reset: !keep, keep });
  }
  const itemIds = await InvoiceItem.find({ invoice: { $in: d.invoices } }).distinct('_id');
  const counts = {
    sales: await Sale.countDocuments({ _id: { $in: d.sales } }),
    credits: await Credit.countDocuments({ sale: { $in: d.sales } }),
    transfers: await Transfer.countDocuments({ _id: { $in: d.transfers } }),
    invoices: await Invoice.countDocuments({ _id: { $in: d.invoices } }),
    invoiceItems: itemIds.length,
    placements: await Placement.countDocuments({ invoice: { $in: d.invoices } }),
    customers: await Customer.countDocuments({ _id: { $in: d.customers } }),
    suppliers: await Supplier.countDocuments({ _id: { $in: d.suppliers.filter((s) => !keepSuppliers.includes(String(s))) } }),
    users: await User.countDocuments({ _id: { $in: d.users.filter((u) => !keepUsers.includes(String(u))) } }),
    shops: await Shop.countDocuments({ _id: { $in: shopIds } }),
    stores: await Store.countDocuments({ _id: d.store }),
    inventoryRecords: await InventoryStore.countDocuments({ store: d.store }) + await InventoryShop.countDocuments({ shop: { $in: shopIds } }),
    activities: await InventoryActivity.countDocuments({ $or: [{ store: d.store }, { shop: { $in: shopIds } }] }),
  };
  return { blockers, counts, keepSuppliers, keepUsers, prices, ids: d, itemIds };
};

const removeDemo = async () => {
  const plan = await planRemoval();
  if (plan.blockers.length) return { ...plan, removed: false };
  const d = plan.ids;
  const shopIds = d.shops;
  await run(async (session) => {
    const o = { session };
    await Credit.deleteMany({ sale: { $in: d.sales } }, o);
    await Sale.deleteMany({ _id: { $in: d.sales } }, o);
    await Transfer.deleteMany({ _id: { $in: d.transfers } }, o);
    await Placement.deleteMany({ invoice: { $in: d.invoices } }, o);
    await Batch.deleteMany({ invoiceItem: { $in: plan.itemIds } }, o);
    await InvoiceItem.deleteMany({ invoice: { $in: d.invoices } }, o);
    await Invoice.deleteMany({ _id: { $in: d.invoices } }, o);
    await InventoryActivity.deleteMany({ $or: [{ store: d.store }, { shop: { $in: shopIds } }] }, o);
    await InventoryStore.deleteMany({ store: d.store }, o);
    await InventoryShop.deleteMany({ shop: { $in: shopIds } }, o);
    await Customer.deleteMany({ _id: { $in: d.customers } }, o);
    await Supplier.deleteMany({ _id: { $in: d.suppliers.filter((s) => !plan.keepSuppliers.includes(String(s))) } }, o);
    const users = d.users.filter((u) => !plan.keepUsers.includes(String(u)));
    await UserShop.deleteMany({ shop: { $in: shopIds } }, o);
    await User.deleteMany({ _id: { $in: users } }, o);
    await Shop.deleteMany({ _id: { $in: shopIds } }, o);
    await Store.deleteMany({ _id: d.store }, o);
    // Demo prices go back to "no price" (0, the model default) only while unchanged.
    for (const p of plan.prices.filter((x) => x.reset)) {
      await Product.updateOne({ _id: p.product, currentSellPrice: p.sellPrice, updatedAt: p.setAt }, { $set: { currentSellPrice: 0 } }, o);
    }
    await mongoose.connection.db.collection(STATE_COLLECTION).deleteOne({ _id: STATE_ID }, o);
  });
  return { ...plan, removed: true };
};

module.exports = { demoId, buildSteps, planDemo, applyDemo, planRemoval, removeDemo, ensureIndexes, SALE_COUNT, DEMO_USERS };
