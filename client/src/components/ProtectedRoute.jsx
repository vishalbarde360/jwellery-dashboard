import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function ProtectedRoute({ children, perm, any, allowRoles, denyRoles = [] }) {
  const { user, loading, can } = useAuth();
  if (loading) return <div className="p-8 text-sm text-slate-500">Loading…</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (allowRoles?.length && !allowRoles.includes(user.role)) return <div className="p-8 text-sm text-ruby">You don't have access to this page.</div>;
  if (denyRoles.includes(user.role)) return <div className="p-8 text-sm text-ruby">You don't have access to this page.</div>;
  if (perm && !can(perm)) return <div className="p-8 text-sm text-ruby">You don't have access to this page.</div>;
  if (any?.length && !any.some(can)) return <div className="p-8 text-sm text-ruby">You don't have access to this page.</div>;
  return children;
}
