const express = require('express');
const supplierController = require('../controllers/SupplierController');
const { protect, allow } = require('../middleware/auth');

const router = express.Router();
const FULL = ['owner', 'admin'];

router.use(protect);

// Staff who record purchases need the supplier list.
router.get('/', allow({ roles: FULL, permissions: ['suppliers.view', 'purchases.create', 'purchases.edit'] }), supplierController.getAllSuppliers);
router.post('/', allow({ roles: FULL, permissions: ['suppliers.add'] }), supplierController.createSupplier);
router.put('/:id', allow({ roles: FULL, permissions: ['suppliers.edit'] }), supplierController.updateSupplier);
router.delete('/:id', allow({ roles: FULL, permissions: ['suppliers.delete'] }), supplierController.deleteSupplier);

module.exports = router;
