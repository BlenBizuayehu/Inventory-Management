// M7: removable demo seeder. Runs only against the in-memory test replica set.
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { api, bearer, createWorld, createShop, createUser } = require('./helpers');
const Product = require('../models/Product');
const Sale = require('../models/Sale');
const Credit = require('../models/Credit');
const Customer = require('../models/Customer');
const Supplier = require('../models/Supplier');
const Invoice = require('../models/Invoice');
const Transfer = require('../models/Transfer');
const Shop = require('../models/Shop');
const Store = require('../models/Store');
const User = require('../models/User');
const InventoryShop = require('../models/InventoryShop');
const InventoryStore = require('../models/InventoryStore');
const InventoryActivity = require('../models/InventoryActivity');
const { loadCatalogue, applyImport } = require('../Services/catalogueService');
const { demoId, applyDemo, removeDemo, SALE_COUNT } = require('../Services/demoSeedService');
const ReportService = require('../Services/reportService');
const { checkStock } = require('../scripts/repair-stock');
const { run } = require('../scripts/seed-demo');

const ADMIN_PW = 'Demo-Admin-Password-123';
const STAFF_PW = 'Demo-Staff-Password-456';
let world;

const quiet = () => {
  const lines = [];
  return { lines, log: (m) => lines.push(String(m)), error: (m) => lines.push(String(m)) };
};
const cli = (argv, env = {}) => {
  const out = quiet();
  return run({ argv, env, log: out.log, error: out.error }).then((code) => ({ code, out: out.lines.join('\n') }));
};
const DB = () => mongoose.connection.name;

// Every collection, its documents and its indexes: used to prove previews write nothing.
const snapshot = async () => {
  const db = mongoose.connection.db;
  const result = {};
  for (const { name } of await db.listCollections().toArray()) {
    result[name] = {
      docs: await db.collection(name).find({}).sort({ _id: 1 }).toArray(),
      indexes: (await db.collection(name).indexes()).map((i) => i.name).sort(),
    };
  }
  return JSON.parse(JSON.stringify(result));
};

beforeEach(async () => {
  await mongoose.connection.db.collection('demo_seed_state').deleteMany({});
  world = await createWorld();
  await applyImport(loadCatalogue());
});

describe('preview', () => {
  test('seed:check and seed:remove previews write nothing', async () => {
    const before = await snapshot();
    const check = await cli(['--records'], { DEMO_ADMIN_PASSWORD: ADMIN_PW });
    expect(check.code).toBe(0);
    expect(check.out).toMatch(/Preview only: nothing was written/);
    expect(check.out).toMatch(/sale:25/);
    expect(check.out).toMatch(/up to 25 would be used/);
    expect(check.out).not.toContain(ADMIN_PW);
    expect((await cli(['--remove'])).code).toBe(0);
    expect((await cli(['--apply'])).code).toBe(1); // no --yes
    expect((await cli(['--remove', '--yes'])).code).toBe(1); // no --db
    expect(await snapshot()).toEqual(before);
  });

  test('refuses without the catalogue or an owner', async () => {
    await Product.deleteMany({});
    const res = await cli([]);
    expect(res.code).toBe(1);
    expect(res.out).toMatch(/catalogue import/);
  });
});

describe('safety checks', () => {
  test('needs the matching database name and refuses production', async () => {
    const wrong = await cli(['--apply', '--db', 'other_db', '--yes']);
    expect(wrong.code).toBe(1);
    expect(wrong.out).toMatch(/does not match/);
    const prod = await cli(['--apply', '--db', DB(), '--yes'], { NODE_ENV: 'production' });
    expect(prod.code).toBe(1);
    expect(prod.out).toMatch(/production/);
    const prodRemove = await cli(['--remove', '--db', DB(), '--yes'], { NODE_ENV: 'production' });
    expect(prodRemove.code).toBe(1);
    expect(await Sale.countDocuments()).toBe(0);
    expect(await Shop.countDocuments()).toBe(2); // only the test world's shops
  });

  test('the server never seeds on start', () => {
    for (const file of ['server.js', 'app.js']) {
      expect(fs.readFileSync(path.join(__dirname, '..', file), 'utf8')).not.toMatch(/seed/i);
    }
  });
});

