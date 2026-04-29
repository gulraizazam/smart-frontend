import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { api } from '@/lib/api';

/**
 * Standard datatable response shape used by Laravel "/datatable" endpoints.
 * Custom shapes can still call `useQuery` directly — this hook only fits
 * the routes whose backends follow the conventional envelope.
 */
export interface DatatableResponse<TRow, TPerms = unknown, TFilterValues = unknown> {
  data: TRow[];
  permissions?: TPerms;
  filter_values?: TFilterValues;
  meta: {
    field?: string;
    page: number;
    pages: number;
    perpage: number;
    total: number;
    sort?: string;
  };
}

export type SortDir = 'asc' | 'desc';
export interface DataTableSort {
  field: string;
  dir: SortDir;
}

/**
 * Controlled-mode pagination state. Pass this when page/perPage live
 * outside the component (Redux slice, URL params, parent state). When
 * omitted, the hook owns its own pagination via `useState`.
 *
 * In controlled mode the hook does NOT auto-reset page on filter changes
 * — the external store is expected to handle that (the Redux slices in
 * this project already reset page=1 inside their filter reducers).
 */
export interface DataTablePagination {
  page: number;
  perPage: number;
  onPageChange: (page: number) => void;
  onPerPageChange: (perPage: number) => void;
}

export interface UseDataTableOptions {
  /** Feature name used as the first segment of the React Query key (e.g. "bundles"). */
  feature: string;
  /** API path for the datatable POST (e.g. "/api/bundles/datatable"). */
  endpoint: string;
  /** Body sent under `query.search` — the conventional Laravel filter shape. */
  search?: Record<string, unknown>;
  /**
   * Optional column sort. When provided, the body gains a top-level
   * `sort: { field, sort: dir }` sibling to `pagination` and `query` —
   * matching the Laravel convention used by routes like users, doctors,
   * and hr-employees. Sort changes are folded into the query key
   * automatically; you do NOT need to repeat them in `filterDeps`.
   */
  sort?: DataTableSort;
  /**
   * Additional dependencies that should re-key the query and reset the page
   * to 1 when they change. Include every value referenced inside `search`
   * (the hook can't infer this from the object identity since callers
   * usually rebuild the object on every render). Sort is handled separately
   * — do not include it here.
   */
  filterDeps: ReadonlyArray<unknown>;
  /** Initial rows per page. Default 25. Ignored in controlled mode. */
  defaultPerPage?: number;
  /** Initial page. Default 1. Ignored in controlled mode. */
  defaultPage?: number;
  /** Set to false to keep the query disabled until preconditions are met. */
  enabled?: boolean;
  /**
   * Controlled pagination — pass when page/perPage live in Redux or another
   * external store. See `DataTablePagination`.
   */
  pagination?: DataTablePagination;
}

export interface UseDataTableResult<TRow, TPerms = unknown, TFilterValues = unknown> {
  /** Raw React Query result for callers that need `error`, `refetch`, etc. */
  query: UseQueryResult<DatatableResponse<TRow, TPerms, TFilterValues>, Error>;
  /** Convenience: `query.data?.data ?? []`. */
  rows: TRow[];
  meta: DatatableResponse<TRow, TPerms, TFilterValues>['meta'] | undefined;
  total: number;
  totalPages: number;
  permissions: TPerms | undefined;
  filterValues: TFilterValues | undefined;
  isLoading: boolean;
  isFetching: boolean;
  page: number;
  perPage: number;
  setPage: (page: number) => void;
  setPerPage: (perPage: number) => void;
}

