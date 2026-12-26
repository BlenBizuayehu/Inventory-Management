// Upload security: images are recognised from their bytes, stored under safe names, cleaned up
// on failure, served with protective headers; profile photos are neither accepted nor served.
const fs = require('fs');
const os = require('os');
const path = require('path');

const UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inventory-uploads-'));
process.env.UPLOAD_DIR = UPLOAD_DIR; // before the app is loaded

const { api, bearer, createWorld } = require('./helpers');
const Category = require('../models/Category');
const Product = require('../models/Product');
const User = require('../models/User');

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0]);
const GIF = Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00', 'latin1');
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([20, 0, 0, 0]), Buffer.from('WEBPVP8 ')]);
const HTML = Buffer.from('<html><script>alert(document.domain)</script></html>');
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

const files = () => fs.readdirSync(UPLOAD_DIR).sort();
let world;
let category;

beforeEach(async () => {
  for (const f of files()) fs.unlinkSync(path.join(UPLOAD_DIR, f));
  world = await createWorld();
  category = await Category.create({ name: 'Oils' });
});
afterAll(() => fs.rmSync(UPLOAD_DIR, { recursive: true, force: true }));

const createWith = (buffer, filename, contentType, fields = {}) => api().post('/api/products').set(bearer(world.owner))
  .field('name', fields.name || 'Quartz 7000')
  .field('category', fields.category || String(category._id))
  .attach('image', buffer, { filename, contentType });

describe('product images', () => {
  test.each([['png', PNG], ['jpg', JPEG], ['gif', GIF], ['webp', WEBP]])('accepts a real %s image', async (ext, bytes) => {
    const res = await createWith(bytes, `picture.${ext}`, `image/${ext}`);
    expect(res.status).toBe(201);
    expect(res.body.data.imageUrl).toMatch(new RegExp(`^photo_${res.body.data._id}-\\d+\\.${ext}$`));
    expect(files()).toEqual([res.body.data.imageUrl]);

    const served = await api().get(`/uploads/${res.body.data.imageUrl}`);
    expect(served.status).toBe(200);
    expect(served.headers['x-content-type-options']).toBe('nosniff');
    expect(served.headers['content-security-policy']).toMatch(/sandbox/);
  });

  test('a spoofed MIME type and extension cannot smuggle HTML or SVG', async () => {
    for (const [bytes, name, type] of [[HTML, 'cat.png', 'image/png'], [SVG, 'logo.svg', 'image/svg+xml'], [HTML, 'page.html', 'text/html'], [SVG, 'x.jpg', 'image/jpeg']]) {
      const res = await createWith(bytes, name, type);
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/JPEG, PNG, GIF or WebP/);
    }
    expect(files()).toEqual([]);
    expect(await Product.countDocuments()).toBe(0);
  });

  test('the stored extension comes from the bytes, not the file name', async () => {
    const res = await createWith(PNG, 'evil.html', 'text/html');
    expect(res.status).toBe(201);
    expect(res.body.data.imageUrl).toMatch(/\.png$/);
  });

  test('a failed database save leaves no file behind', async () => {
    const res = await createWith(PNG, 'a.png', 'image/png', { category: 'not-an-id' });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(files()).toEqual([]);
  });

  test('replacing an image keeps the old one until the update succeeds', async () => {
    const created = (await createWith(PNG, 'a.png', 'image/png')).body.data;
    const failed = await api().put(`/api/products/${created._id}`).set(bearer(world.owner))
      .field('category', 'not-an-id').attach('image', JPEG, { filename: 'b.jpg', contentType: 'image/jpeg' });
    expect(failed.status).toBeGreaterThanOrEqual(400);
    expect(files()).toEqual([created.imageUrl]);

    const ok = await api().put(`/api/products/${created._id}`).set(bearer(world.owner))
      .attach('image', JPEG, { filename: 'b.jpg', contentType: 'image/jpeg' });
    expect(ok.status).toBe(200);
    expect(files()).toEqual([ok.body.data.imageUrl]);
    expect(ok.body.data.imageUrl).toMatch(/\.jpg$/);
  });

  test('imageUrl cannot be set by clients and stored names cannot delete other files', async () => {
    const res = await api().post('/api/products').set(bearer(world.owner)).send({ name: 'P', category: category._id, imageUrl: '../app.js' });
    expect(res.status).toBe(201);
    expect(res.body.data.imageUrl).toBeFalsy();
    const victim = path.join(UPLOAD_DIR, '..', `victim-${Date.now()}.txt`);
    fs.writeFileSync(victim, 'keep');
    await Product.updateOne({ _id: res.body.data._id }, { imageUrl: `../${path.basename(victim)}` });
    expect((await api().delete(`/api/products/${res.body.data._id}`).set(bearer(world.owner))).status).toBe(200);
    expect(fs.existsSync(victim)).toBe(true);
    fs.unlinkSync(victim);
  });

  test('oversized files are rejected', async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(6 * 1024 * 1024)]);
    const res = await createWith(big, 'big.png', 'image/png');
    expect(res.status).toBe(400);
    expect(files()).toEqual([]);
  });
});

describe('serving and profile photos', () => {
  test('profile photos, temporary files and non-image files are never served', async () => {
    for (const name of ['profile-1753005553001-1.jpg', 'temp-1752868525882.png', 'page.html', 'photo_x.svg']) {
      fs.writeFileSync(path.join(UPLOAD_DIR, name), PNG);
      const res = await api().get(`/uploads/${name}`);
      expect(res.status).toBe(404);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
    }
    expect((await api().get('/uploads/%2e%2e%2fapp.js')).status).toBe(404);
    expect((await api().get('/uploads/missing.png')).status).toBe(404);
  });

  test('profile photo uploads are disabled and register ignores attached photos', async () => {
    for (const url of ['/api/users/me/upload-image', '/api/users/upload-image']) {
      const res = await api().post(url).set(bearer(world.staff)).attach('image', JPEG, { filename: 'me.jpg', contentType: 'image/jpeg' });
      expect(res.status).toBe(503);
    }
    const reg = await api().post('/api/users/register').set(bearer(world.owner))
      .field('username', 'newstaff').field('email', 'newstaff@example.test').field('password', 'Long-enough-1')
      .attach('image', JPEG, { filename: 'me.jpg', contentType: 'image/jpeg' });
    expect(reg.status).toBe(201);
    expect((await User.findOne({ username: 'newstaff' })).profileImage).toBe('');
    expect(files()).toEqual([]);
  });

  test('API responses carry security headers', async () => {
    const res = await api().get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['content-security-policy']).toMatch(/default-src 'none'/);
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});
