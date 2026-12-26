// Renders children only when the signed-in user has the permission ("area.action").
import { useAuth } from '../../context/AuthContext';
import { can } from '../../hooks/usePermissions';

const PermissionWrapper = ({ children, requiredPermission, currentUser, fallback = null }) => {
  const { currentUser: signedIn } = useAuth();
  const user = currentUser || signedIn;
  return can(user, requiredPermission) ? children : fallback;
};

export default PermissionWrapper;
