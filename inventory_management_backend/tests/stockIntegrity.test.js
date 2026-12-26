// M2: stock integrity across invoice -> placement -> transfer -> sale.
const mongoose = require('mongoose');
const { api, bearer, createWorld } = require('./helpers');
const Category = require('../models/Category');
const Product = require('../models/Product');
const Supplier = require('../models/Supplier');
const Store = require('../models/Store');
const Shop = require('../models/Shop');
const Invoice = require('../models/Invoice');
const InvoiceItem = require('../models/InvoiceItem');
const InventoryStore = require('../models/InventoryStore');
const InventoryShop = require('../models/InventoryShop');
const InventoryActivity = require('../models/InventoryActivity');
const Transfer = require('../models/Transfer');
const Sale = require('../models/Sale');
const { checkStock, repairStock } = require('../scripts/repair-stock');

let world;
let product;
let store;
let supplier;

const storeQty = async () => (await InventoryStore.findOne({ product: product._id, store: store._id }))?.quantity ?? 0;
const shopQty = async (shop = world.shopA) => (await InventoryShop.findOne({ product: product._id, shop: shop._id }))?.totalQuantity ?? 0;

// Invoice for 10 packs of 12 = 120 pieces.
const createInvoice = async (number = 'INV-1', quantityBought = 10) => {
  const res = await api().post('/api/invoices').set(bearer(world.owner)).send({
    supplier: supplier._id, invoiceNumber: number, invoiceDate: '2026-01-05',
    items: [{ product: product._id, buyPrice: 50, quantityBought, unitMode: 'pack', piecesPerPack: 12 }],
  });
  expect(res.status).toBe(201);
  return { invoice: res.body.data.invoice, item: res.body.data.items[0] };
};

const place = (invoice, item, packs, pieces = 0, extra = {}) => api().post('/api/batches/placements').set(bearer(world.owner)).send({
  invoiceId: invoice._id,
  placements: [{ invoiceItem: item._id, product: product._id, store: store._id, batchNumber: item.batchNumber, packs, pieces, packSize: 12, ...extra }],
});

const transfer = (packs, pieces = 0, shop = world.shopA) => api().post('/api/transfers').set(bearer(world.owner)).send({
  fromLocation: store._id, toLocation: shop._id, products: [{ product: product._id, packs, pieces }],
});

const sell = (packs, pieces = 0, user = world.owner, extraItems = []) => api().post('/api/sales').set(bearer(user)).send({
  shop: world.shopA._id, paymentMethod: 'Cash',
  items: [{ product: product._id, packs, pieces, unitPrice: 10 }, ...extraItems],
});

beforeEach(async () => {
  world = await createWorld({ staffPermissions: { sales: { create: true } } });
  const category = await Category.create({ name: 'Lubricants' });
  product = await Product.create({ name: 'Engine Oil 1L', category: category._id, unit: 'piece', piecesPerPack: 12, currentSellPrice: 10 });
  supplier = await Supplier.create({ name: 'Supplier One' });
  store = await Store.create({ name: 'Main Store', address: 'Depot road' });
});

const expectConsistent = async () => {
  const report = await checkStock();
  expect(report.issues).toEqual([]);
};

describe('full chain', () => {
  test('invoice -> placement -> transfer -> sale keeps totals equal to batches', async () => {
    const { invoice, item } = await createInvoice();
    expect((await place(invoice, item, 4, 6)).status).toBe(201); // 54 pieces
    expect(await storeQty()).toBe(54);
    expect((await InvoiceItem.findById(item._id)).quantityRemaining).toBe(66);

    const t = await transfer(2, 3); // 27 pieces
    expect(t.status).toBe(201);
    expect(t.body.data.products[0].allocations).toEqual([{ batchNumber: item.batchNumber, packSize: 12, pieces: 27 }]);
    expect(await storeQty()).toBe(27);
    expect(await shopQty()).toBe(27);

    const s = await sell(1, 2, world.staff); // 14 pieces
    expect(s.status).toBe(201);
    expect(await shopQty()).toBe(13);
    const shopDoc = await InventoryShop.findOne({ product: product._id, shop: world.shopA._id });
    expect(shopDoc.batchBreakdown.map((b) => [b.packs, b.pieces])).toEqual([[1, 1]]);
    await expectConsistent();
  });
});

