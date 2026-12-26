// M0: application safety net - health check, JSON errors, CORS.
const { api, bearer, createUser } = require('./helpers');

describe('health and error handling', () => {
  it('serves a public health check', async () => {
    const res = await api().get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', database: 'connected' });
  });

  it('answers unknown API routes with JSON 404', async () => {
    const res = await api().get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ success: false, error: 'Not found' });
  });

  it('answers malformed JSON with a JSON 400', async () => {
    const res = await api().post('/api/users/login').set('Content-Type', 'application/json').send('{"username":');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ success: false, error: 'Invalid JSON body' });
  });

  it('turns errors passed to next() into JSON without leaking server details', async () => {
    const owner = await createUser({ username: 'own', role: 'owner' });
    // Invalid ObjectId reaches the central handler as a CastError.
    const res = await api().get('/api/inventory/shop-history/not-an-id').set(bearer(owner));
    expect(res.headers['content-type']).toMatch(/json/);
    expect(res.body.success).toBe(false);
    expect(JSON.stringify(res.body)).not.toMatch(/at .*\.js:\d+/); // no stack trace
  });
});

describe('CORS', () => {
  const originalOrigins = process.env.CORS_ORIGINS;
  afterEach(() => { process.env.CORS_ORIGINS = originalOrigins; jest.resetModules(); });

  it('allows local development origins by default', async () => {
    const res = await api().get('/api/health').set('Origin', 'http://localhost:5173');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  });

  it('gives no CORS headers to other origins', async () => {
    const res = await api().get('/api/health').set('Origin', 'https://evil.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('uses CORS_ORIGINS when set', async () => {
    process.env.CORS_ORIGINS = 'https://app.example.com, https://admin.example.com/';
    jest.resetModules();
    const request = require('supertest');
    const freshApp = require('../app');
    const ok = await request(freshApp).get('/api/health').set('Origin', 'https://admin.example.com');
    expect(ok.headers['access-control-allow-origin']).toBe('https://admin.example.com');
    const dev = await request(freshApp).get('/api/health').set('Origin', 'http://localhost:5173');
    expect(dev.headers['access-control-allow-origin']).toBeUndefined();
  });
});
