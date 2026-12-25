// Customers of a shop: search, details with balance, sales history and account statement.
const mongoose = require('mongoose');
const Customer = require('../models/Customer');
const Sale = require('../models/Sale');
const Credit = require('../models/Credit');
const { canAccessShop, shopScope } = require('../utils/access');
const { round2 } = require('../utils/money');

const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const cleanPhone = (phone) => {
  const p = String(phone ?? '').trim();
  return p ? p : undefined;
};

// Loads a customer the user may see, or sends 404 (customers of other shops are not found).
const loadCustomer = async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(404).json({ success: false, error: 'Customer not found' });
    return null;
  }
  const customer = await Customer.findById(req.params.id).populate('shop', 'name');
  if (!customer || !canAccessShop(req.user, customer.shop?._id || customer.shop)) {
    res.status(404).json({ success: false, error: 'Customer not found' });
    return null;
  }
  return customer;
};

const balanceOf = async (customerId) => {
  const [row] = await Credit.aggregate([
    { $match: { customer: new mongoose.Types.ObjectId(String(customerId)) } },
    { $group: { _id: null, outstanding: { $sum: '$outstandingBalance' }, credited: { $sum: '$totalAmount' }, paid: { $sum: '$amountPaid' } } },
  ]);
  return {
    outstanding: round2(row?.outstanding || 0),
    totalCredit: round2(row?.credited || 0),
    totalPaid: round2(row?.paid || 0),
  };
};

const duplicatePhone = (res) => res.status(409).json({ success: false, error: 'Another customer in this shop already has that phone number.' });

// @route GET /api/customers?search=&shop=&page=&limit=
exports.getCustomers = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const filter = { ...shopScope(req.user) };
    if (req.query.shop) {
      filter.shop = mongoose.Types.ObjectId.isValid(req.query.shop) && canAccessShop(req.user, req.query.shop) ? req.query.shop : { $in: [] };
    }
    if (req.query.search) {
      const term = escapeRegex(String(req.query.search).trim().slice(0, 100));
      filter.$or = [{ name: { $regex: term, $options: 'i' } }, { phone: { $regex: term, $options: 'i' } }];
    }
    const [data, total] = await Promise.all([
      Customer.find(filter).populate('shop', 'name').sort({ name: 1 }).skip((page - 1) * limit).limit(limit).lean(),
      Customer.countDocuments(filter),
    ]);
    res.status(200).json({ success: true, data, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (err) {
    next(err);
  }
};

// @route GET /api/customers/:id
exports.getCustomer = async (req, res, next) => {
  try {
    const customer = await loadCustomer(req, res);
    if (!customer) return;
    res.status(200).json({ success: true, data: { ...customer.toObject(), balance: await balanceOf(customer._id) } });
  } catch (err) {
    next(err);
  }
};

// @route POST /api/customers
exports.createCustomer = async (req, res, next) => {
  try {
    const { name, phone, shop, notes } = req.body || {};
    if (!name || !String(name).trim()) return res.status(400).json({ success: false, error: 'Customer name is required.' });
    if (!shop || !mongoose.Types.ObjectId.isValid(shop)) return res.status(400).json({ success: false, error: 'Shop is required.' });
    if (!canAccessShop(req.user, shop)) return res.status(403).json({ success: false, error: 'Not authorized for this shop' });
    const customer = await Customer.create({ name: String(name).trim(), phone: cleanPhone(phone), shop, notes, createdBy: req.user._id });
    res.status(201).json({ success: true, data: customer });
  } catch (err) {
    if (err.code === 11000) return duplicatePhone(res);
    next(err);
  }
};

// @route PUT /api/customers/:id  (name, phone, notes; the shop does not change)
exports.updateCustomer = async (req, res, next) => {
  try {
    const customer = await loadCustomer(req, res);
    if (!customer) return;
    const { name, phone, notes } = req.body || {};
    if (name !== undefined) {
      if (!String(name).trim()) return res.status(400).json({ success: false, error: 'Customer name is required.' });
      customer.name = String(name).trim();
    }
    if (phone !== undefined) customer.phone = cleanPhone(phone);
    if (notes !== undefined) customer.notes = notes;
    await customer.save();
    res.status(200).json({ success: true, data: customer });
  } catch (err) {
    if (err.code === 11000) return duplicatePhone(res);
    next(err);
  }
};

// @route DELETE /api/customers/:id  (only customers without sales or credits)
exports.deleteCustomer = async (req, res, next) => {
  try {
    const customer = await loadCustomer(req, res);
    if (!customer) return;
    if (await Sale.exists({ customer: customer._id }) || await Credit.exists({ customer: customer._id })) {
      return res.status(409).json({ success: false, error: 'This customer has sales or credits and cannot be deleted.' });
    }
    await customer.deleteOne();
    res.status(200).json({ success: true, data: {} });
  } catch (err) {
    next(err);
  }
};

// @route GET /api/customers/:id/sales
exports.getCustomerSales = async (req, res, next) => {
  try {
    const customer = await loadCustomer(req, res);
    if (!customer) return;
    const sales = await Sale.find({ customer: customer._id })
      .select('saleNumber createdAt total currency paymentMethod items.product items.quantity items.totalPrice credit')
      .populate('items.product', 'name')
      .sort({ createdAt: -1 })
      .limit(500)
      .lean();
    res.status(200).json({ success: true, count: sales.length, data: sales });
  } catch (err) {
    next(err);
  }
};

// @route GET /api/customers/:id/statement
// Credit sales (debits) and payments (credits) in date order with a running balance.
exports.getCustomerStatement = async (req, res, next) => {
  try {
    const customer = await loadCustomer(req, res);
    if (!customer) return;
    const credits = await Credit.find({ customer: customer._id }).populate('sale', 'saleNumber currency').lean();
    const entries = [];
    for (const c of credits) {
      const currency = c.sale?.currency;
      entries.push({ date: c.createdAt, type: 'credit-sale', reference: c.sale?.saleNumber, debit: round2(c.totalAmount), credit: 0, currency, creditId: c._id });
      for (const p of c.payments || []) {
        entries.push({ date: p.date, type: 'payment', reference: c.sale?.saleNumber, method: p.method, debit: 0, credit: round2(p.amount), currency, creditId: c._id });
      }
    }
    entries.sort((a, b) => new Date(a.date) - new Date(b.date) || (a.type === 'credit-sale' ? -1 : 1));
    let balance = 0;
    for (const e of entries) {
      balance = round2(balance + e.debit - e.credit);
      e.balance = balance;
    }
    const currencies = [...new Set(entries.map((e) => e.currency).filter(Boolean))];
    res.status(200).json({
      success: true,
      data: {
        customer: { _id: customer._id, name: customer.name, phone: customer.phone, shop: customer.shop },
        entries,
        balance: await balanceOf(customer._id),
        // Amounts are kept in the currency each sale was made in; mixed currencies are not converted.
        currencies,
      },
    });
  } catch (err) {
    next(err);
  }
};
