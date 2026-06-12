/**
 * Memberships module API.
 *
 * Endpoints (verified against `Api\MembershipsController`):
 *   POST   /api/memberships/datatable          — paginated list
 *   GET    /api/memberships/create             — { membershipType: {id: name} } dict
 *   POST   /api/memberships                    — { code, membership_type_id }
 *   GET    /api/memberships/{id}               — show (resource show)
 *   GET    /api/memberships/{id}/edit          — { membership, membershipType }
 *   PUT    /api/memberships/{id}               — { code, membership_type_id }
 *   DELETE /api/memberships/{id}               — delete
 *   POST   /api/memberships/status             — { id, status }
 *   POST   /api/memberships/cancel             — { id: patient_id }
 *   GET    /api/memberships/getsoldbyusers     — { users: {id: name} } dict
 *   GET    /api/memberships/{id}/student-verification — verification details
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface MembershipRow {
  id: number;
  code: string;
  active: boolean;
  start_date: string | null;
  end_date: string | null;
  /** Backend returns the type **name** under this key (legacy display
   *  flattening). Use `membership_type_id_raw` for the actual FK. */
  membership_type_id: string;
  membership_type_id_raw: number | null;
  is_student_membership: boolean;
  patient: string;
  patient_id: number | string;
  patient_unique_id?: string | null;
  patient_phone?: string | null;
  is_referral: boolean;
  parent_membership_code?: string | null;
  assigned_at: string | null;
  created_at: string | null;
}

export interface MembershipPermissions {
  edit?: boolean;
  delete?: boolean;
  active?: boolean;
  inactive?: boolean;
  create?: boolean;
  sort?: boolean;
  view_details?: boolean;
  /**
   * Backend doesn't currently ship this in the datatable response, so it
   * stays undefined; the SPA reads `perms.export !== false` so the export
   * buttons render unless the server explicitly disables them.
   */
  export?: boolean;
}

export interface MembershipDatatableResponse {
  data: MembershipRow[];
  meta?: {
    field: string;
    page: number;
    pages: number;
    perpage: number;
    total: number;
    sort: string;
  };
  permissions?: MembershipPermissions;
  filter_values?: {
    status?: Record<string, string>;
    users?: Record<string, string>;
    membershipType?: Record<string, string>;
    /** { id: name } dict of active centres the user can see (Laravel pluck). */
    locations?: Record<string, string>;
    soldByUsers?: Record<string, string>;
  };
  active_filters?: Record<string, unknown>;
}

export interface MembershipDatatableQuery {
  page: number;
  perpage: number;
  code?: string;
  membership_type_id?: number;
  /** "1" = assigned, "0" = unassigned */
  assigned?: string;
  /** "active" | "inactive" | "expired" */
  status?: string;
  location_id?: number;
  sold_by?: number;
  /** Date range string e.g. "01/01/2026 - 12/31/2026" — see backend parseDateRangeWithTimeBounds */
  assigned_at?: string;
  created_by?: number;
}

export function useMembershipsDatatable(q: MembershipDatatableQuery) {
  return useQuery({
    queryKey: [
      'memberships',
      'datatable',
      q.page,
      q.perpage,
      q.code ?? '',
      q.membership_type_id ?? '',
      q.assigned ?? '',
      q.status ?? '',
      q.location_id ?? '',
      q.sold_by ?? '',
      q.assigned_at ?? '',
      q.created_by ?? '',
    ],
    queryFn: () =>
      api.post<MembershipDatatableResponse>(
        '/api/memberships/datatable',
        {
          pagination: { page: q.page, perpage: q.perpage },
          query: {
            search: {
              code: q.code || undefined,
              membership_type_id: q.membership_type_id || undefined,
              assigned: q.assigned || undefined,
              status: q.status || undefined,
              location_id: q.location_id || undefined,
              sold_by: q.sold_by || undefined,
              assigned_at: q.assigned_at || undefined,
              created_by: q.created_by || undefined,
            },
          },
        },
        { raw: true },
      ),
  });
}

export interface MembershipCreateData {
  /** dict: { id: name } of active parent membership types */
  membershipType: Record<string, string>;
}

export function useMembershipCreateData(enabled = true) {
  return useQuery({
    queryKey: ['memberships', 'create'],
    queryFn: () => api.get<MembershipCreateData>('/api/memberships/create'),
    enabled,
    staleTime: 5 * 60_000,
  });
}

export interface MembershipEditData {
  membership: {
    id: number;
    code: string;
    membership_type_id: number;
    active: boolean | number;
    [key: string]: unknown;
  };
  membershipType: Record<string, string>;
}

export function useMembershipEdit(id: number | null | undefined) {
  return useQuery({
    queryKey: ['memberships', 'edit', id],
    queryFn: () => api.get<MembershipEditData>(`/api/memberships/${id}/edit`),
    enabled: !!id,
  });
}

