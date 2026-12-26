const express = require('express');
const shopController = require('../controllers/ShopController');
const { protect, allow } = require('../middleware/auth');

const router = express.Router();
const FULL = ['owner', 'admin'];

router.use(protect);

// Reads are limited to the user's assigned shops inside the controller.
router.get('/', shopController.getAllShops);
router.get('/:id', shopController.getShop);
router.post('/', allow({ roles: FULL, permissions: ['shops.add'] }), shopController.createShop);
router.put('/:id', allow({ roles: FULL, permissions: ['shops.edit'] }), shopController.updateShop);
router.delete('/:id', allow({ roles: FULL, permissions: ['shops.delete'] }), shopController.deleteShop);

module.exports = router;
