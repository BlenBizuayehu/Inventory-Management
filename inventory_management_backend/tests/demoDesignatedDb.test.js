// Live demo on a database deliberately given over to the demo with DEMO_DATABASE_NAME (for
// example the existing "inventory" database). Runs only against the in-memory test replica set,
// on an in-memory database that happens to be called "inventory".
const mongoose = require('mongoose');
const { api } = require('./helpers');
const User = require('../models/User');
const Product = require('../models/Product');
const { isDemoDatabaseName, assertDemoDatabase } = require('../config/demo');
const { resetDemo, refusal } = require('../Services/demoResetService');
const { run } = require('../scripts/demo-reset');
const DemoRoutes = require('../routes/DemoRoutes');
const { DISABLED_MESSAGE } = require('../middleware/demoGuard');

const DB = 'inventory';
const DEMO_ENV = { DEMO_MODE: 'true', DEMO_DATABASE_NAME: DB };

const cli = async (argv, env) => {
  const lines = [];
  const code = await run({ argv, env, log: (m) => lines.push(String(m)), error: (m) => lines.push(String(m)) });
  return { code, out: lines.join('\n') };
};

describe('DEMO_DATABASE_NAME opt-in', () => {
  test('allows exactly the named database, and only that one', () => {
    expect(isDemoDatabaseName('inventory', {})).toBe(false);
    expect(isDemoDatabaseName('inventory', { DEMO_DATABASE_NAME: 'inventory' })).toBe(true);
    for (const bad of ['Inventory', 'inventory2', 'inventory_test', 'elysian-demo', '']) {
      expect(isDemoDatabaseName(bad, { DEMO_DATABASE_NAME: 'inventory' })).toBe(false);
    }
    expect(isDemoDatabaseName('inventory-demo', { DEMO_DATABASE_NAME: 'inventory' })).toBe(true);
    expect(isDemoDatabaseName('', { DEMO_DATABASE_NAME: '' })).toBe(false);
  });

  test('the server start check honours it only in demo mode', () => {
    expect(() => assertDemoDatabase('inventory', { DEMO_MODE: 'true' })).toThrow(/Refusing to start/);
    expect(() => assertDemoDatabase('inventory', DEMO_ENV)).not.toThrow();
    expect(() => assertDemoDatabase('inventory_test', DEMO_ENV)).toThrow(/Refusing to start/);
    expect(refusal({ env: { DEMO_DATABASE_NAME: DB }, dbName: DB })).toMatch(/DEMO_MODE/);
  });
});

describe('demo deployment on the designated "inventory" database', () => {
  beforeAll(async () => {
    const { hosts, replicaSet } = mongoose.connection.getClient().options;
    await mongoose.disconnect();
    await mongoose.connect(`mongodb://${hosts.map(String).join(',')}/${DB}?replicaSet=${replicaSet}`);
  });

  beforeEach(() => {
    process.env.DEMO_MODE = 'true';
    process.env.DEMO_DATABASE_NAME = DB;
  });

  afterEach(() => {
    delete process.env.DEMO_MODE;
    delete process.env.DEMO_DATABASE_NAME;
    DemoRoutes.sessionLimiter.reset();
  });

  test('without the opt-in the reset still refuses and changes nothing', async () => {
    expect(mongoose.connection.name).toBe(DB);
    await User.create({ username: 'real_owner', email: 'o@example.com', passwordHash: 'x', role: 'owner' });
    const res = await cli(['--db', DB, '--yes'], { DEMO_MODE: 'true' });
    expect(res.code).toBe(1);
    expect(res.out).toMatch(/not a dedicated demo database/);
    expect(await User.countDocuments({ username: 'real_owner' })).toBe(1);
  });

  test('with the opt-in the reset replaces the data, and one-click entry works with restrictions', async () => {
    await User.create({ username: 'real_owner', email: 'o@example.com', passwordHash: 'x', role: 'owner' });

    expect((await cli(['--db', DB], DEMO_ENV)).code).toBe(1); // still needs --yes
    const res = await cli(['--db', DB, '--yes'], DEMO_ENV);
    expect(res.code).toBe(0);
    expect(res.out).toMatch(/Demo database "inventory" reset/);

    expect(await User.exists({ username: 'real_owner' })).toBeNull();
    expect(await User.countDocuments({ isDemo: { $ne: true } })).toBe(0);
    expect(await Product.countDocuments()).toBeGreaterThan(0);

    const session = await api().post('/api/demo/session');
    expect(session.status).toBe(200);
    expect(session.body.data).toMatchObject({ username: 'demo_visitor', isDemo: true });
    const auth = { Authorization: `Bearer ${session.body.token}` };

    expect((await api().get('/api/products').set(auth)).status).toBe(200);
    const blocked = await api().post('/api/users/register').set(auth).send({ username: 'x' });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error).toBe(DISABLED_MESSAGE);
    expect((await api().put('/api/settings').set(auth).send({ vatRate: 0 })).status).toBe(403);

    // repeatable
    await resetDemo({ env: DEMO_ENV });
    expect((await api().get('/api/products').set(auth)).status).toBe(200);
  });
});
