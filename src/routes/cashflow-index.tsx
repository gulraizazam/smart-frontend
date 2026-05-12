import { Navigate } from 'react-router';
import { useAuth } from '@/lib/auth';
import { firstAllowedCashflowChild } from '@/lib/cashflow-nav';

export default function CashflowIndex() {
  const { user } = useAuth();
  const perms = Array.isArray(user?.permissions) ? user.permissions : undefined;
  const target = firstAllowedCashflowChild(perms);
  return <Navigate to={target ?? '/'} replace />;
}
