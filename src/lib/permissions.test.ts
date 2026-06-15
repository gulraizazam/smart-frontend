import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import {
  hasPermission,
  hasAnyPermission,
  isSuperAdminRole,
  usePermissions,
} from './permissions';
import type { AuthUser } from './auth';

const { useAuthMock } = vi.hoisted(() => ({
  useAuthMock: vi.fn<() => { user: AuthUser | null }>(),
}));

vi.mock('./auth', () => ({
  useAuth: () => useAuthMock(),
}));

describe('hasPermission', () => {
  it('returns false when permissions list is undefined (deny-by-default)', () => {
    expect(hasPermission(undefined, 'anything')).toBe(false);
  });

  it('returns true when the gate is in the list', () => {
    expect(hasPermission(['cashflow.manage'], 'cashflow.manage')).toBe(true);
  });

  it('returns false when the gate is missing from a defined list', () => {
    expect(hasPermission(['foo'], 'cashflow.manage')).toBe(false);
    expect(hasPermission([], 'cashflow.manage')).toBe(false);
  });
});

describe('hasAnyPermission', () => {
  it('returns false when permissions list is undefined (deny-by-default)', () => {
    expect(hasAnyPermission(undefined, ['a', 'b'])).toBe(false);
  });

  it('returns true when any gate is held', () => {
    expect(hasAnyPermission(['b'], ['a', 'b'])).toBe(true);
  });

  it('returns false when none of the gates are held', () => {
    expect(hasAnyPermission(['c'], ['a', 'b'])).toBe(false);
  });
});

describe('isSuperAdminRole', () => {
  it('matches the canonical super-admin role regardless of separators/case', () => {
    expect(isSuperAdminRole('Super Admin')).toBe(true);
    expect(isSuperAdminRole('Super-Admin')).toBe(true);
    expect(isSuperAdminRole('super-admin')).toBe(true);
    expect(isSuperAdminRole('SUPERADMIN')).toBe(true);
    expect(isSuperAdminRole('super_admin')).toBe(true);
  });

  it('does not match roles that merely contain "super"', () => {
    // Regression: "CSR Supervisor" contains the substring "super" but is a
    // normal role — it must NOT bypass permission gates (was leaking the
    // entire sidebar before the exact-match fix).
    expect(isSuperAdminRole('CSR Supervisor')).toBe(false);
    expect(isSuperAdminRole('Supervisor')).toBe(false);
    expect(isSuperAdminRole('Super User')).toBe(false);
  });

  it('does not match other roles', () => {
    expect(isSuperAdminRole('Admin')).toBe(false);
    expect(isSuperAdminRole('Doctor')).toBe(false);
    expect(isSuperAdminRole('')).toBe(false);
    expect(isSuperAdminRole(undefined)).toBe(false);
    expect(isSuperAdminRole(null)).toBe(false);
  });
});

describe('usePermissions', () => {
  beforeEach(() => {
    useAuthMock.mockReset();
  });

  it('grants every gate to a super admin regardless of permissions list', () => {
    // Server-side Gate::before bypass; serialized permissions array may be
    // empty even for a super admin, so the hook must short-circuit on role.
    useAuthMock.mockReturnValue({
      user: {
        id: 1,
        name: 'Super',
        email: 's@x',
        role: 'Super Admin',
        permissions: [],
      } as AuthUser,
    });
    const { result } = renderHook(() => usePermissions());
    expect(result.current.isSuperAdmin).toBe(true);
    expect(result.current.has('cashflow.expense.view')).toBe(true);
    expect(result.current.has('any_gate_at_all')).toBe(true);
    expect(result.current.hasAny(['cashflow.manage', 'cashflow.expense.view'])).toBe(true);
  });

  it('respects the permissions list for non-super-admin users', () => {
    useAuthMock.mockReturnValue({
      user: {
        id: 2,
        name: 'Manager',
        email: 'm@x',
        role: 'Branch Manager',
        permissions: ['cashflow.manage'],
      } as AuthUser,
    });
    const { result } = renderHook(() => usePermissions());
    expect(result.current.isSuperAdmin).toBe(false);
    expect(result.current.has('cashflow.manage')).toBe(true);
    expect(result.current.has('cashflow.expense.view')).toBe(false);
    expect(result.current.hasAny(['cashflow.manage', 'nope'])).toBe(true);
    expect(result.current.hasAny(['nope', 'also.nope'])).toBe(false);
    expect(result.current.list).toEqual(['cashflow.manage']);
  });

  it('denies every gate (without crashing) when no user is signed in at all', () => {
    // Logged-out / session-expired render: `user` is null, so the hook
    // must survive the optional chains and land on deny-by-default.
    useAuthMock.mockReturnValue({ user: null });
    const { result } = renderHook(() => usePermissions());
    expect(result.current.isSuperAdmin).toBe(false);
    expect(result.current.has('any_gate')).toBe(false);
    expect(result.current.hasAny(['a', 'b'])).toBe(false);
    expect(result.current.list).toBeUndefined();
  });

  it('denies every gate when permissions list is missing (deny-by-default)', () => {
    useAuthMock.mockReturnValue({
      user: { id: 3, name: 'Legacy', email: 'l@x', role: 'Member' } as AuthUser,
    });
    const { result } = renderHook(() => usePermissions());
    expect(result.current.isSuperAdmin).toBe(false);
    expect(result.current.has('any_gate')).toBe(false);
    expect(result.current.list).toBeUndefined();
  });
});
