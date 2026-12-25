// middleware/auth.js
const jwt = require('jsonwebtoken');
const asyncHandler = require('./async');
const User = require('../models/User');
const UserShop = require('../models/UserShop');
const ErrorResponse = require('../utils/errorResponse');
const { hasPermission } = require('../utils/access');

// Only the Authorization header is accepted. Tokens in query strings or bodies end up in
// logs, browser history and referrers.
const bearerToken = (req) => {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  return scheme === 'Bearer' && token ? token : null;
};

exports.protect = asyncHandler(async (req, res, next) => {
  const token = bearerToken(req);
  if (!token) {
    return next(new ErrorResponse('Not authorized, no token provided', 401));
  }

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    return next(new ErrorResponse('Not authorized, token failed', 401));
  }

  // passwordHash is never loaded into req.user.
  const user = await User.findById(decoded.id).select('-passwordHash').lean();
  if (!user) {
    return next(new ErrorResponse('Not authorized, user no longer exists', 401));
  }

  // Shop assignments only matter for users without full access.
  let assignedShops = [];
  if (user.role !== 'owner' && user.role !== 'admin') {
    const assignments = await UserShop.find({ user: user._id, isActive: true })
      .populate('shop', 'name location')
      .lean();
    assignedShops = assignments
      .filter(a => a.shop) // skip assignments whose shop was deleted
      .map(a => ({
        shopId: a.shop._id,
        shopName: a.shop.name,
        location: a.shop.location,
        role: a.role,
      }));
  }

  req.user = {
    ...user,
    _id: user._id,
    id: user._id,
    assignedShops,
  };
  next();
});

exports.authorize = (...roles) => (req, res, next) => {
  if (!req.user?.role) {
    return next(new ErrorResponse('User not authenticated or role not found', 401));
  }
  if (!roles.includes(req.user.role)) {
    return next(new ErrorResponse(`User role '${req.user.role}' is not authorized to access this route`, 403));
  }
  next();
};

// Allow the listed roles, or any user holding one of the listed permissions.
//   allow({ roles: ['owner', 'admin'], permissions: ['sales.create'] })
exports.allow = ({ roles = [], permissions = [] } = {}) => (req, res, next) => {
  if (!req.user?.role) {
    return next(new ErrorResponse('User not authenticated or role not found', 401));
  }
  if (roles.includes(req.user.role) || permissions.some(p => hasPermission(req.user, p))) {
    return next();
  }
  return next(new ErrorResponse('You do not have permission to perform this action', 403));
};
