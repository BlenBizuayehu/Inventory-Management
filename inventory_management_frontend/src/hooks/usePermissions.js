// src/hooks/usePermissions.js
import { useContext } from 'react';
import { AuthContext } from '../context/AuthContext';

// Mirrors the backend rules: owners can do everything; admins have the business areas but
// need explicit flags for user management and settings changes; staff only what their
// permission flags allow. The server always re-checks.
const adminNeedsFlag = (category, action) => category === 'userManagement' || (category === 'settings' && action === 'edit');

export const can = (user, permission) => {
  if (!user) return false;
  if (user.role === 'owner') return true;
  if (permission.startsWith('role:')) return permission.slice(5).split('|').includes(user.role);
  const [category, action] = String(permission).split('.');
  if (user.role === 'admin' && !adminNeedsFlag(category, action)) return true;
  return user.permissions?.[category]?.[action] === true;
};

export const usePermissions = () => {
  const { currentUser } = useContext(AuthContext);

  const hasPermission = (category, action) => {
    if (!currentUser) return false;
    if (currentUser.role === 'owner') return true;
    // Handle nested permissions (like editSelf/editOthers)
    if (action === 'edit' && category === 'userManagement') {
      return Boolean(currentUser.permissions?.userManagement?.editSelf || currentUser.permissions?.userManagement?.editOthers);
    }
    if (action === 'delete' && category === 'userManagement') {
      return Boolean(currentUser.permissions?.userManagement?.deleteSelf || currentUser.permissions?.userManagement?.deleteOthers);
    }
    return can(currentUser, `${category}.${action}`);
  };

  // "a.b" strings; true when every one is allowed / when any one is allowed.
  const hasAllPermissions = (list) => list.every((p) => can(currentUser, p));
  const hasAnyPermission = (list) => list.length === 0 || list.some((p) => can(currentUser, p));

  const canEdit = (category, resourceOwnerId) => {
    if (!currentUser) return false;
    if (currentUser.role === 'owner') return true;
    const isOwner = currentUser._id === resourceOwnerId;
    return Boolean(currentUser.permissions?.[category]?.editOthers || (currentUser.permissions?.[category]?.editSelf && isOwner));
  };

  const canDelete = (category, resourceOwnerId) => {
    if (!currentUser) return false;
    if (currentUser.role === 'owner') return true;
    const isOwner = currentUser._id === resourceOwnerId;
    return Boolean(currentUser.permissions?.[category]?.deleteOthers || (currentUser.permissions?.[category]?.deleteSelf && isOwner));
  };

  return { currentUser, hasPermission, hasAllPermissions, hasAnyPermission, canEdit, canDelete };
};
