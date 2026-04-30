import { api } from '../api';

/**
 * Conversion report client. Wraps:
 *   GET  /api/reports/conversion/filters → centres + services + doctors
 *   GET  /api/reports/conversion/doctors → centre-narrowed doctor list
 *   POST /api/reports/conversion         → JSON data
 *   POST /api/reports/conversion/export  → PDF / XLSX
 */

export type ConversionFilters = {
  locations: Array<{ id: number; name: string }>;
  services: Array<{ id: number; name: string }>;
  doctors: Array<{ id: number; name: string }>;
};

export type ConversionRow = {
  patient_id: number | null;
  appointment_id: number | null;
  doctor: string | null;
  client: string | null;
  phone: string | null;
  service: string | null;
  region: string | null;
  city: string | null;
  centre: string | null;
  doi: string | null;
  converted: string;
  conversion_spend: number;
  conversion_date: string | null;
  client_value: number;
};

export type ConversionLocationRow = {
  centre: string;
  total_count: number;
  total: number;
};

export type ConversionCategoryRow = {
  service: string;
  total_arrival: number;
  total_conversion: number;
  avg: number;
  sum: number;
};

export type ConversionStats = {
  total_conversion: number;
  total_arrival: number;
  max_conversion: number | null;
  min_conversion: number | null;
  arrival_to_conversion_ratio: number;
  average_client_conversion: number;
  avg_client_value: number;
};

export type ConversionResponse = {
  rows: ConversionRow[];
  location_data: ConversionLocationRow[];
  category_data: ConversionCategoryRow[];
  stats: ConversionStats;
  meta: {
    start_date: string | null;
    end_date: string | null;
    centres: number;
    elapsed_ms?: number;
  };
};

export type ConversionRequest = {
  location_id?: number[];
  doctor_id?: number | null;
  service_id?: number | null;
  date_range?: string;
};

export async function fetchConversionFilters(signal?: AbortSignal): Promise<ConversionFilters> {
  return api.get<ConversionFilters>('/api/reports/conversion/filters', { signal });
}

export async function fetchDoctorsForCentres(
  centreIds: number[],
  signal?: AbortSignal,
): Promise<Array<{ id: number; name: string }>> {
  const sp = new URLSearchParams();
  for (const id of centreIds) sp.append('centre_ids[]', String(id));
  const qs = sp.toString();
  const url = qs
    ? `/api/reports/conversion/doctors?${qs}`
    : '/api/reports/conversion/doctors';
  const data = await api.get<{ doctors: Array<{ id: number; name: string }> }>(url, { signal });
  return data.doctors ?? [];
}

export async function fetchConversionReport(
  payload: ConversionRequest,
  signal?: AbortSignal,
): Promise<ConversionResponse> {
  return api.post<ConversionResponse>('/api/reports/conversion', buildBody(payload), { signal });
}

export function buildDateRange(from: string, to: string): string {
  return `${from} - ${to}`;
}

export function buildConversionExportBody(
  payload: ConversionRequest & { format: 'pdf' | 'excel' },
): Record<string, unknown> {
  return { ...buildBody(payload), format: payload.format };
}

function buildBody(payload: ConversionRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (payload.location_id && payload.location_id.length > 0) body.location_id = payload.location_id;
  if (payload.doctor_id) body.doctor_id = payload.doctor_id;
  if (payload.service_id) body.service_id = payload.service_id;
  if (payload.date_range) body.date_range = payload.date_range;
  return body;
}
