// controllers/CreditController.js — receivables (credit sales) and their payments.
const mongoose = require('mongoose');
const Credit = require('../models/Credit');
const { canAccessShop, shopScope } = require('../utils/access');
const { recordPayment } = require('../Services/salesService');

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
    try {
        const updated = await mongoose.connection.transaction((session) => recordPayment(session, {
            user: req.user, creditId: req.params.id, amount, method, notes,
        }));
        res.status(200).json({ success: true, data: updated });
    } catch (error) {
        if (error.status) return res.status(error.status).json({ success: false, error: error.message });
        console.error('Payment error:', error);
        res.status(500).json({ success: false, error: 'Payment failed' });
    }
};
