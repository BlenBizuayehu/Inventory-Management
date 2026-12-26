const express = require('express');
const batchController = require('../controllers/BatchController');
const { protect, allow } = require('../middleware/auth');

const router = express.Router();
const FULL = ['owner', 'admin'];

router.use(protect);

router.get('/', allow({ roles: FULL, permissions: ['inventoryManagement.view'] }), batchController.getBatches);
router.get('/:batchId/locations', allow({ roles: FULL, permissions: ['inventoryManagement.view'] }), batchController.getBatchLocations);

// Placing stock changes store inventory.
router.post('/placements', allow({ roles: FULL, permissions: ['inventoryManagement.edit'] }), batchController.createBatchPlacements);
router.get('/placements', allow({ roles: FULL, permissions: ['inventoryManagement.view', 'purchases.view'] }), batchController.getPlacementsByInvoice);

module.exports = router;
