const express = require('express');
const {
  createTransfer,
  getTransfers,
  getLocations,
  updateTransfer,
  deleteTransfer,
  getTransfer,
  getTransferHistory,
  getHistoricalTransfers,
  correctTransfer,
} = require('../controllers/TransferController');
const { protect, authorize, allow } = require('../middleware/auth');

const router = express.Router();
const canView = allow({ roles: ['owner', 'admin'], permissions: ['transfers.view'] });

router.use(protect);

// Reads are limited to transfers into the user's shops in the controller.
router.route('/')
  .get(canView, getTransfers)
  .post(authorize('admin', 'owner'), createTransfer);

router.get('/locations', canView, getLocations);
router.get('/historical', canView, getHistoricalTransfers);

router.route('/:id')
  .get(canView, getTransfer)
  .put(authorize('admin', 'owner'), updateTransfer)
  .delete(authorize('admin', 'owner'), deleteTransfer);

router.get('/:id/history', canView, getTransferHistory);
// Same roles as editing a transfer.
router.post('/:id/correction', authorize('admin', 'owner'), correctTransfer);

module.exports = router;
