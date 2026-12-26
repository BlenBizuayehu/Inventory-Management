// Requires a signed-in user and, optionally, at least one of the given permissions.
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { currentToken } from '../../utils/session';
import { usePermissions } from '../../hooks/usePermissions';
import { StatusMessage } from './StatusMessage';

const ProtectedRoute = ({ children, any = [] }) => {
  const location = useLocation();
  const { currentUser, loading } = useAuth();
  const { hasAnyPermission } = usePermissions();

  if (!currentToken()) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  if (loading && !currentUser) return <StatusMessage type="loading">Loading…</StatusMessage>;
  if (!hasAnyPermission(any)) {
    return (
      <StatusMessage type="error" title="Not authorized">
        Your account does not have access to this page. Ask an owner or administrator if you need it.
      </StatusMessage>
    );
  }
  return children;
};

export default ProtectedRoute;
