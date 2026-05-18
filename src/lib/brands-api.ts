/**
 * Brands module API.
 *
 * Endpoints (verified against `Admin\BrandsController` + `BrandService`):
 *   POST   /api/brands/datatable          — paginated list (filters: name)
 *   POST   /api/brands                    — store {name}
 *   GET    /api/brands/{id}/edit          — fetch a single row
 *   PUT    /api/brands/{id}               — update {name}
 *   DELETE /api/brands/{id}               — delete (deactivates instead when products exist)
 *   POST   /api/brands/status             — { id, status }
 *
 * The datatable also supports a "delete" filter (`query.search.delete = "id1,id2,..."`)
 * for bulk delete; we expose a `useBulkDeleteBrands` mutation that uses it.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface BrandRow {
  id: number;
  name: string;
  /** 1 = active, 0 = inactive (mysql tinyint, the model fillable column). */
  status: number | boolean;
  account_id?: number;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface BrandPermissions {
  edit?: boolean;
  manage?: boolean;
  delete?: boolean;
  create?: boolean;
  b_active?: boolean;
}

export interface BrandDatatableResponse {
  data: BrandRow[];
  meta: {
    field: string;
    page: number;
    pages: number;
    perpage: number;
    total: number;
    sort: string;
  };
  permissions?: BrandPermissions;
  filter_values?: { status?: Record<string, string> };
  active_filters?: boolean;
  status?: boolean;
  message?: string;
}

export interface BrandDatatableQuery {
  page: number;
  perpage: number;
  search?: string;
  /** 1 = active, 0 = inactive, undefined = all (no filter). */
  status?: 0 | 1;
}

export function useBrandsDatatable(q: BrandDatatableQuery) {
  return useQuery({
    queryKey: ['brands', 'datatable', q.page, q.perpage, q.search ?? '', q.status ?? ''],
    queryFn: () =>
      api.post<BrandDatatableResponse>(
        '/api/brands/datatable',
        {
          pagination: { page: q.page, perpage: q.perpage },
          query: {
            search: {
              name: q.search || undefined,
              // 0 is a valid filter value — guard explicitly so it's
              // not collapsed to `undefined` by a falsy check.
              status: q.status === 0 || q.status === 1 ? q.status : undefined,
            },
          },
        },
        { raw: true },
      ),
  });
}

export function useBrandEdit(id: number | null | undefined) {
  return useQuery({
    queryKey: ['brands', 'edit', id],
    queryFn: () => api.get<BrandRow>(`/api/brands/${id}/edit`),
    enabled: !!id,
  });
}

export interface BrandPayload {
  name: string;
}

export function useStoreBrand() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: BrandPayload) => api.post('/api/brands', body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['brands', 'datatable'] }),
  });
}

export function useUpdateBrand(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: BrandPayload) => api.put(`/api/brands/${id}`, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['brands', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['brands', 'edit', id] });
    },
  });
}

export function useDeleteBrand() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.delete(`/api/brands/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['brands', 'datatable'] }),
  });
}

/** Bulk delete via the datatable's `query.search.delete` legacy hook. */
export function useBulkDeleteBrands() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: number[]) =>
      api.post(
        '/api/brands/datatable',
        { query: { search: { delete: ids.join(',') } } },
        { raw: true },
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['brands', 'datatable'] }),
  });
}

export function useToggleBrandStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: number; status: 0 | 1 }) =>
      api.post('/api/brands/status', { id, status }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['brands', 'datatable'] }),
  });
}
