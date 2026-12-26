const express = require('express');
const {
  getStoreHistory,
  getShopHistory,
  getStoreInventory,
  getShopInventory,
  getMyShopsInventory,
  getInventoryStats,
  getRecentActivities,
  getAccessibleShops,
} = require('../controllers/InventoryController');
const { protect, allow } = require('../middleware/auth');
const { shopAccess, canAccessShop } = require('../middleware/shopAccess');

const router = express.Router();
const storeAccess = allow({ roles: ['owner', 'admin'], permissions: ['inventoryManagement.view'] });

router.use(protect);
router.use(shopAccess);

router.get('/accessible-shops', getAccessibleShops);

// Store (warehouse) data is not tied to a shop assignment.
router.get('/store-history/:storeId', storeAccess, getStoreHistory);
router.get('/store/:storeId', storeAccess, getStoreInventory);

// Shop data: only the user's shops (also re-checked in the controller).
router.get('/shop-history/:shopId', canAccessShop(), getShopHistory);
router.get('/shop/:shopId', canAccessShop(), getShopInventory);

router.get('/stats', getInventoryStats);
router.get('/activities', getRecentActivities);
router.get('/my-shops', getMyShopsInventory);

module.exports = router;