describe('apply', () => {
  test('creates the demo through the stock workflows, consistently and idempotently', async () => {
    const res = await cli(['--apply', '--db', DB(), '--yes'], { DEMO_ADMIN_PASSWORD: ADMIN_PW, DEMO_STAFF_PASSWORD: STAFF_PW });
    expect(res.code).toBe(0);
    expect(res.out).not.toMatch(/skipped [a-z]/); // nothing skipped
    expect(res.out).toContain(`Sale numbers used: ${SALE_COUNT} `);
    expect(res.out).not.toContain(ADMIN_PW);
    expect(res.out).not.toContain(STAFF_PW);

    const demoShops = [demoId('shop:a'), demoId('shop:b')];
    expect(await Supplier.countDocuments({ name: /^Demo Supplier/ })).toBe(3);
    expect(await Customer.countDocuments({ shop: { $in: demoShops } })).toBe(8);
    expect(await Invoice.countDocuments({ invoiceNumber: /^DEMO-INV-/ })).toBe(2);
    expect(await Transfer.countDocuments()).toBe(4);
    const sales = await Sale.find({ shop: { $in: demoShops } }).lean();
    expect(sales).toHaveLength(SALE_COUNT);
    const credits = await Credit.find({}).lean();
    expect(credits).toHaveLength(8); // 32% of sales on credit
    expect(credits.filter((c) => c.status === 'Paid')).toHaveLength(2);
    expect(credits.filter((c) => c.status === 'Outstanding' && c.amountPaid > 0)).toHaveLength(2);

    // Relative dates: spread over the past four weeks, none in the future.
    const now = Date.now();
    for (const s of sales) {
      expect(s.createdAt.getTime()).toBeLessThan(now);
      expect(s.createdAt.getTime()).toBeGreaterThan(now - 31 * 24 * 3600 * 1000);
    }
    expect(new Set(sales.map((s) => s.createdAt.toISOString().slice(0, 10))).size).toBeGreaterThan(20);

    // Prices came from the products; cost from the invoices; stock is consistent.
    expect(sales.every((s) => typeof s.grossProfit === 'number' && s.total > 0)).toBe(true);
    expect((await checkStock()).issues).toEqual([]);

    // Demo users: hashed, never printed; the cashier only in demo shop A.
    const cashier = await User.findOne({ username: 'demo_cashier' });
    expect(await bcrypt.compare(STAFF_PW, cashier.passwordHash)).toBe(true);
    expect(await User.exists({ username: 'demo_admin' })).toBeTruthy();

    // Report check: the sales report total equals the sum of the demo sales.
    const day = (offset) => new Date(Date.now() + offset * 24 * 3600 * 1000).toISOString().slice(0, 10);
    const report = await ReportService.getSalesReportData({ startDate: day(-40), endDate: day(1) }, world.owner);
    const totalRow = report.summary.find((r) => /total sales/i.test(r.label));
    expect(totalRow.value).toBeCloseTo(sales.reduce((s, x) => s + x.total, 0), 2);

    // Re-running changes nothing: no new records, no repeated stock movements, no numbers.
    const snapBefore = await snapshot();
    const again = await cli(['--apply', '--db', DB(), '--yes'], { DEMO_ADMIN_PASSWORD: ADMIN_PW, DEMO_STAFF_PASSWORD: STAFF_PW });
    expect(again.code).toBe(0);
    expect(again.out).toMatch(/0 created/);
    expect(again.out).toContain('Sale numbers used: 0 ');
    const snapAfter = await snapshot();
    expect(snapAfter.sales).toEqual(snapBefore.sales);
    expect(snapAfter.inventoryactivities).toEqual(snapBefore.inventoryactivities);
    expect(snapAfter.inventoryshops).toEqual(snapBefore.inventoryshops);
    expect(snapAfter.inventorystores).toEqual(snapBefore.inventorystores);
    expect(snapAfter.counters).toEqual(snapBefore.counters);
  });

  test('never overwrites existing users or real prices, and skips clashing records', async () => {
    const existing = await createUser({ username: 'demo_admin', role: 'staff', password: 'Someone-Elses-Password-1' });
    const priced = await Product.findOne({ catalogueKey: 'te-eth-quartz-5000-sl-20w-50' });
    priced.currentSellPrice = 999;
    await priced.save();
    const realSupplier = await Supplier.create({ name: 'Demo Supplier - Addis Lubricant Traders', phone: 'real' });

    const result = await applyDemo({ env: { DEMO_ADMIN_PASSWORD: ADMIN_PW } });
    const byKey = Object.fromEntries(result.results.map((r) => [r.key, r]));
    expect(byKey['user:admin'].result).toBe('skipped');
    expect(byKey['user:staff'].reason).toMatch(/DEMO_STAFF_PASSWORD is not set/);
    expect(byKey['supplier:1'].result).toBe('skipped');
    expect(byKey['invoice:1'].result).toBe('skipped'); // its supplier is not the demo's
    expect(byKey['price:te-eth-quartz-5000-sl-20w-50'].result).toBe('skipped');

    const user = await User.findById(existing._id).lean();
    expect(user.passwordHash).toBe(existing.passwordHash);
    expect(user.role).toBe('staff');
    expect((await Product.findById(priced._id)).currentSellPrice).toBe(999);
    expect((await Supplier.findById(realSupplier._id).lean()).phone).toBe('real');
    // Steps that lacked stock were skipped, never half-written.
    expect((await checkStock()).issues).toEqual([]);
    const skippedSales = result.results.filter((r) => r.type === 'sale' && r.result === 'skipped');
    expect(skippedSales.every((r) => /Insufficient stock/.test(r.reason))).toBe(true);
    expect(await Sale.countDocuments()).toBe(result.results.filter((r) => r.type === 'sale' && r.result === 'created').length);
  });
});

