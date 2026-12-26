// Transaction-safe sale numbering: consecutive, unique under concurrency, nothing used by
// failed or rolled-back sales, counter initialised from existing data.
const mongoose = require('mongoose');
const { api, bearer, createWorld } = require('./helpers');
const Category = require('../models/Category');
const Product = require('../models/Product');
const Sale = require('../models/Sale');
const Credit = require('../models/Credit');
const InventoryShop = require('../models/InventoryShop');
const { Counter } = require('../Services/saleNumber');
const { checkStock } = require('../scripts/repair-stock');

let world;
let product;

beforeAll(async () => {
  await Sale.createIndexes();
  await Counter.createIndexes();
});
beforeEach(async () => {
  world = await createWorld();
  const category = await Category.create({ name: 'Oils' });
  product = await Product.create({ name: 'Quartz', category: category._id, currentSellPrice: 10 });
  await InventoryShop.create({ product: product._id, shop: world.shopA._id, batchBreakdown: [{ batchNumber: 'B1', packSize: 1, packs: 50, pieces: 0 }] });
});

const sell = (pieces = 1, extra = {}) => api().post('/api/sales').set(bearer(world.owner))
  .send({ shop: world.shopA._id, paymentMethod: 'Cash', items: [{ product: product._id, packs: pieces, pieces: 0 }], ...extra });
const numbers = async () => (await Sale.find().sort({ saleNumber: 1 }).lean()).map((s) => s.saleNumber);
const shopPieces = async () => (await InventoryShop.findOne({ product: product._id })).totalQuantity;

test('numbers start at 1001 and failed sales use none', async () => {
  expect((await sell()).body.data.saleNumber).toBe(1001);
  expect((await sell(500)).status).toBe(409); // insufficient stock
  expect((await sell(1, { paymentMethod: 'IOU' })).status).toBe(400);
  expect((await sell(1, { discount: 1000 })).status).toBe(400); // more than the sale total
  expect((await sell()).body.data.saleNumber).toBe(1002);
  expect(await numbers()).toEqual([1001, 1002]);
});

test('a sale rolled back after its number was reserved uses no number and no stock', async () => {
  expect((await sell()).body.data.saleNumber).toBe(1001);
  const spy = jest.spyOn(Credit, 'create').mockRejectedValueOnce(new Error('simulated failure after the sale was saved'));
  const failed = await sell(2, { paymentMethod: 'Credit', customerName: 'Abebe' });
  spy.mockRestore();
  expect(failed.status).toBe(500);
  expect(await Sale.countDocuments()).toBe(1);
  expect(await shopPieces()).toBe(49);
  expect((await sell()).body.data.saleNumber).toBe(1002);
});

test('concurrent sales get unique, consecutive numbers', async () => {
  const results = await Promise.all(Array.from({ length: 12 }, () => sell()));
  expect(results.map((r) => r.status)).toEqual(Array(12).fill(201));
  expect(await numbers()).toEqual(Array.from({ length: 12 }, (_, i) => 1001 + i));
  expect(await shopPieces()).toBe(38);
  expect((await Counter.findOne({ id: 'sale_counter' })).seq).toBe(1012);
  expect((await checkStock()).issues).toEqual([]);
});

test('continues from existing sale numbers and from the old plugin counter', async () => {
  // Sales from before, without a counter document (e.g. restored without `counters`).
  await mongoose.connection.db.collection('sales').insertOne({ saleNumber: 1500, shop: world.shopA._id, items: [], total: 1, createdBy: world.owner._id, paymentMethod: 'Cash' });
  expect((await sell()).body.data.saleNumber).toBe(1501);

  // A counter left behind the data is moved forward, never backwards.
  await Counter.updateOne({ id: 'sale_counter' }, { $set: { seq: 1200 } });
  expect((await sell()).body.data.saleNumber).toBe(1502);

  // The document mongoose-sequence wrote is used as it is.
  await Counter.updateOne({ id: 'sale_counter' }, { $set: { seq: 2000 } });
  expect((await sell()).body.data.saleNumber).toBe(2001);
  expect(await Counter.countDocuments()).toBe(1);
});
