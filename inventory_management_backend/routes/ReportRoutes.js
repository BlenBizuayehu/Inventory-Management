// routes/reports.js
const express = require('express');
const {
  generateInventoryReport,
  generateSalesReport,
  generateTransferReport,
  generateProductMovementReport,
  getReportTypes,
} = require('../controllers/reportController');
const { protect, allow, authorize } = require('../middleware/auth');
const { shopAccess } = require('../middleware/shopAccess');
const ErrorResponse = require('../utils/errorResponse');
const { isFullAccess } = require('../utils/access');

const router = express.Router();

// The report service limits shop data to req.user.accessibleShopIds, but treats an empty
// list as "no filter". Users without full access must therefore have at least one shop.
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
// Transfer data is not shop-scoped in the report service: owners and admins only.
router.get('/transfers', authorize('owner', 'admin'), generateTransferReport);
router.get('/product-movement', generateProductMovementReport);
router.get('/types', getReportTypes);

module.exports = router;
