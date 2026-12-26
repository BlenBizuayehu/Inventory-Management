// routes/invoiceRoutes.js
const express = require('express');
const { isValidObjectId } = require('mongoose');
const invoiceController = require('../controllers/InvoiceController');
const { protect, allow } = require('../middleware/auth');

const router = express.Router();
const FULL = ['owner', 'admin'];
const canView = allow({ roles: FULL, permissions: ['purchases.view'] });

const validId = (param) => (req, res, next) => {
  if (!isValidObjectId(req.params[param])) {
    return res.status(400).json({ error: 'Invalid ID format' });
  }
  next();
};

router.use(protect);

router.post('/', allow({ roles: FULL, permissions: ['purchases.create'] }), invoiceController.createInvoice);
router.get('/', canView, invoiceController.getAllInvoices);
router.get('/unpriced', canView, invoiceController.getInvoicesWithUnpricedItems);
router.put('/:id', validId('id'), allow({ roles: FULL, permissions: ['purchases.edit'] }), invoiceController.updateInvoice);
router.delete('/:id', validId('id'), allow({ roles: FULL, permissions: ['purchases.delete'] }), invoiceController.deleteInvoice);
router.get('/:id', validId('id'), canView, invoiceController.getInvoice);
router.get('/product/:productId', canView, invoiceController.getInvoiceItemsByProduct);
router.get('/:invoiceId/unpriced-items', canView, invoiceController.getUnpricedItemsForInvoice);

module.exports = router;
