// routes/reports.js
const express = require('express');
const {
  generateInventoryReport,
  generateSalesReport,
  generateProfitReport,
  generateTransferReport,
  generateProductMovementReport,
  getReportTypes,
} = require('../controllers/reportController');
const { protect, allow } = require('../middleware/auth');
const { shopAccess } = require('../middleware/shopAccess');
const ErrorResponse = require('../utils/errorResponse');
const { isFullAccess } = require('../utils/access');

const router = express.Router();

// Reports are limited to the user's shops in the report service. Users without full access
// and without any shop have nothing to report on.
const requireShopAssignment = (req, res, next) => {
  if (isFullAccess(req.user)) return next();
  if (!req.user.accessibleShopIds || req.user.accessibleShopIds.length === 0) {
    return next(new ErrorResponse('No shop assigned: reports are not available', 403));
  }
  next();
};

router.use(protect);
router.use(allow({ roles: ['owner', 'admin'], permissions: ['reports.view'] }));
router.use(shopAccess);
router.use(requireShopAssignment);

router.get('/inventory', generateInventoryReport);
router.get('/sales', generateSalesReport);
router.get('/profit', generateProfitReport);
// Transfers into the user's shops only (scoped in the report service).
router.get('/transfers', generateTransferReport);
router.get('/product-movement', generateProductMovementReport);
router.get('/types', getReportTypes);

module.exports = router;
