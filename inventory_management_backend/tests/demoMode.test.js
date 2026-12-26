// Live demo: demo mode, the demo session, the demo write allowlist, database isolation and
// the reset. Runs only against the in-memory test replica set.
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { api, bearer, createUser, PASSWORD } = require('./helpers');
const User = require('../models/User');
const Product = require('../models/Product');
const Sale = require('../models/Sale');
const Credit = require('../models/Credit');
const Customer = require('../models/Customer');
const InventoryShop = require('../models/InventoryShop');
const { isDemoMode, isDemoDatabaseName, assertDemoDatabase } = require('../config/demo');
const { isAllowedDemoRequest } = require('../middleware/demoGuard');
const { resetDemo, refusal } = require('../Services/demoResetService');
const { demoId, SALE_COUNT } = require('../Services/demoSeedService');
const { run } = require('../scripts/demo-reset');
const DemoRoutes = require('../routes/DemoRoutes');

const ID = '0123456789abcdef01234567';
const quiet = () => {
  const lines = [];
  return { lines, log: (m) => lines.push(String(m)), error: (m) => lines.push(String(m)) };
};
const cli = async (argv, env) => {
  const out = quiet();
  const code = await run({ argv, env, log: out.log, error: out.error });
  return { code, out: out.lines.join('\n') };
};

afterEach(() => {
  delete process.env.DEMO_MODE;
  delete process.env.DEMO_SESSION_MAX;
  DemoRoutes.sessionLimiter.reset();
});

describe('demo configuration', () => {
  test('demo mode only when DEMO_MODE is "true"', () => {
    expect(isDemoMode({})).toBe(false);
    expect(isDemoMode({ DEMO_MODE: '1' })).toBe(false);
    expect(isDemoMode({ DEMO_MODE: 'TRUE' })).toBe(true);
  });

  test('only inventory-demo* / inventory_demo* databases count as demo databases', () => {
    for (const ok of ['inventory-demo', 'inventory_demo', 'inventory-demo-2', 'inventory_demo_test']) expect(isDemoDatabaseName(ok)).toBe(true);
    for (const bad of ['elysian-demo', 'inventory', 'inventory_management', 'demo', 'demo-inventory', 'inventorydemo', 'inventory-demo.x', 'inventory_test', '', undefined]) {
      expect(isDemoDatabaseName(bad)).toBe(false);
    }
  });

  test('a demo deployment refuses to start on a non-demo database', () => {
    expect(() => assertDemoDatabase('elysian-demo', { DEMO_MODE: 'true' })).toThrow(/Refusing to start/);
    expect(() => assertDemoDatabase('inventory-demo', { DEMO_MODE: 'true' })).not.toThrow();
    expect(() => assertDemoDatabase('elysian-demo', {})).not.toThrow(); // normal deployments are unchanged
  });

  test('allowlist: reads and listed writes only', () => {
    expect(isAllowedDemoRequest('GET', '/api/users')).toBe(true);
    expect(isAllowedDemoRequest('POST', '/api/sales')).toBe(true);
    expect(isAllowedDemoRequest('POST', '/api/sales?x=1')).toBe(true);
    expect(isAllowedDemoRequest('POST', `/api/credits/${ID}/pay`)).toBe(true);
    expect(isAllowedDemoRequest('PUT', `/api/customers/${ID}`)).toBe(true);
    expect(isAllowedDemoRequest('DELETE', `/api/customers/${ID}`)).toBe(false);
    expect(isAllowedDemoRequest('PUT', `/api/invoices/${ID}`)).toBe(false);
    expect(isAllowedDemoRequest('POST', '/api/users/register')).toBe(false);
    expect(isAllowedDemoRequest('PUT', '/api/settings')).toBe(false);
    expect(isAllowedDemoRequest('POST', '/api/sales/../users/register')).toBe(false);
    expect(isAllowedDemoRequest('PATCH', '/api/sales')).toBe(false);
  });
});

describe('normal deployment (DEMO_MODE off)', () => {
  test('the demo API does not exist', async () => {
    expect((await api().post('/api/demo/session')).status).toBe(404);
    expect((await api().get('/api/demo/status')).status).toBe(404);
  });

  test('demo accounts cannot sign in and their tokens are refused', async () => {
    const demoUser = await createUser({ username: 'demo_visitor', role: 'admin' });
    await User.updateOne({ _id: demoUser._id }, { isDemo: true });
    const login = await api().post('/api/users/login').send({ username: 'demo_visitor', password: PASSWORD });
    expect(login.status).toBe(401);
    expect(login.body.token).toBeUndefined();
    expect((await api().get('/api/users/me').set(bearer(demoUser))).status).toBe(401);
    expect((await api().get('/api/products').set(bearer(demoUser))).status).toBe(401);
  });

  test('normal users are unaffected', async () => {
    const admin = await createUser({ username: 'admin1', role: 'admin' });
    const login = await api().post('/api/users/login').send({ username: 'admin1', password: PASSWORD });
    expect(login.status).toBe(200);
    expect(login.body.data.isDemo).toBe(false);
    const c = await Customer.create({ name: 'Real customer', shop: new mongoose.Types.ObjectId() });
    expect((await api().delete(`/api/customers/${c._id}`).set(bearer(admin))).status).toBe(200);
  });

  test('the reset refuses without DEMO_MODE, or on a non-demo database, and changes nothing', async () => {
    const owner = await createUser({ username: 'real_owner', role: 'owner' });
    await expect(resetDemo({ env: {} })).rejects.toThrow(/DEMO_MODE/);
    await expect(resetDemo({ env: { DEMO_MODE: 'true' } })).rejects.toThrow(/not a dedicated demo database/);
    expect(refusal({ env: { DEMO_MODE: 'true' }, dbName: 'elysian-demo' })).toMatch(/not a dedicated demo database/);
    const res = await cli(['--db', mongoose.connection.name, '--yes'], { DEMO_MODE: 'true' });
    expect(res.code).toBe(1);
    expect(res.out).toMatch(/refused/);
    expect(await User.countDocuments()).toBe(1);
    expect(await User.exists({ _id: owner._id })).toBeTruthy();
  });
});

