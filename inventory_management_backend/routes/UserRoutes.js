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
const { imageUpload, uploadErrors } = require('../config/uploads');
const loginLimiter = require('../middleware/loginLimiter');

const router = express.Router();

// Public
router.post('/login', loginLimiter, loginUser);

// Signed-in users
router.use(protect);

router.get('/me', getMe);
router.put('/me', updateProfile);
router.post('/me/upload-image', uploadProfileImage); // disabled (503), see UserController
router.put('/me/change-password', changePassword);
router.post('/upload-image', uploadProfileImage); // disabled (503)

// User management (owner, or explicit userManagement permissions)
router.use(checkPermission('userManagement.view'));

// registerUser additionally requires the owner role.
// A profile photo sent with the form is ignored (kept in memory only, never stored).
router.post('/register', checkPermission('userManagement.create'), imageUpload.single('image'), uploadErrors, registerUser);
router.get('/', getUsers);
router.get('/:id', getUserById);
router.put('/:id', checkPermission('userManagement.editOthers'), imageUpload.none(), uploadErrors, updateUser);
router.delete('/:id', checkPermission('userManagement.deleteOthers'), deleteUser);

module.exports = router;
