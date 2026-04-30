import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';

/**
 * Refunds module client. Wraps the legacy refunds-on-packages endpoints.
 *
 *   POST /api/refunds/datatable                     — global list (raw envelope)
 *   POST /api/refundpatient/datatable/&{patientId}  — patient-scoped list (raw envelope)
 *   GET  /api/refunds/refund_create/{packageId}     — refund preview / calculation
 *   POST /api/refunds                               — create refund
 *   GET  /api/refunds/detail/{patientId}            — patient ledger
 *
 * Datatable endpoints return `{ data, meta, permissions, filter_values, active_filters }`
 * outside the standard `{ success, data }` envelope, so they use `{ raw: true }`.
 */

export type RefundsPermissions = {
  create?: boolean;
  delete?: boolean;
  active?: boolean;
  inactive?: boolean;
  refund?: boolean;
  edit?: boolean;
  manage?: boolean;
};

export type RefundsFilterValues = {
  patient?: Record<string, string>;
  package?: Record<string, string>;
  /** Backend mostly emits the `pluck('name', 'id')` dict `{ "1": "Name" }`,
   *  but a couple of other endpoints in the same shape return objects. */
  locations?:
    | Array<{ id: number; name: string }>
    | Record<string, string>
    | Record<string, { id: number; name: string }>;
};

export type GlobalRefundRow = {
  id: number;
  patient_id: string;
  name: string;
  phone: string;
  package_id: number;
  location_id: string;
  total: string;
  cash_receive: string;
  settle_amount: string;
  refunded: number;
  case_setteled: 'Yes' | 'No';
  created_at: string;
};

export type PatientRefundRow = {
  id: number;
  name: string;
  plan_id: number;
  total: string;
  cash_in: string;
  cash_out: string;
  refunded_amount: string;
  case_setteled: 'Yes' | 'No';
  created_at: string;
  location: string;
};

type DatatableMeta = {
  field: string;
  page: number;
  pages: number;
  perpage: number;
  total: number;
  sort: string;
};

export type GlobalRefundsResponse = {
  data: GlobalRefundRow[];
  meta: DatatableMeta;
  permissions?: RefundsPermissions;
  filter_values?: RefundsFilterValues;
  active_filters?: Record<string, unknown>;
};

export type PatientRefundsResponse = {
  data: PatientRefundRow[];
  meta: DatatableMeta;
  permissions?: RefundsPermissions;
  filter_values?: RefundsFilterValues;
  active_filters?: Record<string, unknown>;
};

export type GlobalRefundsQuery = {
  page: number;
  perpage: number;
  patient_id?: number;
  package_id?: number;
  location_id?: number;
  status?: '0' | '1';
  created_from?: string;
  created_to?: string;
};

export function useGlobalRefundsDatatable(q: GlobalRefundsQuery) {
  return useQuery({
    queryKey: [
      'refunds',
      'global-datatable',
      q.page,
      q.perpage,
      q.patient_id ?? '',
      q.package_id ?? '',
      q.location_id ?? '',
      q.status ?? '',
      q.created_from ?? '',
      q.created_to ?? '',
    ],
    queryFn: () =>
      api.post<GlobalRefundsResponse>(
        '/api/refunds/datatable',
        {
          pagination: { page: q.page, perpage: q.perpage },
          query: {
            search: {
              patient_id: q.patient_id || undefined,
              package_id: q.package_id || undefined,
              location_id: q.location_id || undefined,
              status: q.status || undefined,
              created_from: q.created_from || undefined,
              created_to: q.created_to || undefined,
            },
          },
        },
        { raw: true },
      ),
  });
}

export function usePatientRefundsDatatable(patientId: number | null, page: number, perpage: number) {
  return useQuery({
    queryKey: ['refunds', 'patient-datatable', patientId, page, perpage] as const,
    queryFn: () =>
      api.post<PatientRefundsResponse>(
        `/api/refundpatient/datatable/&${patientId}`,
        {
          pagination: { page, perpage },
          patient_id: patientId,
        },
        { raw: true },
      ),
    enabled: !!patientId,
  });
}

