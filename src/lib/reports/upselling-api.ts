import { api } from '../api';

export type UpsellingFilters = {
  locations: Array<{ id: number; name: string }>;
};

export type DoctorUpsellingRow = {
  doctor_id: number;
  doctor_name: string;
  total_upselling_amount: number;
};

export type DoctorUpsellingResponse = {
  rows: DoctorUpsellingRow[];
  meta: { start_date: string; end_date: string; count: number; elapsed_ms?: number };
};

export type ConsultantRevenueRow = {
  consultant_id: number;
  consultant_name: string;
  total_consultation_revenue: number;
  total_consumed_amount: number;
};

export type ConsultantRevenueResponse = {
  rows: ConsultantRevenueRow[];
  meta: {
    empty: boolean;
    message: string | null;
    start_date: string;
    end_date: string;
    count: number;
    elapsed_ms?: number;
  };
};

export type UpsellingRequest = {
  location_id?: number[];
  date_range?: string;
};

export type DoctorUpsellingDetailRow = {
  package_id: number;
  service_id: number;
  service_name: string;
  patient_id: number | null;
  patient_name: string;
  scheduled_date: string | null;
  sold_at: string | null;
  amount: number;
};

export type DoctorUpsellingDetailResponse = {
  doctor_id: number;
  doctor_name: string;
  total_amount: number;
  unique_upsellings: number;
  rows: DoctorUpsellingDetailRow[];
  meta: { start_date: string; end_date: string; count: number; elapsed_ms?: number };
};

// ── Upsell COLLECTED (cash basis for monthly incentives) ──────────────
// Collected is counted by RECEIPT MONTH (when money actually arrives), a
// different time axis from Booked (by sale date). See the backend spec.

export type DoctorCollectedRow = {
  doctor_id: number;
  doctor_name: string;
  booked_in_month: number;
  collected_amount: number;
  gap: number;
};

export type DoctorCollectedResponse = {
  rows: DoctorCollectedRow[];
  meta: { month: string; count: number; elapsed_ms?: number };
};

export type DoctorCollectedLedgerRow = {
  package_id: number;
  line_id: number;
  service_id: number;
  service_name: string;
  patient_name: string;
  sold_at: string | null;
  line_value: number;
  collected_in_month: number;
  is_consumed: boolean;
  consumed_at: string | null;
};

export type DoctorCollectedLedgerResponse = {
  doctor_id: number;
  doctor_name: string;
  month: string;
  total_collected: number;
  rows: DoctorCollectedLedgerRow[];
  meta: { month: string; count: number; elapsed_ms?: number };
};

export type CollectedRequest = {
  location_id?: number[];
  /** Target month as `YYYY-MM`. */
  month?: string;
};

export async function fetchUpsellingFilters(signal?: AbortSignal): Promise<UpsellingFilters> {
  return api.get<UpsellingFilters>('/api/reports/upselling/filters', { signal });
}

export async function fetchDoctorCollectedReport(
  payload: CollectedRequest,
  signal?: AbortSignal,
): Promise<DoctorCollectedResponse> {
  return api.post<DoctorCollectedResponse>(
    '/api/reports/upselling/collected',
    buildCollectedBody(payload),
    { signal },
  );
}

export async function fetchDoctorCollectedLedger(
  doctorId: number,
  payload: CollectedRequest,
  signal?: AbortSignal,
): Promise<DoctorCollectedLedgerResponse> {
  return api.post<DoctorCollectedLedgerResponse>(
    `/api/reports/upselling/collected/${doctorId}/ledger`,
    buildCollectedBody(payload),
    { signal },
  );
}

function buildCollectedBody(payload: CollectedRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (payload.location_id && payload.location_id.length > 0) body.location_id = payload.location_id;
  if (payload.month) body.month = payload.month;
  return body;
}

export async function fetchDoctorUpsellingReport(
  payload: UpsellingRequest,
  signal?: AbortSignal,
): Promise<DoctorUpsellingResponse> {
  return api.post<DoctorUpsellingResponse>('/api/reports/upselling/doctor', buildBody(payload), { signal });
}

export async function fetchDoctorUpsellingDetail(
  doctorId: number,
  payload: UpsellingRequest,
  signal?: AbortSignal,
): Promise<DoctorUpsellingDetailResponse> {
  return api.post<DoctorUpsellingDetailResponse>(
    `/api/reports/upselling/doctor/${doctorId}/detail`,
    buildBody(payload),
    { signal },
  );
}

export async function fetchConsultantRevenueReport(
  payload: UpsellingRequest,
  signal?: AbortSignal,
): Promise<ConsultantRevenueResponse> {
  return api.post<ConsultantRevenueResponse>(
    '/api/reports/upselling/consultant-revenue',
    buildBody(payload),
    { signal },
  );
}

export function buildDateRange(from: string, to: string): string {
  return `${from} - ${to}`;
}

export function buildExportBody(
  payload: UpsellingRequest & { format: 'pdf' | 'excel' },
): Record<string, unknown> {
  return { ...buildBody(payload), format: payload.format };
}

function buildBody(payload: UpsellingRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (payload.location_id && payload.location_id.length > 0) body.location_id = payload.location_id;
  if (payload.date_range) body.date_range = payload.date_range;
  return body;
}
