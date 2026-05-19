import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

/**
 * Pins the CRM-wide single-centre lock: when the user is assigned exactly
 * one centre, every centre filter must default to it AND refuse changes
 * (so a "Reset" button can't widen scope back to "All centres").
 */

const { useAuthMock } = vi.hoisted(() => ({
  useAuthMock: vi.fn<() => { user: unknown }>(),
}));

vi.mock('@/lib/auth', () => ({ useAuth: useAuthMock }));

import { useAssignedCentres } from './use-assigned-centres';
import { useCentreFilterState } from './use-centre-filter-state';

function setUser(assigned_centre_ids: number[] | null | undefined) {
  useAuthMock.mockReturnValue({ user: { id: 1, assigned_centre_ids } });
}

afterEach(() => useAuthMock.mockReset());

describe('useAssignedCentres', () => {
  it('flags a single assigned centre', () => {
    setUser([42]);
    const { result } = renderHook(() => useAssignedCentres());
    expect(result.current.isSingleCentre).toBe(true);
    expect(result.current.singleCentreId).toBe(42);
  });

  it('does not lock for company-wide (null) or multi-centre users', () => {
    setUser(null);
    expect(renderHook(() => useAssignedCentres()).result.current.isSingleCentre).toBe(false);

    setUser([1, 2, 3]);
    const multi = renderHook(() => useAssignedCentres()).result.current;
    expect(multi.isSingleCentre).toBe(false);
    expect(multi.singleCentreId).toBeNull();
  });

  it('treats a legacy payload without the field as no-lock', () => {
    setUser(undefined);
    expect(renderHook(() => useAssignedCentres()).result.current.isSingleCentre).toBe(false);
  });
});

describe('useCentreFilterState', () => {
  it('defaults to the single centre and is locked + unchangeable', () => {
    setUser([7]);
    const { result } = renderHook(() => useCentreFilterState());

    expect(result.current.centreIds).toEqual([7]);
    expect(result.current.centresLocked).toBe(true);

    // A "Reset filters" passing [] must NOT widen scope.
    act(() => result.current.setCentreIds([]));
    expect(result.current.centreIds).toEqual([7]);

    // Neither can it be pointed at another centre.
    act(() => result.current.setCentreIds([99]));
    expect(result.current.centreIds).toEqual([7]);
  });

  it('reconciles to the single centre when it arrives after the cached boot', () => {
    // Render 1: cached user with no assigned_centre_ids (legacy payload).
    setUser(undefined);
    const { result, rerender } = renderHook(() => useCentreFilterState());
    expect(result.current.centreIds).toEqual([]);
    expect(result.current.centresLocked).toBe(false);

    // /api/user refresh resolves → user now reports a single centre.
    setUser([7]);
    rerender();

    expect(result.current.centresLocked).toBe(true);
    expect(result.current.centreIds).toEqual([7]);
  });

  it('behaves like free multi-select when not single-centre', () => {
    setUser(null);
    const { result } = renderHook(() => useCentreFilterState());

    expect(result.current.centreIds).toEqual([]);
    expect(result.current.centresLocked).toBe(false);

    act(() => result.current.setCentreIds([3, 5]));
    expect(result.current.centreIds).toEqual([3, 5]);

    act(() => result.current.setCentreIds([]));
    expect(result.current.centreIds).toEqual([]);
  });
});
