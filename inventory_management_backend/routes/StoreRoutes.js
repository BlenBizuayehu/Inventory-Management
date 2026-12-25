const express = require('express');
const storeController = require('../controllers/StoreController');
const { protect, authorize, allow } = require('../middleware/auth');

const router = express.Router();

router.use(protect);

// Store (warehouse) data: owners, admins and staff whose work involves stores.
const canViewStores = allow({
  roles: ['owner', 'admin'],
  permissions: ['inventoryManagement.view', 'inventoryManagement.edit', 'purchases.create', 'purchases.edit', 'transfers.view'],
});
router.get('/', canViewStores, storeController.getAllStores);
router.get('/:id', canViewStores, storeController.getStore);
router.post('/', authorize('owner', 'admin'), storeController.createStore);
router.put('/:id', authorize('owner', 'admin'), storeController.updateStore);
router.delete('/:id', authorize('owner', 'admin'), storeController.deleteStore);

module.exports = router;
