// M8: the whole business workflow end to end, through the real setup script and HTTP API:
// owner setup -> product and supplier -> invoice -> placement -> transfer -> cash sale ->
// credit sale -> partial and full payment -> reports.
const path = require('path');
const { spawn } = require('child_process');
const mongoose = require('mongoose');
const { api } = require('./helpers');
const { checkStock } = require('../scripts/repair-stock');

const OWNER_PASSWORD = 'An-end-to-end-owner-password-7';

const createOwner = () => new Promise((resolve) => {
  const { host, port, name } = mongoose.connection;
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'scripts', 'create-owner.js'), '--db', name], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      MONGO_URI: `mongodb://${host}:${port}/${name}?directConnection=true`,
      OWNER_USERNAME: 'e2eowner', OWNER_EMAIL: 'e2e-owner@example.test', OWNER_PASSWORD,
    },
  });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  child.on('close', (code) => resolve({ code, out }));
});

test('owner setup through to verified reports', async () => {
  // 1. Owner setup and sign-in.
  const setup = await createOwner();
  expect(setup.code).toBe(0);
  expect(setup.out).not.toContain(OWNER_PASSWORD);
  const login = await api().post('/api/users/login').send({ username: 'e2eowner', password: OWNER_PASSWORD });
  expect(login.status).toBe(200);
  const auth = { Authorization: `Bearer ${login.body.token}` };
  const post = (url, body) => api().post(url).set(auth).send(body);
  const get = (url) => api().get(url).set(auth);

  // 2. Locations, category, product (4 pieces per pack) with a selling price, supplier.
  const store = (await post('/api/stores', { name: 'Main Warehouse', address: 'Kality' })).body;
  const shop = (await post('/api/shops', { name: 'Piassa Shop', location: 'Piassa' })).body;
  expect(store._id && shop._id).toBeTruthy();
  const category = await post('/api/categories', { name: 'Engine oils' });
  expect(category.status).toBe(201);
  const categoryId = (category.body.data || category.body)._id;
  const productRes = await post('/api/products', {
    name: 'Quartz 7000 10W-40 4L', category: categoryId, unit: 'piece', piecesPerPack: 4, sku: 'Q7000-4L', reorderLevel: 2,
  });
  expect(productRes.status).toBe(201);
  const product = productRes.body.data;
  expect((await api().put(`/api/prices/set-current/${product._id}`).set(auth).send({ newPrice: 100 })).status).toBe(200);
  const supplierRes = await post('/api/suppliers', { name: 'Addis Lubricants' });
  expect(supplierRes.status).toBe(201);
  const supplier = supplierRes.body.data;

  // 3. Invoice: 3 packs (12 pieces) at 60 per piece. VAT 15% from settings.
  const invoiceRes = await post('/api/invoices', {
    supplier: supplier._id, invoiceNumber: 'INV-1001', invoiceDate: new Date().toISOString(),
    items: [{ product: product._id, buyPrice: 60, quantityBought: 3, unitMode: 'pack', piecesPerPack: 4 }],
  });
  expect(invoiceRes.status).toBe(201);
  const { invoice, items } = invoiceRes.body.data;
  expect(invoice.subtotal).toBe(720);
  expect(invoice.total).toBe(828);

  // 4. Place all 3 packs into the warehouse; over-placing is refused.
  const place = (packs) => post('/api/batches/placements', {
    invoiceId: invoice._id, placements: [{ invoiceItem: items[0]._id, store: store._id, packs, pieces: 0 }],
  });
  expect((await place(3)).status).toBe(201);
  expect((await place(1)).status).toBe(409);

  // 5. Transfer 2 packs (8 pieces) to the shop.
  const transfer = await post('/api/transfers', { fromLocation: store._id, toLocation: shop._id, products: [{ product: product._id, packs: 2, pieces: 0 }] });
  expect(transfer.status).toBe(201);

  // 6. Cash sale: 1 pack + 1 piece = 5 pieces at 100 + 15% VAT. The client price is ignored.
  const cash = await post('/api/sales', {
    shop: shop._id, paymentMethod: 'Cash', items: [{ product: product._id, packs: 1, pieces: 1, unitPrice: 1 }],
  });
  expect(cash.status).toBe(201);
  expect(cash.body.data).toMatchObject({ subtotal: 500, totalVAT: 75, total: 575, totalCost: 300, grossProfit: 200 });

  // 7. Credit sale of 2 pieces to a registered customer.
  const customer = (await post('/api/customers', { name: 'Abebe Garage', phone: '0911000001', shop: shop._id })).body.data;
  const credit = await post('/api/sales', {
    shop: shop._id, paymentMethod: 'Credit', customer: customer._id, items: [{ product: product._id, packs: 0, pieces: 2 }],
  });
  expect(credit.status).toBe(201);
  expect(credit.body.data.total).toBe(230);
  // Only 1 piece is left in the shop: overselling is refused.
  expect((await post('/api/sales', { shop: shop._id, paymentMethod: 'Cash', items: [{ product: product._id, packs: 0, pieces: 2 }] })).status).toBe(409);

  // 8. Partial, then full payment.
  const creditRecord = (await get(`/api/credits?customer=${customer._id}`)).body.data[0];
  expect(creditRecord.outstandingBalance).toBe(230);
  const partial = await post(`/api/credits/${creditRecord._id}/pay`, { amount: 100, method: 'Cash' });
  expect(partial.status).toBe(200);
  expect(partial.body.data).toMatchObject({ amountPaid: 100, outstandingBalance: 130, status: 'Outstanding' });
  const full = await post(`/api/credits/${creditRecord._id}/pay`, { amount: 130, method: 'Bank Transfer' });
  expect(full.body.data).toMatchObject({ amountPaid: 230, outstandingBalance: 0, status: 'Paid' });
  expect((await post(`/api/credits/${creditRecord._id}/pay`, { amount: 1, method: 'Cash' })).status).toBe(409);
  const statement = await get(`/api/customers/${customer._id}/statement`);
  expect(statement.status).toBe(200);
  expect(JSON.stringify(statement.body)).toMatch(/"balance":0/);

  // 9. Reports agree with what happened.
  const today = new Date().toISOString().slice(0, 10);
  const value = (report, label) => report.summary.find((r) => r.label.startsWith(label)).value;
  const sales = (await get(`/api/reports/sales?startDate=${today}&endDate=${today}`)).body.data;
  expect(value(sales, 'Transactions')).toBe(2);
  expect(value(sales, 'Total sales')).toBe(805);
  const profit = (await get(`/api/reports/profit?startDate=${today}&endDate=${today}`)).body.data;
  expect(value(profit, 'Cost of goods sold')).toBe(420);
  expect(value(profit, 'Gross profit after discounts')).toBe(280);
  const inventory = (await get('/api/reports/inventory')).body.data;
  expect(value(inventory, 'Shop stock value at cost')).toBe(60); // 1 piece left
  expect(value(inventory, 'Store (warehouse) stock value at cost')).toBe(240); // 4 pieces left
  const transfers = (await get(`/api/reports/transfers?startDate=${today}&endDate=${today}`)).body.data;
  expect(value(transfers, 'Pieces transferred')).toBe(8);
  expect((await checkStock()).issues).toEqual([]);
});
