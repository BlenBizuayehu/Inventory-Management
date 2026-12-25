// routes/creditRoutes.js
const express = require('express');
const { getCredits, addPayment } = require('../controllers/CreditController');
const { protect, allow } = require('../middleware/auth');

const router = express.Router();
const FULL = ['owner', 'admin'];

// All routes here are protected; records are limited to the user's shops in the controller.
router.use(protect);

router.route('/')
    .get(allow({ roles: FULL, permissions: ['sales.view'] }), getCredits);

router.route('/:id/pay')
    .post(allow({ roles: FULL, permissions: ['sales.edit'] }), addPayment);

module.exports = router;
