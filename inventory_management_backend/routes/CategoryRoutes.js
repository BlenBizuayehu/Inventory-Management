const express = require('express');
const { createCategory, getCategories, updateCategory, deleteCategory } = require('../controllers/CategoryController');
const { protect, allow } = require('../middleware/auth');

const router = express.Router();
const FULL = ['owner', 'admin'];

router.use(protect);

router.get('/', getCategories);
router.post('/', allow({ roles: FULL, permissions: ['categories.add'] }), createCategory);
router.put('/:id', allow({ roles: FULL, permissions: ['categories.edit'] }), updateCategory);
router.delete('/:id', allow({ roles: FULL, permissions: ['categories.delete'] }), deleteCategory);

module.exports = router;
