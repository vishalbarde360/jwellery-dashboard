import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function ProtectedRoute({ children, perm, any }) {
  const { user, loading, can } = useAuth();
  const location = useLocation();
  if (loading) return <div className="p-8 text-sm text-slate-500">Loading…</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (user.mustChangePassword && location.pathname !== '/account') return <Navigate to="/account" replace state={{ from: location }} />;
  if (perm && !can(perm)) return <div className="p-8 text-sm text-ruby">You don't have access to this page.</div>;
  if (any?.length && !any.some(can)) return <div className="p-8 text-sm text-ruby">You don't have access to this page.</div>;
  return children;
}
