import { api } from '../api';

/**
 * General Sales report family. Wraps the existing JSON endpoint at
 * `POST /api/reports/general-sales` plus a small filters-data endpoint we
 * added for the SPA.
 *
 * The server returns a `report_type`-tagged response; the row shape varies
 * per type so callers should narrow on `meta.report_type`.
 */

export type GeneralSalesReportType =
  | 'general_revenue_report_detail'
  | 'general_revenue_report_summary'
  | 'daily_employee_stats'
  | 'gender_wise_revenue'
  | 'services_sold';

export type GeneralSalesFilters = {
  locations: Array<{ id: number; name: string }>;
  services: Array<{ id: number; name: string }>;
  doctors: Array<{ id: number; name: string }>;
  users: Array<{ id: number; name: string }>;
  genders: Array<{ id: string; name: string }>;
};

export async function fetchGeneralSalesFilters(signal?: AbortSignal): Promise<GeneralSalesFilters> {
  return api.get<GeneralSalesFilters>('/api/reports/general-sales/filters', { signal });
}

/**
 * Doctor list narrowed by centre selection. Mirrors the same pattern used
 * by the Doctor Ratings report — when the user picks centres the doctor
 * dropdown reloads to show only doctors allocated to those centres.
 * Empty `centreIds` returns the full active-doctor list.
 */
export async function fetchDoctorsForCentres(
  centreIds: number[],
  signal?: AbortSignal,
): Promise<Array<{ id: number; name: string }>> {
  const sp = new URLSearchParams();
  for (const id of centreIds) sp.append('centre_ids[]', String(id));
  const qs = sp.toString();
  const url = qs
    ? `/api/reports/general-sales/doctors?${qs}`
    : '/api/reports/general-sales/doctors';
  const data = await api.get<{ doctors: Array<{ id: number; name: string }> }>(url, { signal });
  return data.doctors ?? [];
}

// ---------------------------------------------------------------------------
// Row shapes — one type per report.
// ---------------------------------------------------------------------------

export type SalesDetailRow = {
  id: number;
  name: string;
  city: string | null;
  region: string | null;
  revenue_data: Array<{
    patient_id: number | null;
    patient: string | null;
    gender: string | null;
    phone: string | null;
    transtype: string | null;
    payment_mode: string | null;
    cash_flow: string | null;
    revenue_cash_in: number;
    revenue_card_in: number;
    revenue_bank_in: number;
    refund_out: number;
    balance: number;
    created_at: string | null;
  }>;
};

export type SalesSummaryRow = {
  id: number;
  name: string;
  city: string | null;
  region: string | null;
  revenue_cash_in: number;
  revenue_card_in: number;
  revenue_bank_in: number;
  refund_out: number;
  in_hand: number;
  male_revenue: number;
  female_revenue: number;
};

export type DoctorWiseSummaryRow = {
  id: number;
  name: string;
  records: Array<{ id: number; name: string; amount: number }>;
};

export type GenderWiseRevenueRow = {
  id: number;
  name: string;
  male_revenue: number;
  female_revenue: number;
  unknown_gender_revenue: number;
  total_revenue: number;
  male_count: number;
  female_count: number;
  unknown_gender_count: number;
  total_count: number;
};

export type ServicesSoldRow = {
  service_id: number;
  service_name: string | null;
  service_price: number;
  location_id: number | null;
  centre_name: string | null;
  total_sold: number;
};

export type ServicesSoldRanking = {
  service_id: number;
  service_name: string | null;
  total_sold: number;
} | null;

export type GeneralSalesTotals = {
  total_revenue_cash_in: number;
  total_revenue_card_in: number;
  total_revenue_bank_in: number;
  total_refund: number;
  total_revenue: number;
  /** Populated only when the report type is `services_sold`. */
  most_sold?: ServicesSoldRanking;
  least_sold?: ServicesSoldRanking;
};

export type GeneralSalesResponse<TRow> = {
  rows: TRow[];
  totals: Partial<GeneralSalesTotals>;
  meta: {
    report_type: GeneralSalesReportType;
    start_date: string | null;
    end_date: string | null;
  };
};

export type GeneralSalesRequest = {
  report_type: GeneralSalesReportType;
  /** Y-m-d - Y-m-d (the legacy format); we build it client-side. */
  date_range: string;
  /** Used by detail report (location_id_com), array of centre ids. */
  location_id_com?: number[];
  /** Used by other reports (location_id), array of centre ids. */
  location_id?: number[];
  service_id?: number | null;
  doctor_id?: number | null;
  patient_id?: number | null;
  user_id?: number | null;
  gender_id?: string | null;
};

export async function fetchGeneralSalesReport<TRow = unknown>(
  payload: GeneralSalesRequest,
  signal?: AbortSignal,
): Promise<GeneralSalesResponse<TRow>> {
  // The server returns the envelope { success, data: { rows, totals, meta } }.
  // api.post unwraps `.data` for us.
  const body: Record<string, unknown> = {
    report_type: payload.report_type,
    date_range: payload.date_range,
  };
  if (payload.location_id_com && payload.location_id_com.length > 0) {
    body.location_id_com = payload.location_id_com;
  }
  if (payload.location_id && payload.location_id.length > 0) {
    body.location_id = payload.location_id;
  }
  if (payload.service_id) body.service_id = payload.service_id;
  if (payload.doctor_id) body.doctor_id = payload.doctor_id;
  if (payload.patient_id) body.patient_id = payload.patient_id;
  if (payload.user_id) body.user_id = payload.user_id;
  if (payload.gender_id) body.gender_id = payload.gender_id;
  return api.post<GeneralSalesResponse<TRow>>('/api/reports/general-sales', body, { signal });
}

/** Combine two ISO Y-m-d strings into the legacy "from - to" format. */
export function buildDateRange(from: string, to: string): string {
  return `${from} - ${to}`;
}

/**
 * Body for the General Sales export POST. Same shape as the data POST plus
 * a `format` discriminator. Server streams a PDF or XLSX back.
 */
export function buildGeneralSalesExportBody(
  payload: GeneralSalesRequest & { format: 'pdf' | 'excel' },
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    report_type: payload.report_type,
    date_range: payload.date_range,
    format: payload.format,
  };
  if (payload.location_id_com && payload.location_id_com.length > 0) {
    body.location_id_com = payload.location_id_com;
  }
  if (payload.location_id && payload.location_id.length > 0) {
    body.location_id = payload.location_id;
  }
  if (payload.service_id) body.service_id = payload.service_id;
  if (payload.doctor_id) body.doctor_id = payload.doctor_id;
  if (payload.gender_id) body.gender_id = payload.gender_id;
  return body;
}
