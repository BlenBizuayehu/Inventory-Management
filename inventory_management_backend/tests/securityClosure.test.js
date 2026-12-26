// M1.1: remaining security closure.
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const User = require('../models/User');
const InventoryShop = require('../models/InventoryShop');
const InventoryActivity = require('../models/InventoryActivity');
const InvoiceItem = require('../models/InvoiceItem');
const Product = require('../models/Product');
const Category = require('../models/Category');
const Store = require('../models/Store');
const { api, bearer, createUser, createWorld } = require('./helpers');

describe('User password hashing', () => {
  it('hashes a plain password set through the model and never stores it', async () => {
    const user = new User({ username: 'hashme', email: 'h@example.test', passwordHash: 'placeholder', role: 'staff' });
    user.password = 'Plain-text-pass-1';
    await user.save();
    const stored = await User.findById(user._id).lean();
    expect(stored.password).toBeUndefined();
    expect(stored.passwordHash).not.toBe('Plain-text-pass-1');
    expect(await bcrypt.compare('Plain-text-pass-1', stored.passwordHash)).toBe(true);
  });

  it('does not re-hash an existing hash on unrelated saves', async () => {
    const user = await createUser({ username: 'stable' });
    const { passwordHash } = await User.findById(user._id).lean();
    const doc = await User.findById(user._id);
    doc.email = 'changed@example.test';
    await doc.save();
    expect((await User.findById(user._id).lean()).passwordHash).toBe(passwordHash);
  });

  it('rejects a short plain password', async () => {
    const user = new User({ username: 'short', email: 's@example.test', passwordHash: 'x' });
    user.password = 'short';
    await expect(user.save()).rejects.toThrow(/at least 8/);
  });

  it('password changes through the API keep working and use a fresh hash', async () => {
    const user = await createUser({ username: 'changer' });
    const res = await api().put('/api/users/me/change-password').set(bearer(user))
      .send({ currentPassword: 'Correct-Horse-9', newPassword: 'Brand-new-pass-2', confirmPassword: 'Brand-new-pass-2' });
    expect(res.status).toBe(200);
    const login = await api().post('/api/users/login').send({ username: 'changer', password: 'Brand-new-pass-2' });
    expect(login.status).toBe(200);
  });
});

describe('admin accounts', () => {
  const perms = { userManagement: { view: true, editOthers: true, deleteOthers: true } };

  it('an admin cannot edit or delete another admin without manageAdmins', async () => {
    await createUser({ username: 'own', role: 'owner' });
    const admin = await createUser({ username: 'adm1', role: 'admin', permissions: perms });
    const other = await createUser({ username: 'adm2', role: 'admin' });
    expect((await api().put(`/api/users/${other._id}`).set(bearer(admin)).send({ email: 'x@example.test' })).status).toBe(403);
    expect((await api().delete(`/api/users/${other._id}`).set(bearer(admin))).status).toBe(403);
    expect((await User.findById(other._id)).email).toBe('adm2@example.test');
  });

  it('manageAdmins grants it explicitly; staff remain manageable with editOthers', async () => {
    const admin = await createUser({ username: 'adm1', role: 'admin', permissions: { userManagement: { ...perms.userManagement, manageAdmins: true } } });
    const other = await createUser({ username: 'adm2', role: 'admin' });
    const staff = await createUser({ username: 'stf' });
    expect((await api().put(`/api/users/${other._id}`).set(bearer(admin)).send({ email: 'ok@example.test' })).status).toBe(200);
    const plain = await createUser({ username: 'adm3', role: 'admin', permissions: perms });
    expect((await api().put(`/api/users/${staff._id}`).set(bearer(plain)).send({ email: 's2@example.test' })).status).toBe(200);
  });

  it('the owner can still manage admins', async () => {
    const owner = await createUser({ username: 'own', role: 'owner' });
    const admin = await createUser({ username: 'adm', role: 'admin' });
    expect((await api().put(`/api/users/${admin._id}`).set(bearer(owner)).send({ email: 'o@example.test' })).status).toBe(200);
    expect((await api().delete(`/api/users/${admin._id}`).set(bearer(owner))).status).toBe(200);
  });
});

