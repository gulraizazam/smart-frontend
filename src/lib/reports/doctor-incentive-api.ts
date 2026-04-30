import { api } from '../api';

/**
 * Doctor Incentive report client. Wraps:
 *   GET  /api/reports/doctor-incentive/filters → centres + doctors
 *   GET  /api/reports/doctor-incentive/doctors → centre-narrowed doctor list
 *   POST /api/reports/doctor-incentive         → JSON data
 *   POST /api/reports/doctor-incentive/export  → PDF / XLSX
 *
 * The report has two response shapes ("modes") — aggregate when no doctor
 * is selected, doctor-scoped when one is. Callers narrow on `meta.mode`.
 */

export type DoctorIncentiveFilters = {
  locations: Array<{ id: number; name: string }>;
  doctors: Array<{ id: number; name: string }>;
};

export type DoctorIncentiveMonthRow = {
  month: string;
  monthly_total: number;
};

export type DoctorIncentivePatientRow = {
  patient_id: number | null;
  patient_name: string;
  scheduled_date: string | null;
  payment_date: string | null;
  cash_amount: number;
};

export type DoctorIncentiveAggregate = {
  mode: 'aggregate';
  total_revenue: number;
  total_revenue_in: number;
  total_refund: number;
  month_wise_revenue: DoctorIncentiveMonthRow[];
  meta: ReportMeta;
};

export type DoctorIncentiveDoctor = {
  mode: 'doctor';
  total_doctor_revenue: number;
  total_cash_amount: number;
  diff: number;
  patients: DoctorIncentivePatientRow[];
  meta: ReportMeta;
};

export type ReportMeta = {
  mode: 'aggregate' | 'doctor';
  start_date: string | null;
  end_date: string | null;
  doctor_id: number | null;
  centres: number;
  elapsed_ms?: number;
};

export type DoctorIncentiveResponse = DoctorIncentiveAggregate | DoctorIncentiveDoctor;

export type DoctorIncentiveRequest = {
  location_id?: number[];
  doctor_id?: number | null;
  date_range?: string;
};

export async function fetchDoctorIncentiveFilters(
  signal?: AbortSignal,
): Promise<DoctorIncentiveFilters> {
  return api.get<DoctorIncentiveFilters>('/api/reports/doctor-incentive/filters', { signal });
}

export async function fetchDoctorsForCentres(
  centreIds: number[],
  signal?: AbortSignal,
): Promise<Array<{ id: number; name: string }>> {
  const sp = new URLSearchParams();
  for (const id of centreIds) sp.append('centre_ids[]', String(id));
  const qs = sp.toString();
  const url = qs
    ? `/api/reports/doctor-incentive/doctors?${qs}`
    : '/api/reports/doctor-incentive/doctors';
  const data = await api.get<{ doctors: Array<{ id: number; name: string }> }>(url, { signal });
  return data.doctors ?? [];
}

export async function fetchDoctorIncentiveReport(
  payload: DoctorIncentiveRequest,
  signal?: AbortSignal,
): Promise<DoctorIncentiveResponse> {
  const body = buildBody(payload);
  return api.post<DoctorIncentiveResponse>('/api/reports/doctor-incentive', body, { signal });
}

export function buildDateRange(from: string, to: string): string {
  return `${from} - ${to}`;
}

export function buildDoctorIncentiveExportBody(
  payload: DoctorIncentiveRequest & { format: 'pdf' | 'excel' },
): Record<string, unknown> {
  return { ...buildBody(payload), format: payload.format };
}

function buildBody(payload: DoctorIncentiveRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (payload.location_id && payload.location_id.length > 0) body.location_id = payload.location_id;
  if (payload.doctor_id) body.doctor_id = payload.doctor_id;
  if (payload.date_range) body.date_range = payload.date_range;
  return body;
}
