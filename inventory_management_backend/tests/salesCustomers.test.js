// M3: server-side sale pricing, customers, receivables and currency settings.
const { api, bearer, createWorld, createUser, assign } = require('./helpers');
const Category = require('../models/Category');
const Product = require('../models/Product');
const Store = require('../models/Store');
const SystemSettings = require('../models/SystemSettings');
const InvoiceItem = require('../models/InvoiceItem');
const Invoice = require('../models/Invoice');
const Credit = require('../models/Credit');
const Customer = require('../models/Customer');
const Sale = require('../models/Sale');
const InventoryShop = require('../models/InventoryShop');

let world;
let product;

// Puts stock straight into shop A with a known batch and buy price per piece.
const stockShop = async (prod, pieces, batchNumber = 'B-1', buyPrice = 7) => {
  const invoice = await Invoice.create({ supplierName: 'S', invoiceNumber: `INV-${batchNumber}-${prod._id}`, invoiceDate: new Date() });
  await InvoiceItem.create({ invoice: invoice._id, product: prod._id, buyPrice, quantityBought: pieces, quantityRemaining: 0, batchNumber, unitMode: 'piece', piecesPerPack: prod.piecesPerPack || 1 });
  const doc = (await InventoryShop.findOne({ product: prod._id, shop: world.shopA._id })) || new InventoryShop({ product: prod._id, shop: world.shopA._id, batchBreakdown: [] });
  const size = prod.piecesPerPack || 1;
  doc.batchBreakdown.push({ batchNumber, packSize: size, packs: Math.floor(pieces / size), pieces: pieces % size });
  await doc.save();
};

const sale = (user, body) => api().post('/api/sales').set(bearer(user)).send({ shop: world.shopA._id, paymentMethod: 'Cash', ...body });

beforeEach(async () => {
  world = await createWorld({ staffPermissions: { sales: { create: true, view: true } } });
  await SystemSettings.create({ vatRate: 0.15, currency: 'ETB', maxDiscountPercent: 10 });
  const category = await Category.create({ name: 'Lubricants' });
  product = await Product.create({ name: 'Engine Oil 1L', category: category._id, piecesPerPack: 12, currentSellPrice: 10 });
  await Store.create({ name: 'Main', address: 'x' });
});

describe('sale pricing', () => {
  test('uses the product price and settings, not the client price', async () => {
    await stockShop(product, 24);
    const res = await sale(world.staff, { items: [{ product: product._id, packs: 0, pieces: 3, unitPrice: 0.01 }] });
    expect(res.status).toBe(201);
    const s = res.body.data;
    expect(s.items[0]).toMatchObject({ unitPriceBeforeVAT: 10, unitVAT: 1.5, unitPrice: 11.5, totalPrice: 34.5, quantity: 3 });
    expect(s).toMatchObject({ subtotal: 30, totalVAT: 4.5, tax: 4.5, total: 34.5, currency: 'ETB' });
  });

  test('records cost from the batches sold and the profit', async () => {
    await stockShop(product, 2, 'B-1', 7);
    await stockShop(product, 10, 'B-2', 8);
    const res = await sale(world.owner, { items: [{ product: product._id, pieces: 4 }], discount: 1 });
    expect(res.status).toBe(201);
    const item = res.body.data.items[0];
    expect(item.batches).toEqual([{ batchNumber: 'B-1', pieces: 2, costPrice: 7 }, { batchNumber: 'B-2', pieces: 2, costPrice: 8 }]);
    expect(item.costPrice).toBe(7.5);
    expect(res.body.data.totalCost).toBe(30);
    expect(res.body.data.grossProfit).toBe(9); // 40 - 1 discount - 30 cost
  });

  test('rounds money to 2 decimals consistently', async () => {
    await Product.updateOne({ _id: product._id }, { currentSellPrice: 3.33 });
    await stockShop(product, 12);
    const res = await sale(world.owner, { items: [{ product: product._id, pieces: 7 }] });
    const s = res.body.data;
    expect(s.items[0].unitVAT).toBe(0.5); // 0.4995 -> 0.50
    expect(s.subtotal).toBe(23.31);
    expect(s.totalVAT).toBe(3.5);
    expect(s.total).toBe(26.81);
    expect(s.items[0].totalPrice).toBe(26.81);
  });

  test('refuses products without a price, bad payment methods and bad discounts', async () => {
    await stockShop(product, 12);
    const free = await Product.create({ name: 'Unpriced', category: product.category, currentSellPrice: 0 });
    await stockShop(free, 5);
    expect((await sale(world.owner, { items: [{ product: free._id, pieces: 1 }] })).status).toBe(400);
    expect((await sale(world.owner, { paymentMethod: 'Barter', items: [{ product: product._id, pieces: 1 }] })).status).toBe(400);
    expect((await sale(world.owner, { discount: -5, items: [{ product: product._id, pieces: 1 }] })).status).toBe(400);
    expect(await Sale.countDocuments()).toBe(0);
    expect((await InventoryShop.findOne({ product: product._id })).totalQuantity).toBe(12);
  });

  test('discount limit applies to non-owners and is configurable', async () => {
    await stockShop(product, 24);
    // subtotal 100 -> staff may give up to 10
    expect((await sale(world.staff, { discount: 10.01, items: [{ product: product._id, pieces: 10 }] })).status).toBe(400);
    expect((await sale(world.admin, { discount: 11, items: [{ product: product._id, pieces: 10 }] })).status).toBe(400);
    expect((await sale(world.staff, { discount: 10, items: [{ product: product._id, pieces: 10 }] })).status).toBe(201);
    expect((await sale(world.owner, { discount: 50, items: [{ product: product._id, pieces: 10 }] })).status).toBe(201);
    await api().put('/api/settings').set(bearer(world.owner)).send({ maxDiscountPercent: 0 });
    expect((await sale(world.staff, { discount: 0.01, items: [{ product: product._id, pieces: 1 }] })).status).toBe(400);
  });

  test('batch tracking sells from the chosen batch', async () => {
    await stockShop(product, 5, 'B-1', 7);
    await stockShop(product, 5, 'B-2', 9);
    const res = await sale(world.owner, { batchTrackingEnabled: true, items: [{ product: product._id, pieces: 2, batchNumber: 'B-2' }] });
    expect(res.status).toBe(201);
    expect(res.body.data.items[0]).toMatchObject({ batchNumber: 'B-2', costPrice: 9 });
    const tooMany = await sale(world.owner, { batchTrackingEnabled: true, items: [{ product: product._id, pieces: 6, batchNumber: 'B-1' }] });
    expect(tooMany.status).toBe(409);
  });
});

