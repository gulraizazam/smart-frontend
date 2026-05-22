import { describe, it, expect } from 'vitest';
import { firstAllowedCashflowChild, CASHFLOW_CHILDREN } from './cashflow-nav';

describe('firstAllowedCashflowChild', () => {
  it('returns the first child for a user with cashflow_manage (covers all)', () => {
    expect(firstAllowedCashflowChild(['cashflow.manage'])).toBe('/cashflow/payments');
  });

  it('returns the matching child when only a later gate is held', () => {
    expect(firstAllowedCashflowChild(['cashflow.fdm.view'])).toBe('/cashflow/fdm');
    expect(firstAllowedCashflowChild(['cashflow.settings.manage'])).toBe('/cashflow/settings');
  });

  it('walks the list in order — payments wins over movements when both granted', () => {
    expect(
      firstAllowedCashflowChild(['cashflow.transfer.view', 'cashflow.expense.view']),
    ).toBe('/cashflow/payments');
  });

  it('routes users with only transfer or staff slugs to the unified movements page', () => {
    expect(firstAllowedCashflowChild(['cashflow.transfer.view'])).toBe('/cashflow/movements');
    expect(firstAllowedCashflowChild(['cashflow.staff_advance.view'])).toBe('/cashflow/movements');
    expect(firstAllowedCashflowChild(['cashflow.staff_advance.view'])).toBe('/cashflow/movements');
  });

  it('returns null when no cashflow permission is held', () => {
    expect(firstAllowedCashflowChild([])).toBeNull();
    expect(firstAllowedCashflowChild(['some_unrelated_perm'])).toBeNull();
  });

  it('returns null when permissions array is undefined (deny-by-default)', () => {
    // hasAnyPermission denies on undefined input; backend always emits the
    // permission list now, so missing means "not loaded yet" — show nothing.
    expect(firstAllowedCashflowChild(undefined)).toBeNull();
  });

  it('every child route is registered under /cashflow/', () => {
    for (const child of CASHFLOW_CHILDREN) {
      expect(child.to.startsWith('/cashflow/')).toBe(true);
    }
  });
});
