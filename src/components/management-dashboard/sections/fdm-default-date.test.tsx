// test-sync: no-subject — behaviour-scoped test (covers a feature flow, not one source file)
import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';
import { FilterContext, type FilterContextValue } from '@/lib/management-dashboard/filter-context';
import { useDefaultFdmDateToToday } from './fdm';

/**
 * The FDM dashboard should open on Today. These pin that the seed fires
 * with today/today when no date is in the URL, and stays out of the way
 * when the operator deep-links an explicit range.
 */

function todayIso(): string {
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(
    t.getDate(),
  ).padStart(2, '0')}`;
}

function wrapper(initialUrl: string, setDateRange: FilterContextValue['setDateRange']) {
  const value: FilterContextValue = {
    state: { from: '2026-06-01', to: '2026-06-30', branches: [] },
    committed: { from: '2026-06-01', to: '2026-06-30' },
    setDateRange,
    setBranches: vi.fn(),
  };
  return ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[initialUrl]}>
      <FilterContext.Provider value={value}>{children}</FilterContext.Provider>
    </MemoryRouter>
  );
}

describe('useDefaultFdmDateToToday', () => {
  it('seeds today/today when the URL has no date range', () => {
    const setDateRange = vi.fn();
    renderHook(() => useDefaultFdmDateToToday(), {
      wrapper: wrapper('/dashboard?section=fdm', setDateRange),
    });

    const t = todayIso();
    expect(setDateRange).toHaveBeenCalledTimes(1);
    expect(setDateRange).toHaveBeenCalledWith(t, t);
  });

  it('does not override an explicit range from the URL', () => {
    const setDateRange = vi.fn();
    renderHook(() => useDefaultFdmDateToToday(), {
      wrapper: wrapper('/dashboard?section=fdm&from=2026-05-01&to=2026-05-31', setDateRange),
    });

    expect(setDateRange).not.toHaveBeenCalled();
  });

  it('seeds only once per mount', () => {
    const setDateRange = vi.fn();
    const { rerender } = renderHook(() => useDefaultFdmDateToToday(), {
      wrapper: wrapper('/dashboard?section=fdm', setDateRange),
    });
    rerender();
    rerender();

    expect(setDateRange).toHaveBeenCalledTimes(1);
  });
});
