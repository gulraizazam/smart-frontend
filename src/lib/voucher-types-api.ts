/**
 * Voucher Types module API.
 *
 * Voucher types live in the legacy `discounts` table with
 * `discount_type='voucher'`; the SPA calls them "voucher types" everywhere
 * because that's what the backend route group exposes.
 *
 * Endpoints (verified against the Laravel controller):
 *   POST   /api/voucherTypes/datatable           — paginated list w/ filters
 *   GET    /api/voucherTypes/create              — { discount_types, discount_groups, amount_types }
 *   POST   /api/voucherTypes                     — store {name, start, end, amount?, active?, roles?}
 *   GET    /api/voucherTypes/{id}/edit           — { voucher, services, locations, is_assigned }
 *   PUT    /api/voucherTypes/{id}                — update (name dropped server-side when is_assigned)
 *   DELETE /api/voucherTypes/{id}                — delete (blocked if assigned)
 *   POST   /api/voucherTypes/status              — { id, status }
 *   GET    /api/vouchersTypes/getListing?search= — { id: name } dict (envelope-wrapped)
 *   GET    /api/voucherTypes/locations/{id}      — { discount, location (tree), discount_has_location[] }
 *   GET    /api/getDservice?id={locationId}      — { services } scoped by location
 *   GET    /api/getDiscountServices?id={voucherId} — { services } w/ allocated flagged
 *   POST   /api/saveDervice                      — { voucher_id, id: "locId,svcId" } (one row at a time)
 *   POST   /api/deleteDservice                   — { id }
 *   POST   /api/voucherTypes/assignToPatient     — { voucher_id, patient_id, amount }
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export type LookupDict = Record<string, string>;

export interface VoucherTypeRow {
  id: number;
  name: string;
  amount: number | string | null;
  start: string | null;
  end: string | null;
  active: boolean;
  type: string;
  discount_type: string;
  created_at: string | null;
}

export interface VoucherTypePermissions {
  edit?: boolean;
  delete?: boolean;
  active?: boolean;
  inactive?: boolean;
  create?: boolean;
  allocate?: boolean;
  assign?: boolean;
}

export interface VoucherTypeDatatableResponse {
  data: VoucherTypeRow[];
  meta: {
    field: string;
    page: number;
    pages: number;
    perpage: number;
    total: number;
    sort: string;
  };
  permissions?: VoucherTypePermissions;
  filter_values?: {
    services?: unknown[];
    locations?: unknown[];
    status?: LookupDict;
  };
  active_filters?: Record<string, unknown>;
}

export interface VoucherTypeCreateData {
  discount_types: LookupDict;
  discount_groups: LookupDict;
  amount_types: LookupDict;
}

export interface VoucherTypeEditData {
  voucher: {
    id: number;
    name: string;
    amount: string | number | null;
    start: string | null;
    end: string | null;
    active: boolean | number;
    [key: string]: unknown;
  };
  services: unknown[];
  locations: unknown[];
  is_assigned: boolean;
}

export interface VoucherTypePayload {
  name: string;
  amount?: number;
  start: string;
  end: string;
  active?: 0 | 1;
  roles?: number[];
}

export interface VoucherTypeListing {
  id: number;
  name: string;
  /** Configured default amount; nullable for custom-amount voucher types. */
  amount?: number | null;
}

/* ────── Datatable ────── */

export interface VoucherTypeDatatableQuery {
  page: number;
  perpage: number;
  search?: string;
  status?: string;
  startdate?: string;
  enddate?: string;
}

export function useVoucherTypesDatatable(q: VoucherTypeDatatableQuery) {
  return useQuery({
    queryKey: [
      'voucher-types',
      'datatable',
      q.page,
      q.perpage,
      q.search ?? '',
      q.status ?? '',
      q.startdate ?? '',
      q.enddate ?? '',
    ],
    queryFn: () =>
      api.post<VoucherTypeDatatableResponse>(
        '/api/voucherTypes/datatable',
        {
          pagination: { page: q.page, perpage: q.perpage },
          query: {
            search: {
              name: q.search || undefined,
              status: q.status || undefined,
              startdate: q.startdate || undefined,
              enddate: q.enddate || undefined,
            },
          },
        },
        { raw: true },
      ),
  });
}

export function useVoucherTypeCreateData(enabled = true) {
  return useQuery({
    queryKey: ['voucher-types', 'create'],
    queryFn: () => api.get<VoucherTypeCreateData>('/api/voucherTypes/create'),
    enabled,
    staleTime: 5 * 60_000,
  });
}

export function useVoucherTypeEditData(id: number | null | undefined) {
  return useQuery({
    queryKey: ['voucher-types', 'edit', id],
    queryFn: () => api.get<VoucherTypeEditData>(`/api/voucherTypes/${id}/edit`),
    enabled: !!id,
  });
}

export function useStoreVoucherType() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: VoucherTypePayload) => api.post('/api/voucherTypes', body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['voucher-types', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['voucher-types', 'listing'] });
    },
  });
}

export function useUpdateVoucherType(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: VoucherTypePayload) => api.put(`/api/voucherTypes/${id}`, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['voucher-types', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['voucher-types', 'edit', id] });
      qc.invalidateQueries({ queryKey: ['voucher-types', 'listing'] });
    },
  });
}