describe('customers', () => {
  test('create, search (literal text), duplicate phone, shop isolation', async () => {
    const created = await api().post('/api/customers').set(bearer(world.staff)).send({ name: 'Abebe (Garage)', phone: '0911', shop: world.shopA._id });
    expect(created.status).toBe(201);
    expect((await api().post('/api/customers').set(bearer(world.staff)).send({ name: 'Other', phone: '0911', shop: world.shopA._id })).status).toBe(409);
    expect((await api().post('/api/customers').set(bearer(world.staff)).send({ name: 'B', shop: world.shopB._id })).status).toBe(403);
    await Customer.create({ name: 'Shop B customer', shop: world.shopB._id });

    const search = await api().get('/api/customers?search=(garage').set(bearer(world.staff));
    expect(search.status).toBe(200);
    expect(search.body.data.map((c) => c.name)).toEqual(['Abebe (Garage)']);
    const all = await api().get('/api/customers').set(bearer(world.staff));
    expect(all.body.data.map((c) => c.name)).toEqual(['Abebe (Garage)']);
    expect(all.body.pagination).toMatchObject({ page: 1, total: 1 });
    const other = await Customer.findOne({ shop: world.shopB._id });
    expect((await api().get(`/api/customers/${other._id}`).set(bearer(world.staff))).status).toBe(404);
    expect((await api().get('/api/customers').set(bearer(world.owner))).body.data).toHaveLength(2);
  });

  test('credit sale, partial and full payment, statement and balance', async () => {
    await stockShop(product, 24);
    const customer = await Customer.create({ name: 'Kebede', phone: '0922', shop: world.shopA._id });
    const res = await sale(world.staff, { paymentMethod: 'Credit', customer: customer._id, items: [{ product: product._id, pieces: 10 }] });
    expect(res.status).toBe(201);
    expect(res.body.data.customerName).toBe('Kebede');
    const credit = await Credit.findOne({ sale: res.body.data._id });
    expect(credit.customer.toString()).toBe(customer._id.toString());
    expect(credit.outstandingBalance).toBe(115);

    const pay = (amount, method = 'Cash', user = world.owner) => api().post(`/api/credits/${credit._id}/pay`).set(bearer(user)).send({ amount, method });
    expect((await pay(200)).status).toBe(400); // overpayment
    expect((await pay(10.005)).status).toBe(400); // sub-cent
    expect((await pay(10, 'IOU')).status).toBe(400);
    const partial = await pay(40.5);
    expect(partial.status).toBe(200);
    expect(partial.body.data).toMatchObject({ amountPaid: 40.5, outstandingBalance: 74.5, status: 'Outstanding' });
    const full = await pay(74.5, 'Bank Transfer');
    expect(full.body.data).toMatchObject({ amountPaid: 115, outstandingBalance: 0, status: 'Paid' });
    expect((await pay(1)).status).toBe(409);

    const details = await api().get(`/api/customers/${customer._id}`).set(bearer(world.staff));
    expect(details.body.data.balance).toEqual({ outstanding: 0, totalCredit: 115, totalPaid: 115 });
    const statement = await api().get(`/api/customers/${customer._id}/statement`).set(bearer(world.staff));
    expect(statement.body.data.entries.map((e) => [e.type, e.debit, e.credit, e.balance])).toEqual([
      ['credit-sale', 115, 0, 115], ['payment', 0, 40.5, 74.5], ['payment', 0, 74.5, 0],
    ]);
    expect(statement.body.data.currencies).toEqual(['ETB']);
    const history = await api().get(`/api/customers/${customer._id}/sales`).set(bearer(world.staff));
    expect(history.body.count).toBe(1);
  });

  test('a customer from another shop cannot be used in a sale', async () => {
    await stockShop(product, 5);
    const outsider = await Customer.create({ name: 'Elsewhere', shop: world.shopB._id });
    const res = await sale(world.owner, { paymentMethod: 'Credit', customer: outsider._id, items: [{ product: product._id, pieces: 1 }] });
    expect(res.status).toBe(400);
  });

  test('customers with sales cannot be deleted', async () => {
    await stockShop(product, 5);
    const customer = await Customer.create({ name: 'Kebede', shop: world.shopA._id });
    await sale(world.owner, { customer: customer._id, items: [{ product: product._id, pieces: 1 }] });
    expect((await api().delete(`/api/customers/${customer._id}`).set(bearer(world.owner))).status).toBe(409);
  });
});

