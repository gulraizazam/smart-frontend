import { describe, it, expect } from 'vitest';
import { firstAllowedCashflowChild, CASHFLOW_CHILDREN } from './cashflow-nav';

describe('firstAllowedCashflowChild', () => {
  it('returns the first child for a user with cashflow_manage (covers all)', () => {
    expect(firstAllowedCashflowChild(['cashflow_manage'])).toBe('/cashflow/payments');
  });

  it('returns the matching child when only a later gate is held', () => {
    expect(firstAllowedCashflowChild(['cashflow_fdm_view'])).toBe('/cashflow/fdm');
    expect(firstAllowedCashflowChild(['cashflow_settings'])).toBe('/cashflow/settings');
  });

  it('walks the list in order — payments wins over movements when both granted', () => {
    expect(
      firstAllowedCashflowChild(['cashflow_transfer_view', 'cashflow_expense_view']),
    ).toBe('/cashflow/payments');
  });

  it('routes users with only transfer or staff slugs to the unified movements page', () => {
    expect(firstAllowedCashflowChild(['cashflow_transfer_view'])).toBe('/cashflow/movements');
    expect(firstAllowedCashflowChild(['cashflow_staff_advance_view'])).toBe('/cashflow/movements');
    expect(firstAllowedCashflowChild(['cashflow_staff_advance'])).toBe('/cashflow/movements');
  });

  it('returns null when no cashflow permission is held', () => {
    expect(firstAllowedCashflowChild([])).toBeNull();
    expect(firstAllowedCashflowChild(['some_unrelated_perm'])).toBeNull();
  });

  it('returns the first child when permissions array is undefined (legacy fallback)', () => {
    // hasAnyPermission returns true for undefined input — preserves pre-permissions behavior.
    expect(firstAllowedCashflowChild(undefined)).toBe('/cashflow/payments');
  });

  it('every child route is registered under /cashflow/', () => {
    for (const child of CASHFLOW_CHILDREN) {
      expect(child.to.startsWith('/cashflow/')).toBe(true);
    }
  });
});
