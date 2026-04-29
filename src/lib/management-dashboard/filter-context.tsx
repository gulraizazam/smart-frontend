/**
 * Shared filter state for the Management Dashboard — from/to date pair +
 * selected branches, URL-synced so deep links reproduce the view. The
 * default window on first load is the current month (to ≥ from, both
 * local-tz YYYY-MM-DD). Downstream API calls always use `range=custom`
 * with explicit dates so we never fight the backend's timezone on preset
 * resolution.
 */

import { createContext, useCallback, useContext, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import type { FilterParams } from './api';

export type FilterState = {
  from: string;
  to: string;
  branches: number[];
};

export type FilterContextValue = {
  state: FilterState;
  committed: FilterParams;
  setDateRange: (from: string, to: string) => void;
  setBranches: (ids: number[]) => void;
};

/**
 * Exported so sibling providers (e.g. the FDM dashboard's locked-branch
 * + this-week scope) can supply their own values without duplicating
 * the panels that read this context.
 */
export const FilterContext = createContext<FilterContextValue | null>(null);

function toLocalISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Default window = 1st of this month → today (matches legacy's `this_month`). */
function thisMonthDefault(): { from: string; to: string } {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  return { from: toLocalISO(start), to: toLocalISO(now) };
}

function parseBranches(value: string | null): number[] {
  if (!value) return [];
  return value
    .split(',')
    .map((v) => Number.parseInt(v, 10))
    .filter((n) => Number.isFinite(n) && n > 0);
}

function serializeBranches(ids: number[]): string | null {
  if (!ids.length) return null;
  return ids.join(',');
}

const YYYY_MM_DD = /^\d{4}-\d{2}-\d{2}$/;

export function ManagementFiltersProvider({ children }: { children: React.ReactNode }) {
  const [searchParams, setSearchParams] = useSearchParams();

  const state: FilterState = useMemo(() => {
    const rawFrom = searchParams.get('from');
    const rawTo = searchParams.get('to');
    const fallback = thisMonthDefault();
    const validFrom = rawFrom && YYYY_MM_DD.test(rawFrom) ? rawFrom : fallback.from;
    const validTo = rawTo && YYYY_MM_DD.test(rawTo) ? rawTo : fallback.to;
    // Guard against inverted pairs (someone hand-crafts ?from>to).
    const [from, to] = validFrom <= validTo ? [validFrom, validTo] : [fallback.from, fallback.to];
    return {
      from,
      to,
      branches: parseBranches(searchParams.get('branches')),
    };
  }, [searchParams]);

  const update = useCallback(
    (mutator: (params: URLSearchParams) => void) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          mutator(next);
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const setDateRange = useCallback(
    (from: string, to: string) => {
      update((p) => {
        if (from) p.set('from', from);
        else p.delete('from');
        if (to) p.set('to', to);
        else p.delete('to');
      });
    },
    [update],
  );

  const setBranches = useCallback(
    (ids: number[]) => {
      update((p) => {
        const s = serializeBranches(ids);
        if (s) p.set('branches', s);
        else p.delete('branches');
      });
    },
    [update],
  );

  // Committed params — sent to API. Always custom range so the backend
  // uses our explicit dates rather than re-resolving a preset in its TZ.
  const committed: FilterParams = useMemo(() => {
    const base: FilterParams = { from: state.from, to: state.to };
    if (state.branches.length) base.branches = state.branches;
    return base;
  }, [state]);

  const value = useMemo<FilterContextValue>(
    () => ({ state, committed, setDateRange, setBranches }),
    [state, committed, setDateRange, setBranches],
  );

  return <FilterContext.Provider value={value}>{children}</FilterContext.Provider>;
}

export function useManagementFilters(): FilterContextValue {
  const ctx = useContext(FilterContext);
  if (!ctx) throw new Error('useManagementFilters must be used inside ManagementFiltersProvider');
  return ctx;
}
