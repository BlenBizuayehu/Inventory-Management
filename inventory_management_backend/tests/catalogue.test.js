// M4: catalogue import, catalogue fields, product search and pagination.
const mongoose = require('mongoose');
const { api, bearer, createWorld } = require('./helpers');
const Product = require('../models/Product');
const Category = require('../models/Category');
const { loadCatalogue, planImport, applyImport } = require('../Services/catalogueService');

const catalogue = loadCatalogue();
let world;

beforeAll(async () => {
  await Product.createIndexes();
});
beforeEach(async () => {
  world = await createWorld();
});

describe('catalogue data', () => {
  test('has about 60 entries with unique keys and a source for every name', () => {
    expect(catalogue.products).toHaveLength(60);
    for (const p of catalogue.products) {
      expect(p.sourceUrl).toMatch(/^https:\/\/lubricants\.catalog\.totalenergies\.com\/Eth\/en_ET\//);
      expect(p).not.toHaveProperty('sku');
      expect(p).not.toHaveProperty('packagingSize');
    }
  });
});

describe('import', () => {
  test('preview writes nothing', async () => {
    const plan = await planImport(catalogue);
    expect(plan.create).toHaveLength(60);
    expect(await Product.countDocuments()).toBe(0);
    expect(await Category.countDocuments()).toBe(0);
  });

  test('is idempotent', async () => {
    await applyImport(catalogue);
    expect(await Product.countDocuments()).toBe(60);
    const categories = await Category.countDocuments();
    const again = await applyImport(catalogue);
    expect(again.create).toHaveLength(0);
    expect(again.skip).toHaveLength(60);
    expect(await Product.countDocuments()).toBe(60);
    expect(await Category.countDocuments()).toBe(categories);
  });

  test('links an existing product by name without overwriting it', async () => {
    const cat = await Category.create({ name: 'My oils' });
    const mine = await Product.create({ name: 'multis ep 2', category: cat._id, currentSellPrice: 777, piecesPerPack: 6, description: 'mine', brand: 'Kept' });
    const plan = await applyImport(catalogue);
    expect(plan.link.map((l) => l.name)).toEqual(['MULTIS EP 2']);
    const after = await Product.findById(mine._id).lean();
    expect(after).toMatchObject({ name: 'multis ep 2', currentSellPrice: 777, piecesPerPack: 6, description: 'mine', brand: 'Kept', catalogueKey: 'te-eth-multis-ep-2' });
    expect(after.category.toString()).toBe(cat._id.toString());
    expect(await Product.countDocuments({ name: /^multis ep 2$/i })).toBe(1);
  });

  test('never touches products that already have a catalogue key, and never deletes', async () => {
    const cat = await Category.create({ name: 'X' });
    const unrelated = await Product.create({ name: 'Local brand oil', category: cat._id });
    await Product.create({ name: 'Renamed by shop', category: cat._id, catalogueKey: 'te-eth-hbf-4', currentSellPrice: 300 });
    await applyImport(catalogue);
    expect(await Product.findById(unrelated._id)).not.toBeNull();
    expect((await Product.findOne({ catalogueKey: 'te-eth-hbf-4' })).toObject()).toMatchObject({ name: 'Renamed by shop', currentSellPrice: 300 });
    expect(await Product.countDocuments()).toBe(61);
  });

  test('imported products carry no prices or pack data', async () => {
    await applyImport(catalogue);
    const p = await Product.findOne({ catalogueKey: 'te-eth-rubia-tir-7400-15w-40' }).lean();
    expect(p).toMatchObject({ name: 'RUBIA TIR 7400 15W-40', brand: 'TotalEnergies', currentSellPrice: 0, piecesPerPack: 1 });
    expect(p.sku).toBeUndefined();
    expect(p.referencePurchasePrice).toBeUndefined();
  });
});

describe('product fields and listing', () => {
  let cat;
  beforeEach(async () => {
    cat = await Category.create({ name: 'Oils' });
  });

  test('duplicate SKUs are rejected; missing SKUs are fine', async () => {
    await Product.create({ name: 'A', category: cat._id, sku: 'SKU-1' });
    await expect(Product.create({ name: 'B', category: cat._id, sku: 'SKU-1' })).rejects.toThrow(/duplicate key/);
    await Product.create({ name: 'C', category: cat._id });
    await Product.create({ name: 'D', category: cat._id });
    const res = await api().post('/api/products').set(bearer(world.owner)).send({ name: 'E', category: cat._id, sku: 'SKU-1' });
    expect(res.status).toBe(400);
  });

  test('search is literal, filters by category, paginates', async () => {
    const other = await Category.create({ name: 'Greases' });
    for (let i = 1; i <= 25; i += 1) await Product.create({ name: `Oil ${String(i).padStart(2, '0')}`, category: cat._id });
    await Product.create({ name: 'Grease (special)', category: other._id, sku: 'G-1' });
    const h = bearer(world.staff);
    const page2 = await api().get('/api/products?page=2&limit=10').set(h);
    expect(page2.status).toBe(200);
    expect(page2.body.pagination).toEqual({ page: 2, limit: 10, total: 26, pages: 3 });
    expect(page2.body.data[0].name).toBe('Oil 10');
    expect((await api().get('/api/products?search=(special').set(h)).body.data.map((p) => p.name)).toEqual(['Grease (special)']);
    expect((await api().get('/api/products?search=g-1').set(h)).body.data).toHaveLength(1);
    expect((await api().get(`/api/products?category=${other._id}`).set(h)).body.count).toBe(1);
    expect((await api().get('/api/products?category=nope').set(h)).status).toBe(400);
  });

  test('old products without catalogue fields still list and load', async () => {
    const raw = await mongoose.connection.db.collection('products').insertOne({ name: 'Legacy', category: cat._id, unit: 'piece', piecesPerPack: 1, currentSellPrice: 5 });
    const list = await api().get('/api/products').set(bearer(world.staff));
    expect(list.body.data.map((p) => p.name)).toEqual(['Legacy']);
    expect(list.body.pagination).toBeUndefined();
    const one = await api().get(`/api/products/${raw.insertedId}`).set(bearer(world.staff));
    expect(one.body.data.name).toBe('Legacy');
  });

  test('a form can clear optional fields but cannot set catalogueKey', async () => {
    const h = bearer(world.owner);
    const created = await api().post('/api/products').set(h)
      .send({ name: 'F', category: cat._id, sku: 'F-1', brand: 'TotalEnergies', reorderLevel: 4, catalogueKey: 'te-eth-fake' });
    expect(created.status).toBe(201);
    const id = created.body.data._id;
    expect((await Product.findById(id)).catalogueKey).toBeUndefined();

    const res = await api().put(`/api/products/${id}`).set(h).send({ sku: '', reorderLevel: '', brand: 'Other', catalogueKey: 'te-eth-x' });
    expect(res.status).toBe(200);
    const saved = (await Product.findById(id)).toObject();
    expect(saved.sku).toBeUndefined();
    expect(saved.reorderLevel).toBeUndefined();
    expect(saved.brand).toBe('Other');
    expect(saved.catalogueKey).toBeUndefined();
    // Two products without SKUs do not collide on the partial unique index.
    expect((await api().post('/api/products').set(h).send({ name: 'G', category: cat._id, sku: '' })).status).toBe(201);
  });
});