describe('demo deployment (DEMO_MODE=true, dedicated demo database)', () => {
  const DEMO_DB = 'inventory_demo_test';
  const OTHER_DB = 'inventory_test';
  let realDb;

  beforeAll(async () => {
    const client = mongoose.connection.getClient();
    const { hosts, replicaSet } = client.options;
    const uri = `mongodb://${hosts.map(String).join(',')}/${DEMO_DB}?replicaSet=${replicaSet}`;
    await mongoose.disconnect();
    await mongoose.connect(uri);
    realDb = mongoose.connection.getClient().db(OTHER_DB);
  });

  beforeEach(() => {
    process.env.DEMO_MODE = 'true';
  });

  afterAll(async () => {
    await realDb.collection('users').deleteMany({ username: 'real_marker' });
  });

  const enter = async () => {
    const res = await api().post('/api/demo/session');
    expect(res.status).toBe(200);
    return { Authorization: `Bearer ${res.body.token}` };
  };

  test('the session endpoint needs a reset first', async () => {
    expect(mongoose.connection.name).toBe(DEMO_DB);
    const res = await api().post('/api/demo/session');
    expect(res.status).toBe(503);
  });

  test('reset rebuilds the demo database only, and can be repeated', async () => {
    // Real data in another database on the same server.
    await realDb.collection('users').insertOne({ username: 'real_marker', email: 'm@example.test', passwordHash: 'x', role: 'owner' });
    await Customer.create({ name: 'Left over from yesterday', shop: new mongoose.Types.ObjectId() });

    const cliRefused = await cli(['--yes'], { DEMO_MODE: 'true' });
    expect(cliRefused.code).toBe(1);
    const first = await cli(['--db', DEMO_DB, '--yes'], { DEMO_MODE: 'true' });
    expect(first.code).toBe(0);
    expect(first.out).toMatch(/reset/);
    expect(first.out).not.toMatch(/mongodb:\/\//);

    expect(await Customer.exists({ name: 'Left over from yesterday' })).toBeNull();
    expect(await Product.countDocuments()).toBeGreaterThan(0);
    expect(await Sale.countDocuments()).toBe(SALE_COUNT);
    const users = await User.find().lean();
    expect(users.map((u) => u.username).sort()).toEqual(['demo_owner', 'demo_visitor']);
    expect(users.every((u) => u.isDemo === true)).toBe(true);
    expect(users.find((u) => u.username === 'demo_visitor').role).toBe('admin');

    // Visitors' edits disappear on the next reset; the visitor id stays the same.
    await Customer.create({ name: 'Added by a visitor', shop: demoId('shop:a') });
    const second = await resetDemo({ env: { DEMO_MODE: 'true' } });
    expect(second.database).toBe(DEMO_DB);
    expect(await Customer.exists({ name: 'Added by a visitor' })).toBeNull();
    expect(await Sale.countDocuments()).toBe(SALE_COUNT);
    expect(String((await User.findOne({ username: 'demo_visitor' }))._id)).toBe(String(demoId('user:demo-visitor')));

    // The other database was never touched.
    expect(await realDb.collection('users').countDocuments({ username: 'real_marker' })).toBe(1);
  });

  describe('with a freshly reset demo', () => {
    beforeEach(async () => {
      await resetDemo({ env: { DEMO_MODE: 'true' } });
    });

    test('passwordless entry gives a working demo session; password sign-in is off', async () => {
      const auth = await enter();
      const me = await api().get('/api/users/me').set(auth);
      expect(me.status).toBe(200);
      expect(me.body.data || me.body.user || me.body).toBeTruthy();
      const res = await api().post('/api/demo/session');
      expect(res.body.data.passwordHash).toBeUndefined();
      expect(res.body.data).toMatchObject({ username: 'demo_visitor', isDemo: true, role: 'admin' });

      const login = await api().post('/api/users/login').send({ username: 'demo_owner', password: 'anything' });
      expect(login.status).toBe(403);
      expect(login.body.token).toBeUndefined();
    });

    test('non-demo users are refused by the demo deployment', async () => {
      const intruder = await createUser({ username: 'someone', role: 'owner' });
      expect((await api().get('/api/products').set(bearer(intruder))).status).toBe(401);
      // A token for the demo owner (which nobody is issued) would still be limited by the guard.
      const owner = await User.findOne({ username: 'demo_owner' });
      const ownerAuth = { Authorization: `Bearer ${jwt.sign({ id: owner._id, role: 'owner' }, process.env.JWT_SECRET)}` };
      expect((await api().post('/api/users/register').set(ownerAuth).send({ username: 'x' })).status).toBe(403);
      expect((await api().put('/api/settings').set(ownerAuth).send({ vatRate: 0 })).status).toBe(403);
    });

    test('visitors can browse every main area', async () => {
      const auth = await enter();
      const paths = [
        '/api/products', '/api/inventory/stats', '/api/inventory/activities', `/api/inventory/shop/${demoId('shop:a')}`,
        `/api/inventory/store/${demoId('store:main')}`, '/api/invoices', '/api/sales', '/api/customers', '/api/transfers',
        '/api/credits', '/api/shops', '/api/stores', '/api/suppliers', '/api/reports/types',
      ];
      for (const path of paths) {
        const res = await api().get(path).set(auth);
        expect([path, res.status]).toEqual([path, 200]);
      }
    });

    test('allowed writes work and stay in the demo database', async () => {
      const auth = await enter();
      const shopA = demoId('shop:a');
      const customer = await api().post('/api/customers').set(auth).send({ name: 'Visitor Garage', phone: '0911000000', shop: shopA });
      expect(customer.status).toBe(201);
      const renamed = await api().put(`/api/customers/${customer.body.data._id}`).set(auth).send({ name: 'Visitor Garage 2' });
      expect(renamed.status).toBe(200);

      const stocked = await InventoryShop.findOne({ shop: shopA, totalQuantity: { $gt: 2 } }).lean();
      const sale = await api().post('/api/sales').set(auth).send({ shop: shopA, paymentMethod: 'Cash', items: [{ product: stocked.product, pieces: 1 }] });
      expect(sale.status).toBe(201);
      expect(await Sale.countDocuments()).toBe(SALE_COUNT + 1);

      const credit = await Credit.findOne({ status: 'Outstanding' }).lean();
      expect(credit).toBeTruthy();
      const pay = await api().post(`/api/credits/${credit._id}/pay`).set(auth).send({ amount: 1, method: 'Cash' });
      expect(pay.status).toBe(200);
      expect(await realDb.collection('customers').countDocuments({ name: /Visitor Garage/ })).toBe(0);
    });

    test('restricted operations are refused through the API, whatever the frontend shows', async () => {
      const auth = await enter();
      const customer = await Customer.findOne().lean();
      const sale = await Sale.findOne().lean();
      const product = await Product.findOne().lean();
      const visitor = await User.findOne({ username: 'demo_visitor' }).lean();
      const attempts = [
        ['delete', `/api/customers/${customer._id}`],
        ['delete', `/api/invoices/${ID}`],
        ['put', `/api/invoices/${ID}`],
        ['put', `/api/transfers/${ID}`],
        ['delete', `/api/transfers/${ID}`],
        ['post', '/api/users/register'],
        ['put', `/api/users/${visitor._id}`],
        ['delete', `/api/users/${visitor._id}`],
        ['put', '/api/users/me'],
        ['put', '/api/users/me/change-password'],
        ['post', '/api/users/me/upload-image'],
        ['put', '/api/settings'],
        ['post', '/api/products'],
        ['put', `/api/products/${product._id}`],
        ['delete', `/api/products/${product._id}`],
        ['post', '/api/categories'],
        ['post', '/api/shops'],
        ['delete', `/api/shops/${demoId('shop:a')}`],
        ['post', '/api/stores'],
        ['post', '/api/user-shops'],
        ['delete', `/api/suppliers/${ID}`],
        ['patch', `/api/sales/${sale._id}`],
      ];
      for (const [method, path] of attempts) {
        const res = await api()[method](path).set(auth).send({ username: 'x', role: 'owner', vatRate: 0, name: 'x' });
        expect([method, path, res.status]).toEqual([method, path, 403]);
        expect(res.body.error).toMatch(/disabled in the live demo/);
      }
      // User management stays closed for reads too (admin role has no userManagement.view).
      expect((await api().get('/api/users').set(auth)).status).toBe(403);
      // Nothing changed.
      expect(await Customer.exists({ _id: customer._id })).toBeTruthy();
      expect(await Product.exists({ _id: product._id })).toBeTruthy();
      expect(await User.countDocuments()).toBe(2);
      expect((await User.findById(visitor._id).lean()).role).toBe('admin');
    });

    test('demo sessions are rate limited per address', async () => {
      process.env.DEMO_SESSION_MAX = '2';
      expect((await api().post('/api/demo/session')).status).toBe(200);
      expect((await api().post('/api/demo/session')).status).toBe(200);
      const third = await api().post('/api/demo/session');
      expect(third.status).toBe(429);
      expect(third.body.token).toBeUndefined();
    });
  });
});