describe('remove', () => {
  test('removes demo records only and resets only unchanged demo prices', async () => {
    // Real data that must survive.
    const realShop = await createShop('Real Shop');
    const realStore = await Store.create({ name: 'Real Store', address: 'x' });
    const realProduct = await Product.findOne({ catalogueKey: 'te-eth-quartz-9000-egy-mvp-5w-40' });
    const realSupplier = await Supplier.create({ name: 'Real Supplier' });
    const productCount = await Product.countDocuments();

    await applyDemo({ env: { DEMO_ADMIN_PASSWORD: ADMIN_PW } });
    expect((await Product.findById(realProduct._id)).currentSellPrice).toBeGreaterThan(0);
    // The owner changes one demo price by hand afterwards: it is kept on removal.
    const changed = await Product.findOne({ catalogueKey: 'te-eth-quartz-ineo-htc-5w-30' });
    changed.currentSellPrice = 1500;
    await changed.save();

    const res = await cli(['--remove', '--db', DB(), '--yes']);
    expect(res.code).toBe(0);
    expect(await Sale.countDocuments()).toBe(0);
    expect(await Credit.countDocuments()).toBe(0);
    expect(await Transfer.countDocuments()).toBe(0);
    expect(await Invoice.countDocuments()).toBe(0);
    expect(await Customer.countDocuments()).toBe(0);
    expect(await InventoryShop.countDocuments()).toBe(0);
    expect(await InventoryStore.countDocuments()).toBe(0);
    expect(await InventoryActivity.countDocuments()).toBe(0);
    expect(await User.exists({ username: 'demo_admin' })).toBeNull();
    expect(await Shop.exists({ _id: realShop._id })).toBeTruthy();
    expect(await Store.exists({ _id: realStore._id })).toBeTruthy();
    expect(await Supplier.exists({ _id: realSupplier._id })).toBeTruthy();
    expect(await Supplier.countDocuments()).toBe(1);
    expect(await Shop.countDocuments()).toBe(3); // test world's two + the real one
    expect(await User.countDocuments()).toBe(3); // owner, admin, staff
    expect(await Product.countDocuments()).toBe(productCount); // catalogue untouched
    expect((await Product.findById(realProduct._id)).currentSellPrice).toBe(0);
    expect((await Product.findById(changed._id)).currentSellPrice).toBe(1500);
    expect(await mongoose.connection.db.collection('demo_seed_state').countDocuments()).toBe(0);

    // Removing again is harmless; applying again works.
    expect((await cli(['--remove', '--db', DB(), '--yes'])).code).toBe(0);
    const again = await applyDemo({ env: {} });
    expect(again.results.filter((r) => r.type === 'sale' && r.result === 'created')).toHaveLength(SALE_COUNT);
  });

  test('legitimate price changes survive removal, even to the same number', async () => {
    await applyDemo({ env: {} });
    const sameValue = await Product.findOne({ catalogueKey: 'te-eth-quartz-5000-sl-20w-50' });
    const edited = await Product.findOne({ catalogueKey: 'te-eth-quartz-9000-egy-mvp-5w-40' });
    const untouched = await Product.findOne({ catalogueKey: 'te-eth-quartz-ineo-htc-5w-30' });
    // The owner re-enters exactly the demo price through price management (price history entry).
    const set = await api().put(`/api/prices/set-current/${sameValue._id}`).set(bearer(world.owner)).send({ newPrice: sameValue.currentSellPrice });
    expect(set.status).toBe(200);
    // Another product is edited (price unchanged) through the product form.
    expect((await api().put(`/api/products/${edited._id}`).set(bearer(world.owner)).send({ packagingSize: '4 L' })).status).toBe(200);

    const res = await cli(['--remove', '--db', DB(), '--yes']);
    expect(res.code).toBe(0);
    expect(res.out).toMatch(/left as it is \(price set again since the demo\)/);
    expect(res.out).toMatch(/left as it is \(product edited since the demo\)/);
    expect((await Product.findById(sameValue._id)).currentSellPrice).toBe(sameValue.currentSellPrice);
    expect((await Product.findById(edited._id)).currentSellPrice).toBe(edited.currentSellPrice);
    expect((await Product.findById(untouched._id)).currentSellPrice).toBe(0);
  });

  test('refuses, writing nothing, when real records use the demo locations', async () => {
    await applyDemo({ env: {} });
    await Customer.create({ name: 'Real customer', shop: demoId('shop:a') });
    const before = await snapshot();
    const res = await cli(['--remove', '--db', DB(), '--yes']);
    expect(res.code).toBe(1);
    expect(res.out).toMatch(/BLOCKED: 1 real customer/);
    expect(await snapshot()).toEqual(before);
  });

  test('keeps a demo supplier that a real invoice uses', async () => {
    await applyDemo({ env: {} });
    await Invoice.create({ supplier: demoId('supplier:3'), supplierName: 'x', invoiceNumber: 'REAL-1', invoiceDate: new Date() });
    const result = await removeDemo();
    expect(result.removed).toBe(true);
    expect(await Supplier.exists({ _id: demoId('supplier:3') })).toBeTruthy();
    expect(await Supplier.countDocuments()).toBe(1);
    expect(await Invoice.countDocuments()).toBe(1);
  });
});
