// Index management: read-only check, explicit build with target protection, visible failures,
// no automatic index builds in production.
const mongoose = require('mongoose');
const { createShop } = require('./helpers');
const Category = require('../models/Category');
const Product = require('../models/Product');
const Store = require('../models/Store');
const InventoryStore = require('../models/InventoryStore');
const { checkIndexes, buildIndexes, problemsIn, connectOptions, reportIndexes, loadModels } = require('../Services/indexService');
const { run } = require('../scripts/db-indexes');

const cli = async (argv) => {
  const lines = [];
  const code = await run({ argv, log: (m) => lines.push(m), error: (m) => lines.push(m) });
  return { code, out: lines.join('\n') };
};
const indexNames = async () => {
  const result = {};
  for (const { name } of await mongoose.connection.db.listCollections().toArray()) {
    result[name] = (await mongoose.connection.db.collection(name).indexes()).map((i) => i.name).sort();
  }
  return result;
};

beforeAll(async () => {
  await buildIndexes(); // the state after a normal build
});

test('production never builds indexes automatically', () => {
  expect(connectOptions({ NODE_ENV: 'production' })).toEqual({ autoIndex: false });
  expect(connectOptions({ NODE_ENV: 'development' })).toEqual({ autoIndex: true });
});

test('every model is checked and a built database reports no problems', async () => {
  const names = loadModels().map((m) => m.modelName);
  expect(names).toEqual(expect.arrayContaining(['Sale', 'Counter', 'InventoryStore', 'InventoryShop', 'Product', 'Customer', 'Credit']));
  const res = await cli([]);
  expect(res.code).toBe(0);
  expect(res.out).toMatch(/Nothing was written/);
});

test('missing unique index with duplicates: check is read-only, build fails visibly, then succeeds', async () => {
  const category = await Category.create({ name: 'Oils' });
  const product = await Product.create({ name: 'Quartz', category: category._id });
  const store = await Store.create({ name: 'Main', address: 'x' });
  await InventoryStore.collection.dropIndex('product_1_store_1');
  await InventoryStore.collection.insertMany([
    { product: product._id, store: store._id, batchBreakdown: [], quantity: 0 },
    { product: product._id, store: store._id, batchBreakdown: [], quantity: 0 },
  ]);

  const before = await indexNames();
  const check = await cli([]);
  expect(check.code).toBe(1);
  expect(check.out).toMatch(/MISSING InventoryStore \{"product":1,"store":1\} \(unique\): 1 duplicate value group/);
  expect(check.out).toMatch(/stock:check/);
  expect(await indexNames()).toEqual(before); // the check wrote nothing

  const warnings = [];
  expect(await reportIndexes((m) => warnings.push(m))).toBe(1);
  expect(warnings[0]).toMatch(/WARNING: 1 database index problem/);

  const failed = await cli(['--build', '--db', mongoose.connection.name, '--yes']);
  expect(failed.code).toBe(1);
  expect(failed.out).toMatch(/FAILED InventoryStore: .*duplicate key/);

  await InventoryStore.deleteOne({ product: product._id });
  const built = await cli(['--build', '--db', mongoose.connection.name, '--yes']);
  expect(built.code).toBe(0);
  expect(problemsIn(await checkIndexes())).toBe(0);
});

test('building needs the matching database name and --yes', async () => {
  await createShop('A');
  await mongoose.model('Customer').collection.dropIndexes();
  const before = await indexNames();
  expect((await cli(['--build'])).code).toBe(1);
  expect((await cli(['--build', '--db', mongoose.connection.name])).code).toBe(1);
  const wrong = await cli(['--build', '--db', 'other_database', '--yes']);
  expect(wrong.code).toBe(1);
  expect(wrong.out).toMatch(/does not match/);
  expect(await indexNames()).toEqual(before);
  await buildIndexes();
});