describe('stores and transfer locations', () => {
  it('staff without store-related permissions cannot list stores; with them they can', async () => {
    const { staff } = await createWorld();
    expect((await api().get('/api/stores').set(bearer(staff))).status).toBe(403);
    const placer = await createUser({ username: 'placer', permissions: { inventoryManagement: { edit: true } } });
    expect((await api().get('/api/stores').set(bearer(placer))).status).toBe(200);
  });

  it('transfer locations show staff only their own shops', async () => {
    const { shopA } = await createWorld();
    const viewer = await createUser({ username: 'viewer', permissions: { transfers: { view: true } } });
    const { assign } = require('./helpers');
    await assign(viewer, shopA);
    await Store.create({ name: 'Main store', address: 'Depot road' });
    const res = await api().get('/api/transfers/locations').set(bearer(viewer));
    expect(res.status).toBe(200);
    expect(res.body.data.shops.map(s => s.name)).toEqual(['Shop A']);
    expect(res.body.data.stores).toHaveLength(1);
  });
});

describe('product movement report', () => {
  it('staff see only movements of their own shops, not warehouse activity', async () => {
    const { owner, shopA, shopB } = await createWorld();
    const reporter = await createUser({ username: 'rep', permissions: { reports: { view: true } } });
    const { assign } = require('./helpers');
    await assign(reporter, shopA);
    const store = await Store.create({ name: 'Main store', address: 'Depot road' });
    const now = new Date();
    await InventoryActivity.collection.insertMany([
      { type: 'sale', shop: shopA._id, user: owner._id, createdAt: now, date: now, packs: 1, packSize: 1 },
      { type: 'sale', shop: shopB._id, user: owner._id, createdAt: now, date: now, packs: 1, packSize: 1 },
      { type: 'placement', store: store._id, user: owner._id, createdAt: now, date: now, packs: 1, packSize: 1 },
    ]);
    const day = now.toISOString().slice(0, 10);
    const res = await api().get(`/api/reports/product-movement?startDate=${day}&endDate=${day}`).set(bearer(reporter));
    expect(res.status).toBe(200);
    const text = JSON.stringify(res.body);
    expect(text).not.toContain(String(shopB._id));
    expect(text).not.toContain(String(store._id));
  });
});

describe('sale batches lookup', () => {
  it('lists the batches available in the shop with their prices, read only', async () => {
    const { owner, shopA } = await createWorld();
    const category = await Category.create({ name: 'Engine oil' });
    const product = await Product.create({ name: 'Quartz 9000 5W-40 1L', category: category._id, unit: 'piece', currentSellPrice: 950 });
    await InventoryShop.create({
      product: product._id, shop: shopA._id,
      batchBreakdown: [{ batchNumber: 'B-1', packs: 2, pieces: 3, packSize: 12 }, { batchNumber: 'B-2', packs: 0, pieces: 0, packSize: 12 }],
    });
    await InvoiceItem.collection.insertOne({ product: product._id, batchNumber: 'B-1', buyPrice: 700, invoice: new mongoose.Types.ObjectId() });

    const res = await api().get(`/api/sales/batches/${product._id}?shop=${shopA._id}`).set(bearer(owner));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([{ batchId: 'B-1', batchNumber: 'B-1', currentPrice: 950, buyPrice: 700, availableQuantity: 27 }]);
    const after = await InventoryShop.findOne({ product: product._id }).lean();
    expect(after.totalQuantity).toBe(27); // unchanged
  });

  it('refuses another shop', async () => {
    const { staff, shopB } = await createWorld({ staffPermissions: { sales: { view: true } } });
    const res = await api().get(`/api/sales/batches/${new mongoose.Types.ObjectId()}?shop=${shopB._id}`).set(bearer(staff));
    expect(res.status).toBe(403);
  });
});
