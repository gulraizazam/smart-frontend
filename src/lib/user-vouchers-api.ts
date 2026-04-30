/**
 * Vouchers (user vouchers) API.
 *
 * "Vouchers" are voucher *issuances* — one row per voucher granted to a
 * patient. Distinct from voucher *types* (the catalog). Backend lives in
 * `UserVouchersController` and is keyed on `user_vouchers.id`.
 *
 * Endpoints:
 *   POST   /api/vouchers/datatable       — global list
 *   GET|POST /api/patients/{id}/vouchers-datatable — patient-scoped (same controller, scoped by URL id)
 *   POST   /api/vouchers                 — create { patient_id, voucher_id, amount }
 *   GET    /api/vouchers/{id}/edit       — fetch one (or `restricted: true` if used in packages)
 *   PUT    /api/vouchers/{id}            — update { total_amount }
 *   DELETE /api/vouchers/{id}            — delete (blocked if used in packages)
 *   GET    /api/patients/{id}/voucher-history/{userVoucherId} — usage breakdown
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface UserVoucherRow {
  id: number;
  patient_id: number;
  /** Patient name (when the user relation is loaded, else "N/A"). */
  name: string;
  /** Patient phone (when the user relation is loaded; may be null/missing). */
  phone?: string | null;
  /** Voucher type name (when the voucher relation is loaded). */
  voucher_type: string;
  /** Original credit amount. */
  total_amount: number | string;
  /** Remaining balance — server decrements as the voucher is consumed. */
  amount: number | string;
  created_at: string;
  can_edit: boolean;
  can_delete: boolean;
}

export interface UserVoucherDatatableResponse {
  success: boolean;
  message: string;
  data: UserVoucherRow[];
  permissions?: {
    view?: boolean;
    create?: boolean;
    edit?: boolean;
    delete?: boolean;
  };
  filter_values?: {
    vouchers?: Array<{ id: number; name: string }>;
  };
  active_filters?: Record<string, unknown>;
  meta: {
    field: string;
    page: number;
    pages: number;
    perpage: number;
    total: number;
    sort: string;
  };
}

export interface UserVoucherDatatableQuery {
  page: number;
  perpage: number;
  patient_id?: number;
  /** @deprecated single-column LIKE on `users.phone` — use `q` instead. */
  phone?: string;
  /** Unified patient search — id / phone / name routed by the backend
   * classifier (PatientSearchService::applyPatientFilter). */
  q?: string;
  voucher_type?: number;
  created_from?: string;
  created_to?: string;
}

/** Global vouchers list. */
export function useUserVouchersDatatable(q: UserVoucherDatatableQuery) {
  return useQuery({
    queryKey: [
      'user-vouchers',
      'datatable',
      q.page,
      q.perpage,
      q.patient_id ?? '',
      q.phone ?? '',
      q.q ?? '',
      q.voucher_type ?? '',
      q.created_from ?? '',
      q.created_to ?? '',
    ],
    queryFn: () =>
      api.post<UserVoucherDatatableResponse>(
        '/api/vouchers/datatable',
        {
          pagination: { page: q.page, perpage: q.perpage },
          query: {
            search: {
              patient_id: q.patient_id || undefined,
              phone: q.phone || undefined,
              q: q.q || undefined,
              voucher_type: q.voucher_type || undefined,
              created_from: q.created_from || undefined,
              created_to: q.created_to || undefined,
            },
          },
        },
        { raw: true },
      ),
  });
}

/** Patient-scoped vouchers list (same controller, scoped by URL id). */
export function usePatientVouchersDatatable(
  patientId: number | string,
  page: number,
  perpage: number,
) {
  return useQuery({
    queryKey: ['patients', 'vouchers', patientId, page, perpage],
    queryFn: () =>
      api.post<UserVoucherDatatableResponse>(
        `/api/patients/${patientId}/vouchers-datatable`,
        { pagination: { page, perpage } },
        { raw: true },
      ),
    enabled: !!patientId,
  });
}

export interface UserVoucherEditData {
  voucher: {
    id: number;
    user_id: number;
    voucher_id: number;
    amount: number | string;
    total_amount: number | string;
    [key: string]: unknown;
  };
  patient_name: string;
  voucher_type_name: string;
  restricted?: boolean;
}

export function useUserVoucherEdit(id: number | null | undefined) {
  return useQuery({
    queryKey: ['user-vouchers', 'edit', id],
    queryFn: () => api.get<UserVoucherEditData>(`/api/vouchers/${id}/edit`),
    enabled: !!id,
  });
}

export interface UserVoucherStorePayload {
  patient_id: number;
  voucher_id: number;
  amount: number;
}

export function useStoreUserVoucher() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UserVoucherStorePayload) => api.post('/api/vouchers', body),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: ['user-vouchers', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['patients', 'vouchers', variables.patient_id] });
      qc.invalidateQueries({ queryKey: ['patients', 'detail', variables.patient_id] });
    },
  });
}

export interface UserVoucherUpdatePayload {
  total_amount: number;
}

export function useUpdateUserVoucher(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UserVoucherUpdatePayload) => api.put(`/api/vouchers/${id}`, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['user-vouchers', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['user-vouchers', 'edit', id] });
      qc.invalidateQueries({ queryKey: ['patients', 'vouchers'] });
    },
  });
}

export function useDeleteUserVoucher() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.delete(`/api/vouchers/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['user-vouchers', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['patients', 'vouchers'] });
    },
  });
}

/* ────── Voucher history ────── */

export interface VoucherHistoryEntry {
  /**
   * `'used'` for redemption rows pulled from `package_vouchers`;
   * `'issued'` for the synthetic "voucher assigned" entry the API
   * appends so the dialog always has at least one row of context.
   */
  kind?: 'used' | 'issued';
  package_id: number | null;
  service_name: string;
  amount_deducted: number | string;
  applied_date: string;
}

export interface VoucherHistoryResponse {
  voucher_name: string;
  total_amount: number | string;
  consumed_amount: number | string;
  balance: number | string;
  history: VoucherHistoryEntry[];
}

export function useVoucherHistory(
  patientId: number | string | null,
  userVoucherId: number | null,
) {
  return useQuery({
    queryKey: ['vouchers', 'history', patientId, userVoucherId],
    queryFn: () =>
      api.get<VoucherHistoryResponse>(
        `/api/patients/${patientId}/voucher-history/${userVoucherId}`,
      ),
    enabled: !!patientId && !!userVoucherId,
  });
}