/**
 * Standard datatable hook for paginated list routes. Owns page + per-page
 * state by default; pass `pagination` for controlled mode (Redux-backed
 * routes). Resets to page 1 when filters or sort change in uncontrolled
 * mode; controlled callers handle reset in their store. Wraps the React
 * Query call with `keepPreviousData` so pagination feels snappy.
 *
 * Replaces the 12+ lines of `useState(page) + useState(perPage) +
 * useEffect(reset on filter change) + useQuery({ keepPreviousData,
 * queryKey, queryFn })` boilerplate that every list route reimplements.
 *
 * Usage:
 *
 *   // Uncontrolled (most routes):
 *   const dt = useDataTable<BundleRow, Permissions>({
 *     feature: 'bundles',
 *     endpoint: '/api/bundles/datatable',
 *     search: { name: debouncedSearch || undefined, status: statusFilter || undefined },
 *     filterDeps: [debouncedSearch, statusFilter],
 *   });
 *
 *   // With sort (users / doctors / hr-employees pattern):
 *   const dt = useDataTable<UserRow, Permissions>({
 *     feature: 'users',
 *     endpoint: '/api/users/datatable',
 *     search: { ... },
 *     filterDeps: [...],
 *     sort: { field: sortField, dir: sortDir },
 *   });
 *
 *   // Controlled (Redux-backed):
 *   const { page, perPage } = useAppSelector((s) => s.users);
 *   const dt = useDataTable<UserRow, Permissions>({
 *     feature: 'users',
 *     endpoint: '/api/users/datatable',
 *     search: { ... },
 *     filterDeps: [...],
 *     sort: { field: sort.field, dir: sort.dir },
 *     pagination: {
 *       page, perPage,
 *       onPageChange: (p) => dispatch(setPage(p)),
 *       onPerPageChange: (p) => dispatch(setPerPage(p)),
 *     },
 *   });
 */
export function useDataTable<TRow, TPerms = unknown, TFilterValues = unknown>(
  options: UseDataTableOptions,
): UseDataTableResult<TRow, TPerms, TFilterValues> {
  const {
    feature,
    endpoint,
    search,
    sort,
    filterDeps,
    defaultPerPage = 25,
    defaultPage = 1,
    enabled = true,
    pagination,
  } = options;

  // Always allocate internal state so the hook order stays stable across
  // renders even if `pagination` flips between defined/undefined (it
  // shouldn't in practice, but rules-of-hooks demand we don't conditional).
  const [internalPage, setInternalPage] = useState(defaultPage);
  const [internalPerPage, setInternalPerPage] = useState(defaultPerPage);

  const isControlled = pagination !== undefined;
  const page = isControlled ? pagination.page : internalPage;
  const perPage = isControlled ? pagination.perPage : internalPerPage;
  const setPage = isControlled ? pagination.onPageChange : setInternalPage;
  const setPerPage = isControlled ? pagination.onPerPageChange : setInternalPerPage;

  // Reset to page 1 whenever filters, sort, or per-page change — otherwise
  // users land on an out-of-range page after narrowing the result set or
  // re-sorting. Controlled callers are expected to handle reset in their
  // own store (Redux filter actions in this project already do).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!isControlled) setInternalPage(1);
  }, [...filterDeps, sort?.field, sort?.dir, perPage]);

  const query = useQuery<DatatableResponse<TRow, TPerms, TFilterValues>, Error>({
    enabled,
    queryKey: [feature, 'datatable', page, perPage, ...filterDeps, sort?.field, sort?.dir],
    placeholderData: keepPreviousData,
    queryFn: () =>
      api.post<DatatableResponse<TRow, TPerms, TFilterValues>>(
        endpoint,
        {
          pagination: { page, perpage: perPage },
          ...(sort ? { sort: { field: sort.field, sort: sort.dir } } : {}),
          query: { search: search ?? {} },
        },
        { raw: true },
      ),
  });

  const data = query.data;
  const rows = data?.data ?? [];
  const meta = data?.meta;
  const total = meta?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / perPage));

  return {
    query,
    rows,
    meta,
    total,
    totalPages,
    permissions: data?.permissions,
    filterValues: data?.filter_values,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    page,
    perPage,
    setPage,
    setPerPage,
  };
}
