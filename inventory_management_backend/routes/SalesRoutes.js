const express = require('express');
const saleController = require('../controllers/SalesController');
const { protect, allow } = require('../middleware/auth');

const router = express.Router();
const FULL = ['owner', 'admin'];

router.use(protect);

// Staff sell only when explicitly granted sales.create, and only in their assigned shops
// (checked in the controller).
router.post('/', allow({ roles: FULL, permissions: ['sales.create'] }), saleController.createSale);

// Reads are limited to the user's shops in the controller.
const canView = allow({ roles: FULL, permissions: ['sales.view', 'sales.create'] });
router.get('/', canView, saleController.getSales);
router.get('/today', canView, saleController.getTodaysSales);
router.get('/batches/:productId', canView, saleController.getProductBatches);
router.get('/:id', canView, saleController.getSale);

module.exports = router;
