// M1: route authorization. Previously public write routes now require a login and the
// right role or explicit permission. Staff never get access without a permission flag.
const { api, bearer, createUser, createWorld, objectId } = require('./helpers');

const id = objectId();

// [method, path, permission a staff member needs]
const PROTECTED = [
  ['post', '/api/categories', 'categories.add'],
  ['put', `/api/categories/${id}`, 'categories.edit'],
  ['delete', `/api/categories/${id}`, 'categories.delete'],
  ['post', '/api/suppliers', 'suppliers.add'],
  ['put', `/api/suppliers/${id}`, 'suppliers.edit'],
  ['delete', `/api/suppliers/${id}`, 'suppliers.delete'],
  ['get', '/api/suppliers', 'suppliers.view'],
  ['post', '/api/shops', 'shops.add'],
  ['put', `/api/shops/${id}`, 'shops.edit'],
  ['delete', `/api/shops/${id}`, 'shops.delete'],
  ['post', '/api/invoices', 'purchases.create'],
  ['get', '/api/invoices', 'purchases.view'],
  ['get', `/api/invoices/${id}`, 'purchases.view'],
  ['put', `/api/invoices/${id}`, 'purchases.edit'],
  ['delete', `/api/invoices/${id}`, 'purchases.delete'],
  ['get', `/api/invoices/product/${id}`, 'purchases.view'],
  ['get', '/api/batches', 'inventoryManagement.view'],
  ['get', `/api/batches/${id}/locations`, 'inventoryManagement.view'],
  ['post', '/api/batches/placements', 'inventoryManagement.edit'],
  ['put', '/api/settings', 'settings.edit'],
  ['post', '/api/sales', 'sales.create'],
  ['get', '/api/sales', 'sales.view'],
  ['get', '/api/transfers', 'transfers.view'],
  ['get', '/api/reports/sales?startDate=2024-01-01&endDate=2024-01-31', 'reports.view'],
  ['get', '/api/stores', 'inventoryManagement.view'],
  ['get', `/api/stores/${id}`, 'inventoryManagement.view'],
  ['get', '/api/transfers/locations', 'transfers.view'],
  ['get', '/api/credits', 'sales.view'],
  ['post', `/api/credits/${id}/pay`, 'sales.edit'],
  ['get', '/api/customers', 'sales.view'],
  ['post', '/api/customers', 'sales.create'],
  ['get', `/api/customers/${id}`, 'sales.view'],
  ['put', `/api/customers/${id}`, 'sales.create'],
  ['get', `/api/customers/${id}/statement`, 'sales.view'],
];

// Routes that are owner/admin only, whatever the permissions.
const ROLE_ONLY = [
  ['post', '/api/stores'],
  ['put', `/api/stores/${id}`],
  ['delete', `/api/stores/${id}`],
  ['post', '/api/transfers'],
  ['delete', `/api/transfers/${id}`],
  ['delete', `/api/customers/${id}`],
  ['post', '/api/user-shops'],
  ['post', '/api/products'],
];

// Readable by any signed-in user, but not anonymously.
const SIGNED_IN = [
  ['get', '/api/categories'],
  ['get', '/api/shops'],
  ['get', '/api/settings'],
  ['get', '/api/products'],
  ['get', `/api/products/${id}`],
  ['get', '/api/prices/grouped-by-invoice'],
];

const call = (method, path, headers = {}) => api()[method](path).set(headers).send({});

describe('anonymous requests', () => {
  it.each([...PROTECTED, ...ROLE_ONLY, ...SIGNED_IN].map(([m, p]) => [m.toUpperCase(), p]))('%s %s -> 401', async (method, path) => {
    const res = await call(method.toLowerCase(), path);
    expect(res.status).toBe(401);
  });

  it('cannot change settings (which would convert every price)', async () => {
    const res = await api().put('/api/settings').send({ currency: 'USD', exchangeRate: 0.01 });
    expect(res.status).toBe(401);
  });

  it.each([
    ['GET', '/api/health'],
  ])('%s %s stays public', async (method, path) => {
    const res = await call(method.toLowerCase(), path);
    expect(res.status).toBe(200);
  });
});

describe('staff without permissions', () => {
  let world;
  beforeEach(async () => { world = await createWorld(); });

  it.each(PROTECTED.map(([m, p, perm]) => [m.toUpperCase(), p, perm]))('%s %s -> 403 (needs %s)', async (method, path) => {
    const res = await call(method.toLowerCase(), path, bearer(world.staff));
    expect(res.status).toBe(403);
  });

  it.each(ROLE_ONLY.map(([m, p]) => [m.toUpperCase(), p]))('%s %s -> 403', async (method, path) => {
    const res = await call(method.toLowerCase(), path, bearer(world.staff));
    expect(res.status).toBe(403);
  });

  it.each(SIGNED_IN.map(([m, p]) => [m.toUpperCase(), p]))('%s %s -> allowed', async (method, path) => {
    const res = await call(method.toLowerCase(), path, bearer(world.staff));
    expect([401, 403]).not.toContain(res.status);
  });
});

describe('staff with the matching permission', () => {
  it.each(PROTECTED.map(([m, p, perm]) => [m.toUpperCase(), p, perm]))('%s %s is allowed with %s', async (method, path, perm) => {
    const [area, action] = perm.split('.');
    const world = await createWorld({ staffPermissions: { [area]: { [action]: true } } });
    const res = await call(method.toLowerCase(), path, bearer(world.staff));
    // Past authorization; the handler may still reject the empty body (400/404/500).
    expect([401, 403]).not.toContain(res.status);
  });

  it('a permission for one action does not grant another', async () => {
    const world = await createWorld({ staffPermissions: { categories: { add: true } } });
    expect((await call('delete', `/api/categories/${id}`, bearer(world.staff))).status).toBe(403);
    expect((await call('put', '/api/settings', bearer(world.staff))).status).toBe(403);
  });
});

describe('owners and admins', () => {
  it('admins keep access to business routes they had, and the new master-data routes', async () => {
    const admin = await createUser({ username: 'adm', role: 'admin' });
    for (const [method, path] of [['post', '/api/categories'], ['post', '/api/suppliers'], ['get', '/api/invoices'], ['post', '/api/stores'], ['get', '/api/credits'], ['get', '/api/transfers']]) {
      const res = await call(method, path, bearer(admin));
      expect([path, res.status]).not.toEqual([path, 401]);
      expect([path, res.status]).not.toEqual([path, 403]);
    }
  });

  it('settings changes need the owner, or an explicit settings.edit permission', async () => {
    const admin = await createUser({ username: 'adm', role: 'admin' });
    const owner = await createUser({ username: 'own', role: 'owner' });
    expect((await api().put('/api/settings').set(bearer(admin)).send({ vatRate: 15 })).status).toBe(403);
    const res = await api().put('/api/settings').set(bearer(owner)).send({ vatRate: 15 });
    expect(res.status).toBe(200);
    expect(res.body.data.vatRate).toBe(0.15);
  });
});
