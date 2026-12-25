const express = require('express');
const {
  registerUser,
  loginUser,
  getUsers,
  getUserById,
  updateUser,
  deleteUser,
  changePassword,
  uploadProfileImage,
  updateProfile,
  getMe,
} = require('../controllers/UserController');
const { protect } = require('../middleware/auth');
const { checkPermission } = require('../middleware/permissions');
const { upload, handleUploadErrors } = require('../config/multer');
const loginLimiter = require('../middleware/loginLimiter');

const router = express.Router();

// Public
router.post('/login', loginLimiter, loginUser);

// Signed-in users
router.use(protect);

router.get('/me', getMe);
router.put('/me', updateProfile);
router.post('/me/upload-image', upload.single('image'), handleUploadErrors, uploadProfileImage);
router.put('/me/change-password', changePassword);
router.post('/upload-image', upload.single('image'), handleUploadErrors, uploadProfileImage);

// User management (owner, or explicit userManagement permissions)
router.use(checkPermission('userManagement.view'));

// registerUser additionally requires the owner role.
router.post('/register', checkPermission('userManagement.create'), upload.single('image'), registerUser);
router.get('/', getUsers);
router.get('/:id', getUserById);
router.put('/:id', checkPermission('userManagement.editOthers'), upload.none(), updateUser);
router.delete('/:id', checkPermission('userManagement.deleteOthers'), deleteUser);

module.exports = router;
