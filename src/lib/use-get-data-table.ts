import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { DataTablePagination } from '@/lib/use-data-table';

/**
 * Response envelope for GET-style index endpoints. Matches the shape used
 * by `/api/regions`, `/api/cities`, `/api/towns`, `/api/centres`, etc.:
 *
 *   { items: TRow[], meta: { total, last_page, current_page, per_page, ... } }
 *
 * Different field names from the POST datatable shape — `items` instead of
 * `data`, `last_page` instead of `pages`. The hook normalises these so
 * callers consume the same `rows` / `total` / `totalPages` regardless of
 * which endpoint family they're on.
 */
export interface GetDataTableResponse<TRow, TFilterValues = unknown> {
  items: TRow[];
  filter_values?: TFilterValues;
  meta: {
    total: number;
    last_page: number;
    current_page?: number;
    per_page?: number;
    [k: string]: unknown;
  };
}

export interface UseGetDataTableOptions {
  /** Feature name used as the first segment of the React Query key (e.g. "regions"). */
  feature: string;
  /** API path WITHOUT query string (e.g. "/api/regions"). The hook appends `?page=…&per_page=…`. */
  endpoint: string;
  /**
   * Filter values to forward as query-string params. `undefined` / `null` /
   * `''` entries are dropped automatically — pass `search || undefined` and
   * `status || undefined` so empty filters don't end up on the URL. Keys
   * become parameter names verbatim, so use the backend's casing
   * (typically snake_case).
   */
  params?: Record<string, string | number | undefined | null>;
  /**
   * Dependencies that should re-key the query and reset the page to 1.
   * Mirrors `useDataTable`'s `filterDeps` — include every value referenced
   * by `params`.
   */
  filterDeps: ReadonlyArray<unknown>;
  /** Default 25. Ignored in controlled mode. */
  defaultPerPage?: number;
  /** Default 1. Ignored in controlled mode. */
  defaultPage?: number;
  /** Disable until preconditions are met. */
  enabled?: boolean;
  /**
   * Override the per-page param name. Most routes use `per_page` (default);
   * some legacy endpoints expect `perpage` or `limit`.
   */
  perPageParam?: string;
  /**
   * Controlled pagination — pass when page/perPage live in Redux or
   * another external store. Same shape as `useDataTable`'s `pagination`
   * option; see its JSDoc for behavior.
   */
  pagination?: DataTablePagination;
}

export interface UseGetDataTableResult<TRow, TFilterValues = unknown> {
  query: UseQueryResult<GetDataTableResponse<TRow, TFilterValues>, Error>;
  rows: TRow[];
  meta: GetDataTableResponse<TRow, TFilterValues>['meta'] | undefined;
  total: number;
  totalPages: number;
  filterValues: TFilterValues | undefined;
  isLoading: boolean;
  isFetching: boolean;
  page: number;
  perPage: number;
  setPage: (page: number) => void;
  setPerPage: (perPage: number) => void;
}

/**
 * GET-style sibling of `useDataTable`. Same external contract (rows /
 * total / totalPages / page / perPage), different transport: builds a
 * URL with `URLSearchParams` and consumes the `{ items, meta.last_page }`
 * envelope.
 *
 * Use this when the route's backend is a conventional Laravel resource
 * controller (`Route::apiResource`) instead of a custom POST `/datatable`
 * action. The audit found this pattern in regions, cities, towns,
 * centres, lead-sources, machine-types, resources, sms-templates,
 * operator-settings, hr-recruitment, invoices, and a few others.
 *
 * Usage:
 *
 *   const dt = useGetDataTable<Region>({
 *     feature: 'regions',
 *     endpoint: '/api/regions',
 *     params: { search: search || undefined, status: status || undefined },
 *     filterDeps: [search, status],
 *   });
 *   const { rows, total, totalPages, page, perPage, setPage, setPerPage } = dt;
 *
 * Note: `meta.last_page` is preferred over `Math.ceil(total / perPage)`
 * because some endpoints' totals lag behind the actual page count when
 * filters change (server-side caching, deleted-row inflight, etc.). When
 * `last_page` is missing the hook falls back to the computed value.
 */
export function useGetDataTable<TRow, TFilterValues = unknown>(
  options: UseGetDataTableOptions,
): UseGetDataTableResult<TRow, TFilterValues> {
  const {
    feature,
    endpoint,
    params,
    filterDeps,
    defaultPerPage = 25,
    defaultPage = 1,
    enabled = true,
    perPageParam = 'per_page',
    pagination,
  } = options;

  const [internalPage, setInternalPage] = useState(defaultPage);
  const [internalPerPage, setInternalPerPage] = useState(defaultPerPage);

  const isControlled = pagination !== undefined;
  const page = isControlled ? pagination.page : internalPage;
  const perPage = isControlled ? pagination.perPage : internalPerPage;
  const setPage = isControlled ? pagination.onPageChange : setInternalPage;
  const setPerPage = isControlled ? pagination.onPerPageChange : setInternalPerPage;

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!isControlled) setInternalPage(1);
  }, [...filterDeps, perPage]);

  const query = useQuery<GetDataTableResponse<TRow, TFilterValues>, Error>({
    enabled,
    queryKey: [feature, 'index', page, perPage, ...filterDeps],
    placeholderData: keepPreviousData,
    queryFn: () => {
      const qs = new URLSearchParams();
      qs.set('page', String(page));
      qs.set(perPageParam, String(perPage));
      if (params) {
        for (const [key, raw] of Object.entries(params)) {
          if (raw === undefined || raw === null || raw === '') continue;
          qs.set(key, String(raw));
        }
      }
      const sep = endpoint.includes('?') ? '&' : '?';
      return api.get<GetDataTableResponse<TRow, TFilterValues>>(`${endpoint}${sep}${qs.toString()}`);
    },
  });

  const data = query.data;
  const rows = data?.items ?? [];
  const meta = data?.meta;
  const total = meta?.total ?? 0;
  const totalPages = meta?.last_page ?? Math.max(1, Math.ceil(total / perPage));

  return {
    query,
    rows,
    meta,
    total,
    totalPages,
    filterValues: data?.filter_values,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    page,
    perPage,
    setPage,
    setPerPage,
  };
}