describe('receivables access', () => {
  test('credits are limited to the user\'s shops; name search is literal; payers need sales.edit', async () => {
    const make = (shop, customerName) => Credit.create({ sale: new Sale()._id, shop, customerName, totalAmount: 50, outstandingBalance: 50, createdBy: world.owner._id });
    const a = await make(world.shopA._id, 'Almaz.*');
    const b = await make(world.shopB._id, 'Almaz Other');

    const staffList = await api().get('/api/credits').set(bearer(world.staff));
    expect(staffList.status).toBe(200);
    expect(staffList.body.data.map((c) => c._id)).toEqual([String(a._id)]);
    const literal = await api().get('/api/credits?customerName=.*').set(bearer(world.owner));
    expect(literal.body.data.map((c) => c.customerName)).toEqual(['Almaz.*']);
    const bad = await api().get('/api/credits?customerName=(').set(bearer(world.owner));
    expect(bad.status).toBe(200);

    // staff has sales.view but not sales.edit
    expect((await api().post(`/api/credits/${a._id}/pay`).set(bearer(world.staff)).send({ amount: 1, method: 'Cash' })).status).toBe(403);
    const cashier = await createUser({ username: 'cashier', permissions: { sales: { view: true, edit: true } } });
    await assign(cashier, world.shopA);
    expect((await api().post(`/api/credits/${b._id}/pay`).set(bearer(cashier)).send({ amount: 1, method: 'Cash' })).status).toBe(404);
    expect((await api().post(`/api/credits/${a._id}/pay`).set(bearer(cashier)).send({ amount: 1, method: 'Cash' })).status).toBe(200);
  });

  test('legacy credits without a customer are kept as they are', async () => {
    const legacy = await Credit.create({ sale: new Sale()._id, shop: world.shopA._id, customerName: 'Kebede', totalAmount: 20, outstandingBalance: 20, createdBy: world.owner._id });
    const customer = await Customer.create({ name: 'Kebede', shop: world.shopA._id });
    const statement = await api().get(`/api/customers/${customer._id}/statement`).set(bearer(world.owner));
    expect(statement.body.data.entries).toEqual([]);
    expect((await Credit.findById(legacy._id)).customer).toBeUndefined();
  });
});

describe('currency settings', () => {
  test('changing currency never converts stored amounts', async () => {
    await stockShop(product, 5);
    const sold = await sale(world.owner, { items: [{ product: product._id, pieces: 1 }] });
    const invoice = await Invoice.create({ supplierName: 'S', invoiceNumber: 'X', invoiceDate: new Date(), currency: 'ETB', subtotal: 100, vatAmount: 15, total: 115 });

    const refused = await api().put('/api/settings').set(bearer(world.owner)).send({ currency: 'USD', exchangeRate: 120 });
    expect(refused.status).toBe(400);
    expect((await SystemSettings.findOne()).currency).toBe('ETB');

    const ok = await api().put('/api/settings').set(bearer(world.owner)).send({ currency: 'USD', exchangeRate: 120, confirmCurrencyChange: true });
    expect(ok.status).toBe(200);
    expect(ok.body.data.currency).toBe('USD');
    expect((await Invoice.findById(invoice._id)).toObject()).toMatchObject({ subtotal: 100, total: 115, currency: 'ETB' });
    expect((await Sale.findById(sold.body.data._id)).toObject()).toMatchObject({ total: 11.5, currency: 'ETB' });
    expect((await Product.findById(product._id)).currentSellPrice).toBe(10);
  });

  test('VAT can be set to zero and is validated', async () => {
    expect((await api().put('/api/settings').set(bearer(world.owner)).send({ vatRate: 0 })).body.data.vatRate).toBe(0);
    expect((await api().put('/api/settings').set(bearer(world.owner)).send({ vatRate: 150 })).status).toBe(400);
    expect((await api().put('/api/settings').set(bearer(world.owner)).send({ currency: 'dollars', confirmCurrencyChange: true })).status).toBe(400);
  });
});