export interface MembershipStorePayload {
  code: string;
  membership_type_id: number;
}

export function useStoreMembership() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: MembershipStorePayload) => api.post('/api/memberships', body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['memberships', 'datatable'] }),
  });
}

// ── Bulk codes (range generator) ───────────────────────────────────

export interface BulkCodesPayload {
  membership_type_id: number;
  start_code: string;
  end_code: string;
}

/**
 * Dry-run shape returned by `/api/memberships/bulk-codes/preview`. Lists
 * stay full (capped at 10,000 by the backend) so the dialog can show the
 * exact codes that would be created or skipped.
 */
export interface BulkCodesPreview {
  membership_type_id: number;
  membership_type_name: string;
  start_code: string;
  end_code: string;
  total: number;
  existing_count: number;
  to_create_count: number;
  codes: string[];
  existing_codes: string[];
  to_create_codes: string[];
}

export interface BulkCodesResult {
  success: boolean;
  total: number;
  created: number;
  skipped: number;
  existing_codes: string[];
  created_codes: string[];
}

export function usePreviewBulkMembershipCodes() {
  return useMutation({
    mutationFn: (body: BulkCodesPayload) =>
      api.post<BulkCodesPreview>('/api/memberships/bulk-codes/preview', body),
  });
}

export function useStoreBulkMembershipCodes() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: BulkCodesPayload) =>
      api.post<BulkCodesResult>('/api/memberships/bulk-codes', body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['memberships', 'datatable'] }),
  });
}

export function useUpdateMembership(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: MembershipStorePayload) =>
      api.put(`/api/memberships/${id}`, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['memberships', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['memberships', 'edit', id] });
    },
  });
}

export function useDeleteMembership() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.delete(`/api/memberships/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['memberships', 'datatable'] }),
  });
}

export function useToggleMembershipStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, active }: { id: number; active: 0 | 1 }) =>
      api.post('/api/memberships/status', { id, status: active }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['memberships', 'datatable'] }),
  });
}

/**
 * Cancel a patient's active membership. Backend takes the patient id
 * (not the membership id) and unwinds whichever active membership the
 * patient currently holds.
 */
export function useCancelPatientMembership() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patientId: number) =>
      api.post('/api/memberships/cancel', { id: patientId }),
    onSuccess: (_data, patientId) => {
      qc.invalidateQueries({ queryKey: ['memberships', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['patients', 'detail', patientId] });
    },
  });
}

/**
 * Sold-by user dropdown — admin scope. Optional `location_id` scopes the
 * list to users that have sold memberships at that centre.
 */
export interface SoldByUser {
  id: number;
  name: string;
  [key: string]: unknown;
}

export function useSoldByUsers(locationId?: number | null, enabled = true) {
  return useQuery({
    queryKey: ['memberships', 'sold-by-users', locationId ?? null],
    queryFn: () => {
      const qs = locationId ? `?location_id=${locationId}` : '';
      return api.get<{ users: SoldByUser[] | Record<string, string> }>(
        `/api/memberships/getsoldbyusers${qs}`,
      );
    },
    enabled,
    staleTime: 5 * 60_000,
  });
}

export interface StudentVerificationData {
  [key: string]: unknown;
}

export function useStudentVerification(membershipId: number | null) {
  return useQuery({
    queryKey: ['memberships', 'student-verification', membershipId],
    queryFn: () =>
      api.get<StudentVerificationData>(
        `/api/memberships/${membershipId}/student-verification`,
      ),
    enabled: !!membershipId,
  });
}

/** One service a member's discount was applied to (consumption history). */
export interface MembershipConsumptionService {
  service_name: string;
  service_price: number | string;
  /** Raw stored discount value — a PERCENT for percentage discounts, not money. */
  discount_amount: number | string;
  /** Actual money saved (price − net). Use this for the displayed amount. */
  discount_saved: number | string;
  discount_type: string | null;
  net_amount: number | string;
  plan_id: number | null;
  plan_date: string | null;
  is_consumed: boolean;
  consumed_at: string | null;
}

export interface MembershipConsumptionData {
  membership_code: string;
  membership_type: string;
  patient_name: string | null;
  total_services: number;
  total_discount_saved: number | string;
  services: MembershipConsumptionService[];
}

/**
 * Consumption history for one membership code: which services its member
 * discount was applied to, and the benefit (discount saved). Mirrors
 * useStudentVerification — GET /api/memberships/{id}/consumption.
 */
export function useMembershipConsumption(membershipId: number | null) {
  return useQuery({
    queryKey: ['memberships', 'consumption', membershipId],
    queryFn: () =>
      api.get<MembershipConsumptionData>(`/api/memberships/${membershipId}/consumption`),
    enabled: !!membershipId,
  });
}
