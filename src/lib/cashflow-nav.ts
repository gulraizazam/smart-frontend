import { hasAnyPermission } from './permissions';

export type CashflowChild = {
  to: string;
  gates: readonly string[];
};

export const CASHFLOW_CHILDREN: readonly CashflowChild[] = [
  { to: '/cashflow/expenses', gates: ['cashflow_expense_view', 'cashflow_manage'] },
  { to: '/cashflow/transfers', gates: ['cashflow_transfer_view', 'cashflow_manage'] },
  {
    to: '/cashflow/vendors',
    gates: ['cashflow_vendor_view', 'cashflow_vendor_manage', 'cashflow_manage'],
  },
  {
    to: '/cashflow/staff',
    gates: ['cashflow_staff_advance_view', 'cashflow_staff_advance', 'cashflow_manage'],
  },
  { to: '/cashflow/fdm', gates: ['cashflow_fdm_view', 'cashflow_manage'] },
  { to: '/cashflow/settings', gates: ['cashflow_settings'] },
];

export function firstAllowedCashflowChild(
  permissions: string[] | undefined,
): string | null {
  for (const child of CASHFLOW_CHILDREN) {
    if (hasAnyPermission(permissions, [...child.gates])) return child.to;
  }
  return null;
}