export function useDeleteVoucherType() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.delete(`/api/voucherTypes/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['voucher-types', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['voucher-types', 'listing'] });
    },
  });
}

export function useToggleVoucherTypeStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, active }: { id: number; active: 0 | 1 }) =>
      api.post('/api/voucherTypes/status', { id, status: active }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['voucher-types', 'datatable'] }),
  });
}

/* ────── Autocomplete listing ────── */

/**
 * `/api/vouchersTypes/getListing` server returns
 *   `{ data: { "12": "Welcome 5K", "13": "..." } }`
 * The api wrapper unwraps the envelope so the hook receives the inner dict.
 * `?search=` does a `WHERE name LIKE %term%` on the server.
 */
export function useVoucherTypeListing(search: string, enabled = true) {
  return useQuery({
    queryKey: ['voucher-types', 'listing', search],
    queryFn: async () => {
      const qs = search ? `?search=${encodeURIComponent(search)}` : '';
      const raw = await api.get<unknown>(`/api/vouchersTypes/getListing${qs}`);
      return normaliseListing(raw);
    },
    enabled,
    staleTime: 30_000,
  });
}

function normaliseListing(raw: unknown): VoucherTypeListing[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw
      .map((r): VoucherTypeListing | null => {
        if (r && typeof r === 'object' && 'id' in r && 'name' in r) {
          const id = Number((r as { id: unknown }).id);
          const name = String((r as { name: unknown }).name ?? '');
          const rawAmount = (r as { amount?: unknown }).amount;
          const parsed =
            rawAmount === null || rawAmount === undefined || rawAmount === ''
              ? null
              : Number(rawAmount);
          const amount = parsed !== null && Number.isFinite(parsed) ? parsed : null;
          return Number.isFinite(id) && name ? { id, name, amount } : null;
        }
        return null;
      })
      .filter((r): r is VoucherTypeListing => r !== null);
  }
  if (typeof raw === 'object') {
    return Object.entries(raw as Record<string, unknown>)
      .map(([k, v]): VoucherTypeListing | null => {
        const id = Number(k);
        // Legacy id→name dict — nothing to extract for amount.
        const name = typeof v === 'string' ? v : '';
        return Number.isFinite(id) && name ? { id, name, amount: null } : null;
      })
      .filter((r): r is VoucherTypeListing => r !== null);
  }
  return [];
}

/* ────── Allocations ────── */

export interface LocationChild {
  id: number;
  name: string;
  slug?: string;
}

export interface LocationTreeNode {
  id: number;
  name: string;
  optgroup: string;
  children: Record<string, LocationChild>;
}

export interface AllocationRow {
  id: number;
  voucher_id?: number;
  discount_id?: number;
  location_id: number;
  service_id: number;
  service?: { id: number; name: string } | null;
  location?: { id: number; name: string; city?: { id: number; name: string } | null } | null;
}

export interface VoucherTypeAllocationsResponse {
  discount: { id: number; name: string; active?: boolean | number };
  location: Record<string, LocationTreeNode>;
  discount_has_location: AllocationRow[];
}

export function useVoucherTypeAllocations(id: number | null | undefined) {
  return useQuery({
    queryKey: ['voucher-types', 'allocations', id],
    queryFn: () =>
      api.get<VoucherTypeAllocationsResponse>(`/api/voucherTypes/locations/${id}`),
    enabled: !!id,
  });
}

export interface ServiceNode {
  id: number;
  name: string;
  slug?: string;
  parent_id?: number | null;
  is_allocated?: boolean | number;
  children?: ServiceNode[];
}

export function useServicesForLocation(
  voucherId: number | null | undefined,
  locationId: number | string,
) {
  return useQuery({
    queryKey: ['voucher-types', 'services-for-location', voucherId, String(locationId)],
    queryFn: () =>
      api.get<{ services: ServiceNode[] }>(
        `/api/getDservice?id=${encodeURIComponent(String(locationId))}`,
      ),
    enabled: !!voucherId && !!locationId,
  });
}

/**
 * Save a single (location, service) allocation.
 *
 * The legacy endpoint accepts ONE service per call: `id` is a comma-joined
 * "locationId,serviceId" string (server splits on `,`). Multi-service
 * allocations are committed by walking the array client-side.
 */
export function useSaveAllocation(voucherId: number | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { location_id: number; service_id: number }) =>
      api.post('/api/saveDervice', {
        voucher_id: voucherId,
        id: `${body.location_id},${body.service_id}`,
      }),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: ['voucher-types', 'allocations', voucherId] }),
  });
}

export function useDeleteAllocation(voucherId: number | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.post('/api/deleteDservice', { id }),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: ['voucher-types', 'allocations', voucherId] }),
  });
}

/* ────── Assign to patient ────── */

export interface AssignToPatientPayload {
  voucher_id: number;
  patient_id: number;
  amount: number;
}

export function useAssignVoucherToPatient() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AssignToPatientPayload) =>
      api.post('/api/voucherTypes/assignToPatient', body),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: ['patients', 'detail', variables.patient_id] });
      qc.invalidateQueries({ queryKey: ['patients', 'vouchers', variables.patient_id] });
      qc.invalidateQueries({ queryKey: ['user-vouchers', 'datatable'] });
    },
  });
}