// ── Refund Calculation ─────────────────────────────────────

/**
 * The calculate endpoint uses the legacy `{ status, message, data }` envelope
 * with `status: true|false|404|500`. When the backend signals "no balance" it
 * returns `status: 404` instead of throwing — so we go through `raw: true`
 * and let the caller branch on `status`.
 */

export type RefundCalculation = {
  id: number;
  refundable_amount: number;
  cash_amount: number;
  is_adjustment_amount: number;
  documentationcharges: { data: number | string };
  /** false when an adjustment already exists, else true */
  document: boolean;
  return_tax_amount: number;
  date_backend: string;
  paymentmodes: Record<string, string>;
};

export type RefundCalculationEnvelope =
  | { status: true; message: string; data: RefundCalculation }
  | { status: false | 404 | 500; message?: string; msg?: string; data?: number | null };

export function useRefundCalculation(packageId: number | null) {
  return useQuery({
    queryKey: ['refunds', 'calculate', packageId] as const,
    queryFn: () =>
      api.get<RefundCalculationEnvelope>(`/api/refunds/refund_create/${packageId}`, {
        raw: true,
      }),
    enabled: !!packageId,
    staleTime: 0,
    gcTime: 0,
  });
}

// ── Plans for Patient (refund picker) ─────────────────────

export type RefundPlanOption = { id: number; name: string };

export function usePlansForPatient(patientId: number | null) {
  return useQuery({
    queryKey: ['refunds', 'plans-for-patient', patientId] as const,
    queryFn: () =>
      api.get<{ status: boolean; message: string; data: { plans: RefundPlanOption[] } }>(
        `/api/refunds/plans-for-patient/${patientId}`,
        { raw: true },
      ),
    enabled: !!patientId,
    staleTime: 60_000,
  });
}

// ── Per-plan history (View History dialog) ────────────────

export type PackageAdvanceHistoryRow = {
  id: number;
  payment_mode: string;
  cash_flow_label: 'in' | 'out' | 'out / refund' | 'out / settled' | string;
  cash_amount: number;
  created_at: string | null;
};

export type RefundHistory = {
  patient_name: string;
  centre_name: string;
  advances: PackageAdvanceHistoryRow[];
};

export function useRefundHistory(packageId: number | null) {
  return useQuery({
    queryKey: ['refunds', 'history', packageId] as const,
    queryFn: () =>
      api.get<{ status: boolean; message: string; data: RefundHistory }>(
        `/api/refunds/history/${packageId}`,
        { raw: true },
      ),
    enabled: !!packageId,
    staleTime: 0,
    gcTime: 0,
  });
}

// ── Edit refund (legacy form-data + update) ───────────────

/**
 * The legacy "edit refund" flow returns the same shape as `calculate`
 * plus the latest refund's amount/note/payment-mode/created-at so the
 * form can be prefilled. The envelope uses the standard `success/data`
 * wrapper (different from `calculate`'s `status:true|404`).
 */
export type RefundFormData = RefundCalculation & {
  refunded_amount: number;
  record_id: number;
  package_setteled_amount: number;
  patient_name: string;
  patient_id: number;
  plan: string;
  /** YYYY-MM-DD */
  created_date: string;
  refund_note: string;
  payment_method_id: number;
};

export function useRefundFormData(packageId: number | null) {
  return useQuery({
    queryKey: ['refunds', 'edit-form', packageId] as const,
    queryFn: () => api.get<RefundFormData>(`/api/refunds/edit/${packageId}`),
    enabled: !!packageId,
    staleTime: 0,
    gcTime: 0,
  });
}

export type UpdateRefundPayload = {
  package_id: number;
  /** The id of the latest PackageAdvance refund row being patched. The
   *  legacy `processRefund` writes back to this exact row, so it must be
   *  the value `editRefund` returned in `record_id`. */
  record_id: number;
  refund_amount: number;
  refund_note: string;
  payment_mode_id: number | null;
  created_at: string;
  date_backend?: string | null;
  case_setteled: '0' | '1';
};

