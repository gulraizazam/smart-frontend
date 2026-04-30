import { api } from '../api';

/**
 * Non-Converted Customer (Arrived-Not-Converted) report client. Wraps:
 *   POST /api/reports/arrived-not-converted → patient rows
 *
 * Filter sources (centres / parent services / doctors) come from the shared
 * general-sales filters endpoint — no dedicated filter endpoint exists for
 * this report, and the lookup payload is identical.
 */

export type NonConvertedFilters = {
  locations: Array<{ id: number; name: string }>;
  services: Array<{ id: number; name: string }>;
  doctors: Array<{ id: number; name: string }>;
};

export type NonConvertedRow = {
  patient_id: number | null;
  patient_name: string;
  /** Only present if the current user has the `contact` gate. */
  phone?: string | null;
  service: string;
  doctor: string;
  centre: string;
  scheduled_date: string | null;
};

export type NonConvertedResponse = {
  rows: NonConvertedRow[];
  meta: {
    total: number;
    start_date: string | null;
    end_date: string | null;
  };
};

export type NonConvertedRequest = {
  date_range: string;
  /** Empty/undefined falls back to the user's ACL centres on the server. */
  location_id?: number[];
  doctor_id?: number | null;
  service_id?: number | null;
};

export async function fetchNonConvertedFilters(signal?: AbortSignal): Promise<NonConvertedFilters> {
  // Reuse the General Sales filters endpoint — same locations/services/doctors
  // shape, no need for a duplicate backend route.
  const data = await api.get<{
    locations: Array<{ id: number; name: string }>;
    services: Array<{ id: number; name: string }>;
    doctors: Array<{ id: number; name: string }>;
  }>('/api/reports/general-sales/filters', { signal });
  return {
    locations: data.locations ?? [],
    services: data.services ?? [],
    doctors: data.doctors ?? [],
  };
}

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

export async function fetchNonConvertedReport(
  payload: NonConvertedRequest,
  signal?: AbortSignal,
): Promise<NonConvertedResponse> {
  const body: Record<string, unknown> = { date_range: payload.date_range };
  if (payload.location_id && payload.location_id.length > 0) body.location_id = payload.location_id;
  if (payload.doctor_id) body.doctor_id = payload.doctor_id;
  if (payload.service_id) body.service_id = payload.service_id;
  return api.post<NonConvertedResponse>('/api/reports/arrived-not-converted', body, { signal });
}

export function buildDateRange(from: string, to: string): string {
  return `${from} - ${to}`;
}

export function buildNonConvertedExportBody(
  payload: NonConvertedRequest & { format: 'pdf' | 'excel' },
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    date_range: payload.date_range,
    format: payload.format,
  };
  if (payload.location_id && payload.location_id.length > 0) body.location_id = payload.location_id;
  if (payload.doctor_id) body.doctor_id = payload.doctor_id;
  if (payload.service_id) body.service_id = payload.service_id;
  return body;
}
