// Corrections of transfers recorded before batch tracking: separate linked records, original
// untouched, stock returned through the stock service, no duplicates, no negative stock.
const mongoose = require('mongoose');
const { api, bearer, createWorld } = require('./helpers');
const Category = require('../models/Category');
const Product = require('../models/Product');
const Store = require('../models/Store');
const InventoryShop = require('../models/InventoryShop');
const InventoryStore = require('../models/InventoryStore');
const InventoryActivity = require('../models/InventoryActivity');
const TransferCorrection = require('../models/TransferCorrection');
const ReportService = require('../Services/reportService');
const { checkStock, checkHistoricalTransfers } = require('../scripts/repair-stock');

let world;
let product;
let store;
let legacyId;

const raw = (name) => mongoose.connection.db.collection(name);
const shopStock = async () => (await InventoryShop.findOne({ product: product._id, shop: world.shopA._id }).lean());
const storeStock = async () => (await InventoryStore.findOne({ product: product._id, store: store._id }).lean());
const correct = (body, user = world.owner, id = legacyId) => api().post(`/api/transfers/${id}/correction`).set(bearer(user)).send(body);

beforeAll(async () => {
  await TransferCorrection.createIndexes();
});
beforeEach(async () => {
  world = await createWorld();
  const category = await Category.create({ name: 'Oils' });
  product = await Product.create({ name: 'Quartz', category: category._id, currentSellPrice: 10 });
  store = await Store.create({ name: 'Main Warehouse', address: 'x' });
  // A transfer saved by the old code: no allocations.
  ({ insertedId: legacyId } = await raw('transfers').insertOne({
    fromLocation: String(store._id), toLocation: String(world.shopA._id), transferDate: new Date('2025-06-01'),
    products: [{ product: product._id, productName: 'Quartz', packs: 10, pieces: 0, piecesPerPack: 1 }], notes: 'old transfer',
  }));
  // The shop holds the old stock without a batch number, plus newer tracked stock.
  await raw('inventoryshops').insertOne({
    product: product._id, shop: world.shopA._id, totalQuantity: 15,
    batchBreakdown: [{ packs: 10, pieces: 0, packSize: 1 }, { batchNumber: 'INV-9-B', packs: 5, pieces: 0, packSize: 1 }],
  });
});

test('historical transfers are identified and cannot be edited or deleted', async () => {
  const h = bearer(world.owner);
  expect((await api().delete(`/api/transfers/${legacyId}`).set(h)).status).toBe(409);
  const one = (await api().get(`/api/transfers/${legacyId}`).set(h)).body.data;
  expect(one.legacy).toBe(true);
  expect(one.correction).toBeNull();
  const list = (await api().get('/api/transfers/historical').set(h)).body.data;
  expect(list).toEqual([expect.objectContaining({ _id: String(legacyId), from: 'Main Warehouse', to: 'Shop A', correctedAt: null })]);
  expect(await checkHistoricalTransfers()).toEqual({ total: 1, corrected: 0, uncorrected: [String(legacyId)] });
});

test('a correction returns the stock to the store and leaves the original untouched', async () => {
  const original = await raw('transfers').findOne({ _id: legacyId });
  const res = await correct({ reason: 'Counted stock: these 10 went back to the warehouse.' });
  expect(res.status).toBe(201);
  expect(res.body.data.products[0]).toMatchObject({ pieces: 10, allocations: [{ batchNumber: 'UNTRACKED', packSize: 1, pieces: 10 }] });

  expect(await raw('transfers').findOne({ _id: legacyId })).toEqual(original);
  const shop = await shopStock();
  expect(shop.totalQuantity).toBe(5);
  expect(shop.batchBreakdown.map((b) => b.batchNumber)).toEqual(['INV-9-B']); // tracked stock untouched
  expect((await storeStock()).quantity).toBe(10);
  expect((await checkStock()).issues).toEqual([]);
  const activities = await InventoryActivity.find({ transferCorrection: res.body.data._id }).lean();
  expect(activities.map((a) => `${a.type}:${a.direction}`).sort()).toEqual(['receipt:in', 'transfer:out']);

  const one = (await api().get(`/api/transfers/${legacyId}`).set(bearer(world.owner))).body.data;
  expect(one.correction.reason).toMatch(/Counted stock/);
  expect(await checkHistoricalTransfers()).toEqual({ total: 1, corrected: 1, uncorrected: [] });

  const today = new Date().toISOString().slice(0, 10);
  const report = await ReportService.getTransferReportData({ startDate: today, endDate: today }, world.owner);
  expect(report.summary.find((r) => r.label === 'Pieces returned by corrections').value).toBe(10);
  expect(report.tables.find((t) => t.key === 'corrections').rows).toHaveLength(1);
});

test('a transfer can be corrected only once', async () => {
  expect((await correct({ reason: 'first', products: [{ product: product._id, packs: 2, pieces: 0 }] })).status).toBe(201);
  const before = await shopStock();
  const again = await correct({ reason: 'second' });
  expect(again.status).toBe(409);
  expect(again.body.error).toMatch(/already been corrected/);
  expect(await shopStock()).toEqual(before);
  expect(await TransferCorrection.countDocuments()).toBe(1);
});

test('stock never goes negative; part of a transfer can be returned', async () => {
  // Most of the old stock was sold: the shop now holds 4 pieces in total.
  await raw('inventoryshops').updateOne({ product: product._id }, { $set: { totalQuantity: 4, batchBreakdown: [{ packs: 4, pieces: 0, packSize: 1 }] } });
  const before = await shopStock();
  const full = await correct({ reason: 'return everything' });
  expect(full.status).toBe(409);
  expect(full.body.error).toMatch(/Insufficient stock/);
  expect(await shopStock()).toEqual(before);
  expect(await TransferCorrection.countDocuments()).toBe(0);

  const part = await correct({ reason: 'return what is left', products: [{ product: product._id, packs: 4, pieces: 0 }] });
  expect(part.status).toBe(201);
  expect((await shopStock()).totalQuantity).toBe(0);
  expect((await storeStock()).quantity).toBe(4);
  expect((await checkStock()).issues).toEqual([]);
});

test('invalid corrections are refused', async () => {
  expect((await correct({})).status).toBe(400); // no reason
  expect((await correct({ reason: 'x', products: [{ product: product._id, packs: 11, pieces: 0 }] })).status).toBe(400); // more than moved
  expect((await correct({ reason: 'x', products: [{ product: product._id, packs: 6, pieces: 0 }, { product: product._id, packs: 6, pieces: 0 }] })).status).toBe(400); // together more than moved
  const other = await Product.create({ name: 'Other', category: product.category });
  expect((await correct({ reason: 'x', products: [{ product: other._id, packs: 1, pieces: 0 }] })).status).toBe(400);
  expect((await correct({ reason: 'x' }, world.staff)).status).toBe(403);
  expect((await correct({ reason: 'x' }, world.owner, new mongoose.Types.ObjectId())).status).toBe(404);

  // A transfer with batch tracking is edited or deleted instead.
  const { insertedId } = await raw('transfers').insertOne({
    fromLocation: String(store._id), toLocation: String(world.shopA._id), transferDate: new Date(),
    products: [{ product: product._id, packs: 1, pieces: 0, piecesPerPack: 1, allocations: [{ batchNumber: 'INV-9-B', packSize: 1, pieces: 1 }] }],
  });
  const tracked = await correct({ reason: 'x' }, world.owner, insertedId);
  expect(tracked.status).toBe(409);
  expect(tracked.body.error).toMatch(/edit or delete it instead/);
  expect(await TransferCorrection.countDocuments()).toBe(0);
});
