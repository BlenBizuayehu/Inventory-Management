// middleware/permissions.js
const { hasPermission } = require('../utils/access');

exports.checkPermission = (requiredPermission) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Not authorized' });
  }
  // Owner has all permissions; everyone else needs the explicit flag. Users without a
  // permissions object are refused instead of crashing the request.
  if (hasPermission(req.user, requiredPermission)) return next();
  return res.status(403).json({
    success: false,
    message: 'You do not have permission to perform this action',
  });
};
