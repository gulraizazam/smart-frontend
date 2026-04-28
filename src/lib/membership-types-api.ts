/**
 * Membership Types module API.
 *
 * Endpoints (verified against `Api\MembershipTypesController`):
 *   POST   /api/membershiptypes/datatable          — paginated list
 *   GET    /api/membershiptypes/getactivetypes     — { membership_types, expired_membership_type_id }
 *   POST   /api/membershiptypes                    — store {name, period, amount, parent_id?}
 *   GET    /api/membershiptypes/{id}/edit          — { membershipType, parentMemberships, activeDiscounts, assignedDiscountIds }
 *   PUT    /api/membershiptypes/{id}               — update {name, period, amount, parent_id?, discount_ids?}
 *   DELETE /api/membershiptypes/{id}               — delete (deactivates instead when in use)
 *   POST   /api/membershiptypes/status             — { id, status }
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface MembershipTypeRow {
  id: number;
  name: string;
  period: number;
  amount: string | number;
  active: boolean;
  parent_id: number | null;
  parent_name?: string;
  has_children?: boolean;
  children?: Array<{
    id: number;
    name: string;
    period: number;
    amount: string | number;
    active: boolean;
    created_at?: string;
  }>;
  discounts?: Array<{ id: number; name: string }>;
  created_at?: string;
}

export interface MembershipTypePermissions {
  edit?: boolean;
  delete?: boolean;
  active?: boolean;
  inactive?: boolean;
  create?: boolean;
}

export interface MembershipTypeDatatableResponse {
  data: MembershipTypeRow[];
  meta?: {
    field: string;
    page: number;
    pages: number;
    perpage: number;
    total: number;
  };
  permissions?: MembershipTypePermissions;
  filter_values?: { status?: Record<string, string> };
  active_filters?: boolean;
}

export interface MembershipTypeDatatableQuery {
  page: number;
  perpage: number;
  search?: string;
  status?: string;
}

export function useMembershipTypesDatatable(q: MembershipTypeDatatableQuery) {
  return useQuery({
    queryKey: [
      'membership-types',
      'datatable',
      q.page,
      q.perpage,
      q.search ?? '',
      q.status ?? '',
    ],
    queryFn: () =>
      api.post<MembershipTypeDatatableResponse>(
        '/api/membershiptypes/datatable',
        {
          pagination: { page: q.page, perpage: q.perpage },
          query: {
            search: {
              name: q.search || undefined,
              status: q.status || undefined,
            },
          },
        },
        { raw: true },
      ),
  });
}

export interface MembershipTypeEditData {
  membershipType: MembershipTypeRow & {
    discounts: Array<{ id: number; name: string }>;
  };
  /** dict keyed by id → name */
  parentMemberships: Record<string, string>;
  activeDiscounts: Array<{ id: number; name: string }>;
  assignedDiscountIds: number[];
}

export function useMembershipTypeEdit(id: number | null | undefined) {
  return useQuery({
    queryKey: ['membership-types', 'edit', id],
    queryFn: () =>
      api.get<MembershipTypeEditData>(`/api/membershiptypes/${id}/edit`),
    enabled: !!id,
  });
}

export interface MembershipTypeStorePayload {
  name: string;
  period: number;
  amount: number;
  parent_id?: number | null;
}

export interface MembershipTypeUpdatePayload extends MembershipTypeStorePayload {
  discount_ids?: number[];
}

export function useStoreMembershipType() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: MembershipTypeStorePayload) =>
      api.post('/api/membershiptypes', body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['membership-types', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['membership-types', 'active'] });
    },
  });
}

export function useUpdateMembershipType(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: MembershipTypeUpdatePayload) =>
      api.put(`/api/membershiptypes/${id}`, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['membership-types', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['membership-types', 'edit', id] });
      qc.invalidateQueries({ queryKey: ['membership-types', 'active'] });
    },
  });
}

export function useDeleteMembershipType() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.delete(`/api/membershiptypes/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['membership-types', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['membership-types', 'active'] });
    },
  });
}

export function useToggleMembershipTypeStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, active }: { id: number; active: 0 | 1 }) =>
      api.post('/api/membershiptypes/status', { id, status: active }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['membership-types', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['membership-types', 'active'] });
    },
  });
}

/**
 * Active membership types — used for the assignment dropdowns. When
 * `patient_id` is passed the server adds the patient's expired type as a
 * renewal option.
 */
export interface ActiveMembershipType {
  id: number;
  name: string;
  amount: string | number;
  period: number;
  parent_id: number | null;
}

export interface ActiveMembershipTypesResponse {
  membership_types: ActiveMembershipType[];
  expired_membership_type_id: number | null;
}

export function useActiveMembershipTypes(patientId?: number | null) {
  return useQuery({
    queryKey: ['membership-types', 'active', patientId ?? null],
    queryFn: () => {
      const qs = patientId ? `?patient_id=${patientId}` : '';
      return api.get<ActiveMembershipTypesResponse>(
        `/api/membershiptypes/getactivetypes${qs}`,
      );
    },
    staleTime: 5 * 60_000,
  });
}
