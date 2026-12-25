const express = require('express');
const settingsController = require('../controllers/SettingsController');
const { protect, allow } = require('../middleware/auth');

const router = express.Router();

router.use(protect);

router.get('/', settingsController.getSettings);
// Changing the currency converts monetary values across the system: owner, or a user
// explicitly granted settings.edit.
router.put('/', allow({ roles: ['owner'], permissions: ['settings.edit'] }), settingsController.updateSettings);

module.exports = router;
