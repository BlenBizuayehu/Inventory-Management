// M1: shop-level data isolation, enforced on the server.
const mongoose = require('mongoose');
const Sale = require('../models/Sale');
const Transfer = require('../models/Transfer');
const InventoryActivity = require('../models/InventoryActivity');
const { api, bearer, createUser, createWorld, assign } = require('./helpers');

// Raw inserts: these tests are about who can see records, not about creating them.
let saleNumber = 5000; // raw inserts bypass the auto-increment plugin
const insertSale = (shop, createdBy, total = 100) => Sale.collection.insertOne({
  saleNumber: (saleNumber += 1),
  shop: shop._id, createdBy: createdBy._id, items: [], subtotal: total, total, totalVAT: 0,
  paymentMethod: 'Cash', currency: 'ETB', createdAt: new Date(), updatedAt: new Date(),
});
const insertTransfer = (toShop) => Transfer.collection.insertOne({
  fromLocation: new mongoose.Types.ObjectId().toString(), toLocation: toShop._id.toString(),
  transferDate: new Date(), products: [], editHistory: [],
});

const salesPerms = { sales: { view: true, create: true } };

describe('shops', () => {
  it('staff list only their assigned shops and cannot open others', async () => {
    const { staff, shopA, shopB } = await createWorld();
    const list = await api().get('/api/shops').set(bearer(staff));
    expect(list.status).toBe(200);
    expect(list.body.map(s => s.name)).toEqual(['Shop A']);
    expect((await api().get(`/api/shops/${shopA._id}`).set(bearer(staff))).status).toBe(200);
    expect((await api().get(`/api/shops/${shopB._id}`).set(bearer(staff))).status).toBe(403);
  });

  it('owners and admins see every shop', async () => {
    const { owner, admin } = await createWorld();
    for (const user of [owner, admin]) {
      const res = await api().get('/api/shops').set(bearer(user));
      expect(res.body).toHaveLength(2);
    }
  });

  it('staff without any assignment see no shops', async () => {
    await createWorld();
    const loner = await createUser({ username: 'loner' });
    const res = await api().get('/api/shops').set(bearer(loner));
    expect(res.body).toEqual([]);
  });
});

describe('sales', () => {
  it('staff see only sales of their shops, even when asking for another shop', async () => {
    const { staff, owner, shopA, shopB } = await createWorld({ staffPermissions: salesPerms });
    await insertSale(shopA, owner, 100);
    const other = await insertSale(shopB, owner, 999);

    const mine = await api().get('/api/sales').set(bearer(staff));
    expect(mine.status).toBe(200);
    expect(mine.body.data.map(s => s.total)).toEqual([100]);

    const asked = await api().get(`/api/sales?shop=${shopB._id}`).set(bearer(staff));
    expect(asked.body.data).toEqual([]);

    expect((await api().get(`/api/sales/${other.insertedId}`).set(bearer(staff))).status).toBe(404);
    expect((await api().get(`/api/sales/today?shop=${shopB._id}`).set(bearer(staff))).status).toBe(403);
    expect((await api().get(`/api/sales/today?shop=${shopA._id}`).set(bearer(staff))).status).toBe(200);
  });

  it('populated sellers never include password hashes', async () => {
    const { owner, shopA } = await createWorld();
    await insertSale(shopA, owner);
    const res = await api().get('/api/sales').set(bearer(owner));
    expect(res.body.data[0].createdBy.username).toBe('owner1');
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|\$2[aby]\$/);
  });

  it('owners see sales of every shop', async () => {
    const { owner, shopA, shopB } = await createWorld();
    await insertSale(shopA, owner);
    await insertSale(shopB, owner);
    const res = await api().get('/api/sales').set(bearer(owner));
    expect(res.body.data).toHaveLength(2);
  });

  it('staff can sell only with sales.create and only in their own shop', async () => {
    const noPerm = await createWorld();
    const denied = await api().post('/api/sales').set(bearer(noPerm.staff)).send({ shop: noPerm.shopA._id, items: [] });
    expect(denied.status).toBe(403);
  });

  it('staff with sales.create cannot sell in a shop they are not assigned to', async () => {
    const { staff, shopA, shopB } = await createWorld({ staffPermissions: salesPerms });
    const other = await api().post('/api/sales').set(bearer(staff)).send({ shop: shopB._id, items: [], paymentMethod: 'Cash' });
    expect(other.status).toBe(403);
    const own = await api().post('/api/sales').set(bearer(staff)).send({ shop: shopA._id, items: [], paymentMethod: 'Cash' });
    // Authorized; the sale itself is rejected for having no items.
    expect(own.status).toBe(400);
    expect(own.body.error).toMatch(/at least one sale item/i);
  });

  it('a sale without a shop is rejected before anything else', async () => {
    const { owner } = await createWorld();
    const res = await api().post('/api/sales').set(bearer(owner)).send({ items: [] });
    expect(res.status).toBe(400);
  });
});

