// M5: reports — correct figures, shop access, empty/invalid filters, PDF/Excel match the data.
const ExcelJS = require('exceljs');
const { api, bearer, createWorld } = require('./helpers');
const Category = require('../models/Category');
const Product = require('../models/Product');
const Supplier = require('../models/Supplier');
const Store = require('../models/Store');
const SystemSettings = require('../models/SystemSettings');
const { formatValue } = require('../Services/reportFormat');

let world;
let product;
let store;
const today = new Date().toISOString().slice(0, 10);
const q = `?startDate=${today}&endDate=${today}`;

const binary = (req) => req.buffer(true).parse((res, cb) => {
  const chunks = [];
  res.on('data', (c) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
});

// invoice (buy 6/piece) -> place 48 -> transfer 24 to A and 12 to B -> sales in A and B
const buildHistory = async () => {
  const h = bearer(world.owner);
  const supplier = await Supplier.create({ name: 'Supplier' });
  const inv = await api().post('/api/invoices').set(h).send({ supplier: supplier._id, invoiceNumber: 'R-1', invoiceDate: today, items: [{ product: product._id, buyPrice: 6, quantityBought: 4, unitMode: 'pack', piecesPerPack: 12 }] });
  const { invoice, items: [item] } = inv.body.data;
  await api().post('/api/batches/placements').set(h).send({ invoiceId: invoice._id, placements: [{ invoiceItem: item._id, store: store._id, batchNumber: item.batchNumber, packs: 4, pieces: 0, packSize: 12 }] });
  await api().post('/api/transfers').set(h).send({ fromLocation: store._id, toLocation: world.shopA._id, products: [{ product: product._id, packs: 2 }] });
  await api().post('/api/transfers').set(h).send({ fromLocation: store._id, toLocation: world.shopB._id, products: [{ product: product._id, packs: 1 }] });
  const s1 = await api().post('/api/sales').set(h).send({ shop: world.shopA._id, paymentMethod: 'Cash', items: [{ product: product._id, pieces: 4 }] });
  const s2 = await api().post('/api/sales').set(h).send({ shop: world.shopA._id, paymentMethod: 'Credit', customerName: 'Abebe', discount: 2, items: [{ product: product._id, pieces: 2 }] });
  const s3 = await api().post('/api/sales').set(h).send({ shop: world.shopB._id, paymentMethod: 'Cash', items: [{ product: product._id, pieces: 1 }] });
  expect([s1.status, s2.status, s3.status]).toEqual([201, 201, 201]);
};

const table = (report, key) => report.tables.find((t) => t.key === key);
const summary = (report, label) => report.summary.find((s) => s.label === label)?.value;

beforeEach(async () => {
  world = await createWorld({ staffPermissions: { reports: { view: true } } });
  await SystemSettings.create({ vatRate: 0.15, currency: 'ETB' });
  const category = await Category.create({ name: 'Oils' });
  product = await Product.create({ name: 'Quartz', category: category._id, piecesPerPack: 12, currentSellPrice: 10, reorderLevel: 15 });
  store = await Store.create({ name: 'Depot', address: 'x' });
});

describe('sales and profit', () => {
  test('totals, daily and per-shop figures use the stored sale totals', async () => {
    await buildHistory();
    const res = await api().get(`/api/reports/sales${q}`).set(bearer(world.owner));
    expect(res.status).toBe(200);
    const r = res.body.data;
    // A: 4*11.5=46, 2*11.5-2=21; B: 11.5
    expect(summary(r, 'Transactions')).toBe(3);
    expect(summary(r, 'Total sales (ETB)')).toBe(78.5);
    expect(table(r, 'daily').rows).toEqual([{ date: today, currency: 'ETB', transactions: 3, total: 78.5 }]);
    expect(table(r, 'byShop').rows).toEqual([
      { shop: 'Shop A', currency: 'ETB', transactions: 2, total: 67 },
      { shop: 'Shop B', currency: 'ETB', transactions: 1, total: 11.5 },
    ]);
    expect(table(r, 'totals').rows[0]).toMatchObject({ subtotal: 70, vat: 10.5, discount: 2, total: 78.5 });
    expect(table(r, 'byPaymentMethod').rows.map((x) => x.paymentMethod).sort()).toEqual(['Cash', 'Credit']);
  });

  test('profit uses the recorded batch cost', async () => {
    await buildHistory();
    const r = (await api().get(`/api/reports/profit${q}`).set(bearer(world.owner))).body.data;
    expect(summary(r, 'Revenue before VAT (lines with known cost)')).toBe(70);
    expect(summary(r, 'Cost of goods sold')).toBe(42);
    expect(summary(r, 'Gross profit after discounts')).toBe(26);
    expect(table(r, 'byProduct').rows[0]).toMatchObject({ product: 'Quartz', quantity: 7, revenue: 70, cost: 42, profit: 28, margin: 40 });
  });

  test('staff only see their own shop', async () => {
    await buildHistory();
    const r = (await api().get(`/api/reports/sales${q}`).set(bearer(world.staff))).body.data;
    expect(table(r, 'byShop').rows.map((x) => x.shop)).toEqual(['Shop A']);
    expect((await api().get(`/api/reports/sales${q}&shop=${world.shopB._id}`).set(bearer(world.staff))).status).toBe(403);
    const t = (await api().get(`/api/reports/transfers${q}`).set(bearer(world.staff))).body.data;
    expect(table(t, 'transfers').rows.map((x) => x.to)).toEqual(['Shop A']);
    const inv = (await api().get('/api/reports/inventory').set(bearer(world.staff))).body.data;
    expect(table(inv, 'storeStock')).toBeUndefined();
    expect(table(inv, 'shopStock').rows.map((x) => x.location)).toEqual(['Shop A']);
    const mv = (await api().get(`/api/reports/product-movement${q}`).set(bearer(world.staff))).body.data;
    expect(new Set(table(mv, 'activities').rows.map((x) => x.location))).toEqual(new Set(['Shop A']));
  });
});

describe('inventory, transfers and movement', () => {
  test('inventory value at cost and store stock', async () => {
    await buildHistory();
    const r = (await api().get('/api/reports/inventory').set(bearer(world.owner))).body.data;
    expect(r.period).toBeNull();
    // shop A 18, shop B 11, store 12; cost 6 each
    expect(summary(r, 'Shop stock value at cost')).toBe(174);
    expect(summary(r, 'Store (warehouse) stock value at cost')).toBe(72);
    expect(summary(r, 'Total stock value at cost')).toBe(246);
    expect(table(r, 'storeStock').rows).toEqual([expect.objectContaining({ product: 'Quartz', location: 'Depot', quantity: 12, status: 'Low stock' })]);
    expect(table(r, 'lowStock').rows.map((x) => x.location)).toEqual(['Shop B']);
  });

  test('transfer report names locations and counts pieces', async () => {
    await buildHistory();
    const r = (await api().get(`/api/reports/transfers${q}`).set(bearer(world.owner))).body.data;
    expect(summary(r, 'Transfers')).toBe(2);
    expect(summary(r, 'Pieces transferred')).toBe(36);
    expect(table(r, 'transfers').rows.map((x) => [x.from, x.to, x.pieces, x.by])).toEqual([['Depot', 'Shop A', 24, 'owner1'], ['Depot', 'Shop B', 12, 'owner1']]);
  });

  test('product movement uses createdAt and balances in/out per location', async () => {
    await buildHistory();
    const r = (await api().get(`/api/reports/product-movement${q}`).set(bearer(world.owner))).body.data;
    expect(summary(r, 'Movements')).toBe(8); // 1 placement, 2x(transfer+receipt), 3 sales
    const rows = Object.fromEntries(table(r, 'byProduct').rows.map((x) => [x.location, [x.in, x.out]]));
    expect(rows).toEqual({ Depot: [48, 36], 'Shop A': [24, 6], 'Shop B': [12, 1] });
  });
});

describe('filters', () => {
  test('empty periods return empty tables; invalid filters are 400', async () => {
    const h = bearer(world.owner);
    const empty = (await api().get('/api/reports/sales?startDate=2000-01-01&endDate=2000-01-02').set(h)).body.data;
    expect(summary(empty, 'Transactions')).toBe(0);
    expect(empty.tables.every((t) => Array.isArray(t.rows))).toBe(true);
    expect((await api().get('/api/reports/sales').set(h)).status).toBe(400);
    expect((await api().get('/api/reports/sales?startDate=2024-13-01&endDate=2024-13-02').set(h)).status).toBe(400);
    expect((await api().get('/api/reports/sales?startDate=01/02/2024&endDate=2024-02-01').set(h)).status).toBe(400);
    expect((await api().get('/api/reports/sales?startDate=2024-02-02&endDate=2024-02-01').set(h)).status).toBe(400);
    expect((await api().get(`/api/reports/sales${q}&shop=nope`).set(h)).status).toBe(400);
    expect((await api().get(`/api/reports/sales${q}&format=csv`).set(h)).status).toBe(400);
    const pdf = await binary(api().get('/api/reports/sales?startDate=2000-01-01&endDate=2000-01-02&format=pdf').set(h));
    expect(pdf.status).toBe(200);
  });
});

describe('exports match the screen', () => {
  test('Excel sheets hold exactly the JSON summary and rows; PDF is produced', async () => {
    await buildHistory();
    const h = bearer(world.owner);
    const json = (await api().get(`/api/reports/sales${q}`).set(h)).body.data;
    const xlsx = await binary(api().get(`/api/reports/sales${q}&format=excel`).set(h));
    expect(xlsx.status).toBe(200);
    expect(xlsx.headers['content-type']).toMatch(/spreadsheetml/);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsx.body);

    const sheet = wb.getWorksheet('Summary');
    json.summary.forEach((s, i) => {
      expect(sheet.getCell(6 + i, 1).value).toBe(s.label);
      expect(sheet.getCell(6 + i, 2).value).toBe(s.value);
    });
    for (const t of json.tables) {
      const ws = wb.worksheets.find((w) => w.getCell(1, 1).value === t.title);
      expect(ws).toBeDefined();
      t.rows.forEach((row, ri) => t.columns.forEach((c, ci) => {
        const v = ws.getCell(4 + ri, ci + 1).value;
        expect(v).toBe(row[c.key] === null ? 'n/a' : row[c.key]);
      }));
    }

    const pdf = await binary(api().get(`/api/reports/sales${q}&format=pdf`).set(h));
    expect(pdf.status).toBe(200);
    expect(pdf.body.subarray(0, 4).toString()).toBe('%PDF');
    expect(formatValue(78.5, 'money', 'ETB')).toBe('ETB 78.50');
  });
});
