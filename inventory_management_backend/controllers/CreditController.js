// controllers/CreditController.js — receivables (credit sales) and their payments.
const mongoose = require('mongoose');
const Credit = require('../models/Credit');
const { canAccessShop, shopScope } = require('../utils/access');
const { round2, isMoney } = require('../utils/money');

const PAYMENT_METHODS = ['Cash', 'Bank Transfer', 'Check', 'Other'];
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// @desc    Credit records in the user's shops (filter by status, customer, customer name, shop)
// @route   GET /api/credits
exports.getCredits = async (req, res) => {
    try {
        const { status, customerName, customer, shop } = req.query;
        const filter = { ...shopScope(req.user) };
        if (shop) {
            filter.shop = mongoose.Types.ObjectId.isValid(shop) && canAccessShop(req.user, shop) ? shop : { $in: [] };
        }
        if (status) {
            if (!['Outstanding', 'Paid'].includes(status)) {
                return res.status(400).json({ success: false, error: 'Status must be Outstanding or Paid.' });
            }
            filter.status = status;
        }
        if (customer) {
            if (!mongoose.Types.ObjectId.isValid(customer)) return res.status(400).json({ success: false, error: 'Invalid customer.' });
            filter.customer = customer;
        }
        if (customerName) {
            // Case-insensitive partial match on the literal text typed.
            filter.customerName = { $regex: escapeRegex(String(customerName).slice(0, 100)), $options: 'i' };
        }

        const credits = await Credit.find(filter)
            .populate('shop', 'name')
            .populate('createdBy', 'username')
            .populate('payments.receivedBy', 'username')
            .populate('sale', 'saleNumber currency')
            .sort({ createdAt: -1 });

        res.status(200).json({ success: true, count: credits.length, data: credits });
    } catch (error) {
        console.error('Error fetching credits:', error);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Record a partial or full payment against a credit
// @route   POST /api/credits/:id/pay
exports.addPayment = async (req, res) => {
    const { amount, method, notes } = req.body || {};
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        return res.status(404).json({ success: false, error: 'Credit record not found.' });
    }
    const paymentAmount = Number(amount);
    if (!isMoney(paymentAmount) || paymentAmount <= 0) {
        return res.status(400).json({ success: false, error: 'Payment amount must be more than zero, with at most 2 decimals.' });
    }
    if (!PAYMENT_METHODS.includes(method)) {
        return res.status(400).json({ success: false, error: `Payment method must be one of: ${PAYMENT_METHODS.join(', ')}.` });
    }

    try {
        const updated = await mongoose.connection.transaction(async (session) => {
            const credit = await Credit.findById(req.params.id).session(session);
            // Credits in other shops are reported as not found.
            if (!credit || !canAccessShop(req.user, credit.shop)) {
                throw Object.assign(new Error('Credit record not found.'), { status: 404 });
            }
            if (credit.status === 'Paid' || credit.outstandingBalance <= 0) {
                throw Object.assign(new Error('This credit has already been fully paid.'), { status: 409 });
            }
            if (paymentAmount > round2(credit.outstandingBalance)) {
                throw Object.assign(new Error(`Payment cannot be more than the outstanding balance (${round2(credit.outstandingBalance).toFixed(2)}).`), { status: 400 });
            }
            credit.payments.push({ amount: paymentAmount, method, notes: notes ? String(notes).slice(0, 500) : undefined, receivedBy: req.user._id });
            credit.amountPaid = round2(credit.amountPaid + paymentAmount);
            credit.outstandingBalance = round2(credit.outstandingBalance - paymentAmount);
            if (credit.outstandingBalance <= 0) {
                credit.outstandingBalance = 0;
                credit.status = 'Paid';
            }
            // Concurrent payments on the same credit conflict; the retry re-reads the balance.
            return credit.save({ session });
        });
        res.status(200).json({ success: true, data: updated });
    } catch (error) {
        if (error.status) return res.status(error.status).json({ success: false, error: error.message });
        console.error('Payment error:', error);
        res.status(500).json({ success: false, error: 'Payment failed' });
    }
};