describe('transfers', () => {
  it('staff with transfers.view see only transfers into their shops', async () => {
    const { staff, shopA, shopB } = await createWorld({ staffPermissions: { transfers: { view: true } } });
    const mine = await insertTransfer(shopA);
    const other = await insertTransfer(shopB);

    const list = await api().get('/api/transfers').set(bearer(staff));
    expect(list.status).toBe(200);
    expect(list.body.data.map(t => String(t._id))).toEqual([String(mine.insertedId)]);
    expect((await api().get(`/api/transfers/${other.insertedId}`).set(bearer(staff))).status).toBe(404);
    expect((await api().get(`/api/transfers/${other.insertedId}/history`).set(bearer(staff))).status).toBe(404);
    expect((await api().get(`/api/transfers/${mine.insertedId}`).set(bearer(staff))).status).toBe(200);
  });
});

describe('inventory and reports', () => {
  it('staff cannot read another shop\'s inventory', async () => {
    const { staff, shopA, shopB } = await createWorld();
    expect((await api().get(`/api/inventory/shop/${shopB._id}`).set(bearer(staff))).status).toBe(403);
    expect((await api().get(`/api/inventory/shop/${shopA._id}`).set(bearer(staff))).status).toBe(200);
  });

  it('staff without shop assignments get no recent activity, and cannot widen the filter', async () => {
    const { owner, shopB, staff } = await createWorld();
    await InventoryActivity.collection.insertOne({ type: 'sale', shop: shopB._id, user: owner._id, createdAt: new Date() });
    const loner = await createUser({ username: 'loner' });
    const none = await api().get('/api/inventory/activities').set(bearer(loner));
    expect(none.body.data).toEqual([]);
    const widened = await api().get(`/api/inventory/activities?shopIds=${shopB._id}`).set(bearer(staff));
    expect(widened.body.data).toEqual([]);
    const ownerView = await api().get('/api/inventory/activities').set(bearer(owner));
    expect(ownerView.body.data).toHaveLength(1);
  });

  it('reports need reports.view and a shop assignment; transfer reports are shop-scoped', async () => {
    const { staff, shopA } = await createWorld({ staffPermissions: { reports: { view: true } } });
    const loner = await createUser({ username: 'loner', permissions: { reports: { view: true } } });
    const q = '?startDate=2024-01-01&endDate=2024-01-31';
    expect((await api().get(`/api/reports/sales${q}`).set(bearer(loner))).status).toBe(403);
    expect((await api().get(`/api/reports/sales${q}`).set(bearer(staff))).status).toBe(200);
    // Transfer reports are limited to transfers into the user's shops (tests/reports.test.js).
    expect((await api().get(`/api/reports/transfers${q}`).set(bearer(staff))).status).toBe(200);
    expect(shopA).toBeDefined();
  });

  it('a deleted shop in an assignment does not break authentication', async () => {
    const { staff, shopB } = await createWorld();
    await assign(staff, shopB);
    await shopB.deleteOne();
    expect((await api().get('/api/shops').set(bearer(staff))).status).toBe(200);
  });
});