describe('placement', () => {
  test('cannot place more than was bought, across requests', async () => {
    const { invoice, item } = await createInvoice();
    expect((await place(invoice, item, 9)).status).toBe(201);
    const over = await place(invoice, item, 1, 1);
    expect(over.status).toBe(409);
    expect(over.body.error).toMatch(/only 12 remain/);
    expect(await storeQty()).toBe(108);
    expect((await place(invoice, item, 1)).status).toBe(201);
    expect((await InvoiceItem.findById(item._id)).quantityRemaining).toBe(0);
  });

  test('cannot over-place by splitting one request into several lines', async () => {
    const { invoice, item } = await createInvoice();
    const line = { invoiceItem: item._id, product: product._id, store: store._id, batchNumber: item.batchNumber, packs: 6, pieces: 0, packSize: 12 };
    const res = await api().post('/api/batches/placements').set(bearer(world.owner)).send({ invoiceId: invoice._id, placements: [line, line] });
    expect(res.status).toBe(409);
    expect(await storeQty()).toBe(0);
  });

  test('rejects bad quantities, pack sizes, stores and items', async () => {
    const { invoice, item } = await createInvoice();
    expect((await place(invoice, item, -1)).status).toBe(400);
    expect((await place(invoice, item, 1.5)).status).toBe(400);
    expect((await place(invoice, item, 0, 12)).status).toBe(400);
    expect((await place(invoice, item, 1, 0, { packSize: 6 })).status).toBe(400);
    expect((await place(invoice, item, 1, 0, { store: new mongoose.Types.ObjectId() })).status).toBe(400);
    expect((await place(invoice, item, 1, 0, { product: new mongoose.Types.ObjectId() })).status).toBe(400);
    const other = await createInvoice('INV-2');
    expect((await place(invoice, other.item, 1)).status).toBe(400);
    expect(await storeQty()).toBe(0);
  });

  test('piece-mode invoice lines are counted in pieces', async () => {
    const res = await api().post('/api/invoices').set(bearer(world.owner)).send({
      supplier: supplier._id, invoiceNumber: 'INV-P', invoiceDate: '2026-01-05',
      items: [{ product: product._id, buyPrice: 5, quantityBought: 30, unitMode: 'piece', piecesPerPack: 12 }],
    });
    const { invoice, items: [item] } = res.body.data;
    expect((await place(invoice, item, 3)).status).toBe(409); // 36 > 30
    expect((await place(invoice, item, 2, 6)).status).toBe(201); // 30
  });
});

describe('transfers', () => {
  test('insufficient store stock is refused and nothing changes', async () => {
    const { invoice, item } = await createInvoice();
    await place(invoice, item, 1);
    const res = await transfer(2);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/Insufficient stock/);
    expect(await storeQty()).toBe(12);
    expect(await shopQty()).toBe(0);
    expect(await Transfer.countDocuments()).toBe(0);
  });

  test('delete returns the stock to the store batches', async () => {
    const { invoice, item } = await createInvoice();
    await place(invoice, item, 5);
    const t = await transfer(2);
    const del = await api().delete(`/api/transfers/${t.body.data._id}`).set(bearer(world.owner));
    expect(del.status).toBe(200);
    expect(await storeQty()).toBe(60);
    expect(await shopQty()).toBe(0);
    const doc = await InventoryStore.findOne({ store: store._id });
    expect(doc.batchBreakdown.map((b) => [b.batchNumber, b.packs, b.pieces])).toEqual([[item.batchNumber, 5, 0]]);
    expect(await InventoryActivity.countDocuments({ transfer: t.body.data._id })).toBe(0);
    await expectConsistent();
  });

  test('edit reverses the old movement then applies the new one', async () => {
    const { invoice, item } = await createInvoice();
    await place(invoice, item, 5);
    const t = await transfer(2);
    const res = await api().put(`/api/transfers/${t.body.data._id}`).set(bearer(world.owner)).send({
      fromLocation: store._id, toLocation: world.shopB._id, products: [{ product: product._id, packs: 3, pieces: 4 }],
    });
    expect(res.status).toBe(200);
    expect(await storeQty()).toBe(20);
    expect(await shopQty(world.shopA)).toBe(0);
    expect(await shopQty(world.shopB)).toBe(40);
    expect(res.body.data.editHistory).toHaveLength(1);
    expect(await InventoryActivity.countDocuments({ transfer: t.body.data._id })).toBe(2);
    await expectConsistent();
  });

  test('edit that needs more stock than exists is rolled back entirely', async () => {
    const { invoice, item } = await createInvoice();
    await place(invoice, item, 3);
    const t = await transfer(2);
    const res = await api().put(`/api/transfers/${t.body.data._id}`).set(bearer(world.owner)).send({
      fromLocation: store._id, toLocation: world.shopA._id, products: [{ product: product._id, packs: 4 }],
    });
    expect(res.status).toBe(409);
    expect(await storeQty()).toBe(12);
    expect(await shopQty()).toBe(24);
  });

  test('cannot reverse a transfer whose stock was already sold', async () => {
    const { invoice, item } = await createInvoice();
    await place(invoice, item, 2);
    const t = await transfer(2);
    await sell(1);
    const del = await api().delete(`/api/transfers/${t.body.data._id}`).set(bearer(world.owner));
    expect(del.status).toBe(409);
    expect(await shopQty()).toBe(12);
    expect(await Transfer.countDocuments()).toBe(1);
  });

  test('transfers recorded before batch tracking are not reversed', async () => {
    const legacy = await Transfer.create({
      fromLocation: String(store._id), toLocation: String(world.shopA._id),
      products: [{ product: product._id, packs: 1, pieces: 0, piecesPerPack: 12 }],
    });
    const del = await api().delete(`/api/transfers/${legacy._id}`).set(bearer(world.owner));
    expect(del.status).toBe(409);
    expect(del.body.error).toMatch(/before batch tracking/);
    expect(await Transfer.countDocuments()).toBe(1);
  });

  test('rejects unknown locations and products', async () => {
    const bad = await api().post('/api/transfers').set(bearer(world.owner)).send({
      fromLocation: world.shopA._id, toLocation: world.shopA._id, products: [{ product: product._id, packs: 1 }],
    });
    expect(bad.status).toBe(400);
  });
});

