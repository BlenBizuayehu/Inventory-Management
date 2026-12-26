const express = require('express');
const c = require('../controllers/CustomerController');
const { protect, allow, authorize } = require('../middleware/auth');

const router = express.Router();
const FULL = ['owner', 'admin'];
const canView = allow({ roles: FULL, permissions: ['sales.view', 'sales.create'] });
const canEdit = allow({ roles: FULL, permissions: ['sales.create'] });

// Customers are limited to the user's shops in the controller.
router.use(protect);

router.route('/').get(canView, c.getCustomers).post(canEdit, c.createCustomer);
router.route('/:id').get(canView, c.getCustomer).put(canEdit, c.updateCustomer).delete(authorize('owner', 'admin'), c.deleteCustomer);
router.get('/:id/sales', canView, c.getCustomerSales);
router.get('/:id/statement', canView, c.getCustomerStatement);

module.exports = router;
