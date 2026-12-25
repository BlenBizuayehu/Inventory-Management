const express = require('express');
const storeController = require('../controllers/StoreController');
const { protect, authorize } = require('../middleware/auth');

const router = express.Router();

router.use(protect);

// Store (warehouse) names are needed across the app; changes are for owners and admins.
router.get('/', storeController.getAllStores);
router.get('/:id', storeController.getStore);
router.post('/', authorize('owner', 'admin'), storeController.createStore);
router.put('/:id', authorize('owner', 'admin'), storeController.updateStore);
router.delete('/:id', authorize('owner', 'admin'), storeController.deleteStore);

module.exports = router;
