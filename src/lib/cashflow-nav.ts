import { hasAnyPermission } from './permissions';

export type CashflowChild = {
  to: string;
  gates: readonly string[];
};

export const CASHFLOW_CHILDREN: readonly CashflowChild[] = [
  { to: '/cashflow/payments', gates: ['cashflow.expense.view', 'cashflow.manage'] },
  // Cash Movements is the unified home for Transfers + Staff Advances +
  // Staff Returns + Staff-to-Staff handovers. Any of those view slugs
  // admits the user.
  {
    to: '/cashflow/movements',
    gates: [
      'cashflow.transfer.view',
      'cashflow.staff_advance.view',
      'cashflow.staff_advance.view',
      'cashflow.manage',
    ],
  },
  {
    to: '/cashflow/vendors',
    gates: ['cashflow.vendor.view', 'cashflow.vendor.manage', 'cashflow.manage'],
  },
  { to: '/cashflow/fdm', gates: ['cashflow.fdm.view', 'cashflow.manage'] },
  { to: '/cashflow/settings', gates: ['cashflow.settings.manage'] },
];

export function firstAllowedCashflowChild(
  permissions: string[] | undefined,
): string | null {
  for (const child of CASHFLOW_CHILDREN) {
    if (hasAnyPermission(permissions, [...child.gates])) return child.to;
  }
  return null;
}