export function useUpdateRefund() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateRefundPayload) =>
      api.post<{ success?: boolean; message: string; data?: unknown }>(
        '/api/refunds/update',
        body,
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['refunds', 'global-datatable'] });
      qc.invalidateQueries({ queryKey: ['refunds', 'patient-datatable'] });
      qc.invalidateQueries({ queryKey: ['refunds', 'history'] });
      qc.invalidateQueries({ queryKey: ['refunds', 'edit-form'] });
      qc.invalidateQueries({ queryKey: ['refunds', 'patient-ledger'] });
    },
  });
}

// ── Patient Ledger ────────────────────────────────────────

export type PatientLedgerAdvance = {
  id: number;
  package_id: number | null;
  cash_flow: 'in' | 'out';
  cash_amount: number;
  payment_mode_id: number | null;
  is_refund: number | string;
  is_setteled: number | string;
  is_cancel: number | string;
  is_adjustment: number | string;
  is_tax: number | string;
  refund_note: string | null;
  created_at: string;
  [key: string]: unknown;
};

export type PatientLedger = {
  patient: {
    id: number;
    name: string;
    phone?: string | null;
    [k: string]: unknown;
  };
  advances: PatientLedgerAdvance[];
};

export function usePatientLedger(patientId: number | null) {
  return useQuery({
    queryKey: ['refunds', 'patient-ledger', patientId] as const,
    queryFn: () =>
      api.get<{ status: boolean; message: string; data: PatientLedger }>(
        `/api/refunds/detail/${patientId}`,
        { raw: true },
      ),
    enabled: !!patientId,
  });
}

// ── Create Refund ─────────────────────────────────────────

export type StoreRefundPayload = {
  package_id: number;
  refund_amount: number;
  refund_note: string;
  payment_mode_id: number | null;
  /** YYYY-MM-DD */
  created_at: string;
  /** YYYY-MM-DD; the calculation endpoint returns this */
  date_backend?: string | null;
  /** "1" to settle the case along with this refund, "0" otherwise */
  case_setteled: '0' | '1';
  patient_id?: number | null;
};

export function useStoreRefund() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: StoreRefundPayload) =>
      api.post<{ status: boolean; message: string; data: null }>(
        '/api/refunds',
        body,
        { raw: true },
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['refunds', 'global-datatable'] });
      qc.invalidateQueries({ queryKey: ['refunds', 'patient-datatable'] });
      qc.invalidateQueries({ queryKey: ['refunds', 'calculate'] });
      qc.invalidateQueries({ queryKey: ['refunds', 'patient-ledger'] });
    },
  });
}

/** Helper — flatten the calculate envelope's `paymentmodes` dict into [{id,name}]. */
export function paymentModesToList(modes: Record<string, string>): Array<{ id: number; name: string }> {
  return Object.entries(modes)
    .map(([id, name]) => ({ id: Number(id), name }))
    .sort((a, b) => a.id - b.id);
}

/** Helper — normalise the locations filter value. Backend returns the
 * `pluck('name', 'id')` shape `{ "1": "CUTERA Faisalabad", … }` for the
 * global datatable, but a few other endpoints emit `[{id, name}, …]` —
 * accept either. */
export function normaliseLocations(
  locations: RefundsFilterValues['locations'],
): Array<{ id: number; name: string }> {
  if (!locations) return [];
  if (Array.isArray(locations)) {
    return locations
      .map((l) => ({ id: Number(l.id), name: String(l.name ?? '') }))
      .filter((l) => Number.isFinite(l.id));
  }
  return Object.entries(locations)
    .map(([id, value]) => {
      // `value` is either a string (pluck dict) or an object with .name.
      const name = typeof value === 'string' ? value : (value?.name ?? '');
      return { id: Number(id), name };
    })
    .filter((l) => Number.isFinite(l.id) && l.name !== '');
}