describe('sales', () => {
  test('insufficient shop stock is refused', async () => {
    const res = await sell(1);
    expect(res.status).toBe(409);
    expect(await Sale.countDocuments()).toBe(0);
  });

  test('a failing line rolls back the whole sale', async () => {
    const { invoice, item } = await createInvoice();
    await place(invoice, item, 2);
    await transfer(2);
    const other = await Product.create({ name: 'Grease', category: product.category, piecesPerPack: 1, currentSellPrice: 5 });
    const res = await sell(1, 0, world.owner, [{ product: other._id, packs: 1, unitPrice: 5 }]);
    expect(res.status).toBe(409);
    expect(await shopQty()).toBe(24);
    expect(await Sale.countDocuments()).toBe(0);
    expect(await InventoryActivity.countDocuments({ type: 'sale' })).toBe(0);
  });

  test('legacy shop stock without batch numbers can still be sold', async () => {
    await mongoose.connection.db.collection('inventoryshops').insertOne({
      product: product._id, shop: world.shopA._id, totalQuantity: 30,
      batchBreakdown: [{ packs: 1, pieces: 18, packSize: 12 }],
    });
    expect((await checkStock()).issues.map((i) => i.type)).toEqual(expect.arrayContaining(['missing-batch-number', 'pieces-overflow']));
    const res = await sell(0, 5);
    expect(res.status).toBe(201);
    const doc = await InventoryShop.findOne({ product: product._id, shop: world.shopA._id });
    expect(doc.totalQuantity).toBe(25);
    expect(doc.batchBreakdown.map((b) => [b.batchNumber, b.packs, b.pieces])).toEqual([['UNTRACKED', 2, 1]]);
  });

  test('concurrent sales never oversell', async () => {
    const { invoice, item } = await createInvoice();
    await place(invoice, item, 1);
    await transfer(1); // 12 pieces in shop
    const results = await Promise.all(Array.from({ length: 6 }, () => sell(0, 5)));
    const ok = results.filter((r) => r.status === 201).length;
    expect(ok).toBe(2); // 2 x 5 = 10 <= 12; a third would need 15
    expect(results.filter((r) => r.status === 409).length).toBe(4);
    expect(await shopQty()).toBe(2);
    expect(await Sale.countDocuments()).toBe(2);
    await expectConsistent();
  });
});

