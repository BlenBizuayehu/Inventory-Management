const express = require('express');
const priceController = require('../controllers/PriceController');
const { protect, authorize } = require('../middleware/auth');

const router = express.Router();

router.use(protect);

// Invoice-based pricing and current price management
router.post('/batch-create/:invoiceId', authorize('admin', 'owner'), priceController.batchCreatePrices);
router.put('/set-current/:productId', authorize('admin', 'owner'), priceController.setCurrentProductPrice);

// Price queries
router.get('/grouped-by-invoice', priceController.getPricesGroupedByInvoice);
router.get('/product/:productId', priceController.getProductPrices);
router.post('/current-prices', priceController.getCurrentPrices);

module.exports = router;
