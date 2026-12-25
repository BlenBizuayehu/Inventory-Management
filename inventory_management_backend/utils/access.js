// Server-side access rules shared by routes and controllers.
//
// Roles:
//   owner  - everything.
//   admin  - business operations that were already open to admins (and new routes that
//            protect the same kind of data). User management still needs explicit
//            userManagement permissions, as before.
//   staff  - only what their explicit permissions allow, and only in the shops they are
//            assigned to (UserShop, isActive).

const ErrorResponse = require('./errorResponse');

const FULL_ACCESS_ROLES = ['owner', 'admin'];

const isFullAccess = (user) => Boolean(user && FULL_ACCESS_ROLES.includes(user.role));

// "sales.create" -> user.permissions.sales.create === true. Owners have every permission.
const hasPermission = (user, permission) => {
  if (!user) return false;
  if (user.role === 'owner') return true;
  const [area, action] = String(permission).split('.');
  return Boolean(user.permissions && user.permissions[area] && user.permissions[area][action] === true);
};

// Shop ids the user may see, as strings, or null when every shop is accessible.
const accessibleShopIds = (user) => {
  if (isFullAccess(user)) return null;
  return (user.assignedShops || []).map(s => String(s.shopId));
};

const canAccessShop = (user, shopId) => {
  if (isFullAccess(user)) return true;
  if (!shopId) return false;
  return accessibleShopIds(user).includes(String(shopId));
};

const assertShopAccess = (user, shopId) => {
  if (!shopId) throw new ErrorResponse('Shop ID is required', 400);
  if (!canAccessShop(user, shopId)) throw new ErrorResponse('Not authorized to access this shop', 403);
};

// Mongo filter limiting a query to the user's shops. Users without assignments match nothing.
const shopScope = (user, field = 'shop') => {
  const ids = accessibleShopIds(user);
  if (ids === null) return {};
  return { [field]: { $in: ids } };
};

module.exports = {
  FULL_ACCESS_ROLES,
  isFullAccess,
  hasPermission,
  accessibleShopIds,
  canAccessShop,
  assertShopAccess,
  shopScope,
};