describe('invoice protection', () => {
  test('an invoice with placed stock cannot be deleted', async () => {
    const { invoice, item } = await createInvoice();
    await place(invoice, item, 1);
    const res = await api().delete(`/api/invoices/${invoice._id}`).set(bearer(world.owner));
    expect(res.status).toBe(409);
    expect(await Invoice.countDocuments()).toBe(1);
    expect(await InvoiceItem.countDocuments()).toBe(1);
  });

  test('an unplaced invoice is deleted with its lines', async () => {
    const { invoice } = await createInvoice();
    const res = await api().delete(`/api/invoices/${invoice._id}`).set(bearer(world.owner));
    expect(res.status).toBe(200);
    expect(await InvoiceItem.countDocuments()).toBe(0);
  });

  test('edits keep placed stock: no lowering below placed, remaining recomputed', async () => {
    const { invoice, item } = await createInvoice();
    await place(invoice, item, 4);
    const base = { supplier: supplier._id, invoiceNumber: 'INV-1', invoiceDate: '2026-01-06' };
    const low = await api().put(`/api/invoices/${invoice._id}`).set(bearer(world.owner))
      .send({ ...base, items: [{ product: product._id, buyPrice: 50, quantityBought: 3, unitMode: 'pack', piecesPerPack: 12 }] });
    expect(low.status).toBe(409);
    const ok = await api().put(`/api/invoices/${invoice._id}`).set(bearer(world.owner))
      .send({ ...base, items: [{ product: product._id, buyPrice: 55, quantityBought: 6, unitMode: 'pack', piecesPerPack: 12 }] });
    expect(ok.status).toBe(200);
    const updated = await InvoiceItem.findById(item._id);
    expect(updated.quantityRemaining).toBe(24);
    expect(updated.buyPrice).toBe(55);
    const other = await Product.create({ name: 'Coolant', category: product.category });
    const removed = await api().put(`/api/invoices/${invoice._id}`).set(bearer(world.owner))
      .send({ ...base, items: [{ product: other._id, buyPrice: 5, quantityBought: 1 }] });
    expect(removed.status).toBe(409);
    expect(await storeQty()).toBe(48);
  });
});

describe('referenced records cannot be deleted', () => {
  test('product, category, store, shop and supplier in use are refused', async () => {
    const { invoice, item } = await createInvoice();
    await place(invoice, item, 1);
    await transfer(1);
    const h = bearer(world.owner);
    expect((await api().delete(`/api/products/${product._id}`).set(h)).status).toBe(409);
    expect((await api().delete(`/api/categories/${product.category}`).set(h)).status).toBe(409);
    expect((await api().delete(`/api/stores/${store._id}`).set(h)).status).toBe(409);
    expect((await api().delete(`/api/shops/${world.shopA._id}`).set(h)).status).toBe(409);
    expect((await api().delete(`/api/suppliers/${supplier._id}`).set(h)).status).toBe(409);
    expect(await Product.countDocuments()).toBe(1);
    expect(await Store.countDocuments()).toBe(1);
    expect(await Shop.countDocuments()).toBe(2);
  });

  test('unused records can still be deleted', async () => {
    const h = bearer(world.owner);
    const spare = await Store.create({ name: 'Spare', address: 'x' });
    expect((await api().delete(`/api/stores/${spare._id}`).set(h)).status).toBe(200);
    expect((await api().delete(`/api/shops/${world.shopB._id}`).set(h)).status).toBe(200);
    expect((await api().delete(`/api/suppliers/${supplier._id}`).set(h)).status).toBe(200);
  });
});

describe('stock check script', () => {
  test('check is read-only and repair fixes only totals and carry-over', async () => {
    const { invoice, item } = await createInvoice();
    await place(invoice, item, 2);
    const coll = mongoose.connection.db.collection('inventorystores');
    await coll.updateOne({}, { $set: { quantity: 999, 'batchBreakdown.0.pieces': 13, 'batchBreakdown.0.packs': 1 } });

    const before = await coll.findOne({});
    const report = await checkStock();
    expect(report.issues.map((i) => i.type).sort()).toEqual(['pieces-overflow', 'total-mismatch']);
    expect(await coll.findOne({})).toEqual(before); // nothing written

    expect(await repairStock()).toBe(1);
    const fixed = await coll.findOne({});
    expect(fixed.quantity).toBe(25);
    expect([fixed.batchBreakdown[0].packs, fixed.batchBreakdown[0].pieces]).toEqual([2, 1]);
    expect((await checkStock()).issues).toEqual([]);
  });

  test('duplicates and negative values are reported, never changed', async () => {
    const coll = mongoose.connection.db.collection('inventoryshops');
    await coll.insertOne({ product: product._id, shop: world.shopA._id, totalQuantity: -3, batchBreakdown: [{ batchNumber: 'X', packs: -1, pieces: 0, packSize: 1 }] });
    const report = await checkStock();
    expect(report.issues.map((i) => i.type)).toEqual(expect.arrayContaining(['invalid-batch-quantity', 'invalid-total']));
    expect(report.fixes).toEqual([]);
    expect(await repairStock()).toBe(0);
  });
});
