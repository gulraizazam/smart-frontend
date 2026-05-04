import { api } from '../api';

/**
 * Doctor Revenue report client.
 *
 *   GET  /api/reports/doctor-revenue/filters → centres
 *   POST /api/reports/doctor-revenue         → per-doctor totals
 *   POST /api/reports/doctor-revenue/detail  → transaction list for one doctor
 *   POST /api/reports/doctor-revenue/export  → PDF / XLSX (server streams blob)
 *
 * Pulls from `package_advances` (cash_flow=in, non-cancelled, non-tax,
 * non-adjustment) joined through packages → appointments → doctor; refunds
 * (cash_flow=out, is_refund=1) are subtracted. Payments without a doctor
 * link bucket into a synthetic "Unassigned" row keyed as doctor_id 0.
 */

export type DoctorRevenueFilters = {
  locations: Array<{ id: number; name: string }>;
};

export type DoctorRevenueRow = {
  doctor_id: number;
  doctor_name: string;
  total_revenue: number;
};

export type DoctorRevenueResponse = {
  rows: DoctorRevenueRow[];
  totals: { total_revenue: number; doctor_count: number };
  meta: { start_date: string | null; end_date: string | null; message?: string | null };
};

export type DoctorRevenueDetailTx = {
  id: number;
  created_at: string;
  cash_flow: 'in' | 'out' | string;
  cash_amount: number;
  package_id: number | null;
  package_name: string | null;
  patient_id: number | null;
  patient_name: string | null;
  payment_mode: string | null;
};

export type DoctorRevenueDetailResponse = {
  doctor_name: string;
  transactions: DoctorRevenueDetailTx[];
  totals: {
    total_revenue: number;
    total_payments: number;
    total_refunds: number;
    unique_packages: number;
  };
  meta: { start_date: string | null; end_date: string | null; doctor_id: number };
};

export type DoctorRevenueRequest = {
  date_range: string;
  centre_id?: number[];
  doctor_id?: number;
};

export async function fetchDoctorRevenueFilters(signal?: AbortSignal): Promise<DoctorRevenueFilters> {
  return api.get<DoctorRevenueFilters>('/api/reports/doctor-revenue/filters', { signal });
}

export async function fetchDoctorRevenueReport(
  payload: DoctorRevenueRequest,
  signal?: AbortSignal,
): Promise<DoctorRevenueResponse> {
  return api.post<DoctorRevenueResponse>('/api/reports/doctor-revenue', buildBody(payload), { signal });
}

export async function fetchDoctorRevenueDetail(
  payload: DoctorRevenueRequest & { doctor_id: number },
  signal?: AbortSignal,
): Promise<DoctorRevenueDetailResponse> {
  return api.post<DoctorRevenueDetailResponse>(
    '/api/reports/doctor-revenue/detail',
    buildBody(payload),
    { signal },
  );
}

export function buildDoctorRevenueExportBody(
  payload: DoctorRevenueRequest & { format: 'pdf' | 'excel' },
): Record<string, unknown> {
  return { ...buildBody(payload), format: payload.format };
}

export function buildDateRange(from: string, to: string): string {
  return `${from} - ${to}`;
}

function buildBody(payload: DoctorRevenueRequest): Record<string, unknown> {
  const body: Record<string, unknown> = { date_range: payload.date_range };
  if (payload.centre_id && payload.centre_id.length > 0) body.centre_id = payload.centre_id;
  if (payload.doctor_id !== undefined && payload.doctor_id !== null) body.doctor_id = payload.doctor_id;
  return body;
}
