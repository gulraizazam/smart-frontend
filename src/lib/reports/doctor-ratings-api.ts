import { api } from '../api';

/**
 * Doctor Ratings (Feedback) report client. Wraps the legacy
 * `/admin/reports/feedbacks_reports` flow as a clean JSON API:
 *   GET  /api/reports/doctor-ratings/filters → dropdown payload + summary
 *   POST /api/reports/doctor-ratings/data    → filtered rows
 *
 * Filters returned by the server map 1:1 to the legacy form: centre_ids
 * multi-select, doctor single-select, service single-select, date_from/to.
 */

export type DoctorRatingsFilters = {
  doctors: Array<{ id: number; name: string }>;
  locations: Array<{ id: number; name: string }>;
  services: Array<{ id: number; name: string }>;
  /** All-time per-doctor average + total — shown when no filter is applied. */
  summary: DoctorRatingsRow[];
};

export type DoctorRatingsRow = {
  doctor_id: number | null;
  doctor: { id: number; name: string } | null;
  service_id: number | null;
  service: { id: number; name: string } | null;
  avg_rating: number;
  total_feedbacks: number;
};

export type DoctorRatingsGroupKey = 'doctor' | 'service' | 'doctor+service';

export type DoctorRatingsResult = {
  rows: DoctorRatingsRow[];
  group_by: DoctorRatingsGroupKey;
  filters: {
    centre_ids: number[];
    doctor_id: number | null;
    service_id: number | null;
    date_from: string;
    date_to: string;
  };
};

export type DoctorRatingsRequest = {
  centre_ids?: number[];
  doctor_id?: number | null;
  service_id?: number | null;
  date_from: string;
  date_to: string;
};

export async function fetchDoctorRatingsFilters(signal?: AbortSignal): Promise<DoctorRatingsFilters> {
  return api.get<DoctorRatingsFilters>('/api/reports/doctor-ratings/filters', { signal });
}

/**
 * Doctor list narrowed by centre selection. Pass an empty array to get the
 * full active-doctor list (same as the initial filters payload). Mirrors
 * the legacy "on centre change → reload doctors" behaviour.
 */
/**
 * Build the query string for the export endpoint. The export route is GET so
 * the SPA can trigger a real download (browser handles the file save dialog).
 */
export function buildDoctorRatingsExportUrl(
  payload: DoctorRatingsRequest & { format: 'pdf' | 'excel' },
): string {
  const sp = new URLSearchParams();
  sp.set('format', payload.format);
  sp.set('date_from', payload.date_from);
  sp.set('date_to', payload.date_to);
  if (payload.centre_ids && payload.centre_ids.length > 0) {
    for (const id of payload.centre_ids) sp.append('centre_ids[]', String(id));
  }
  if (payload.doctor_id) sp.set('doctor_id', String(payload.doctor_id));
  if (payload.service_id) sp.set('service_id', String(payload.service_id));
  return `/api/reports/doctor-ratings/export?${sp.toString()}`;
}

export async function fetchDoctorsForCentres(
  centreIds: number[],
  signal?: AbortSignal,
): Promise<Array<{ id: number; name: string }>> {
  const sp = new URLSearchParams();
  for (const id of centreIds) sp.append('centre_ids[]', String(id));
  const qs = sp.toString();
  const url = qs
    ? `/api/reports/doctor-ratings/doctors?${qs}`
    : '/api/reports/doctor-ratings/doctors';
  const data = await api.get<{ doctors: Array<{ id: number; name: string }> }>(url, { signal });
  return data.doctors ?? [];
}

/**
 * Per-doctor category-wise (parent service → child treatments) average
 * ratings. Optionally scoped to the date range carried from the Doctor
 * Ratings report; omit the range for an all-time breakdown.
 */
export type DoctorFeedbackTreatment = {
  id: number;
  name: string;
  color?: string | null;
  avg_rating: number;
};

export type DoctorFeedbackService = {
  id: number;
  name: string;
  color?: string | null;
  avg_rating: number;
  treatments: DoctorFeedbackTreatment[];
};

export type DoctorFeedbackByService = {
  doctor_id: number;
  doctor_name?: string | null;
  overall_avg_rating?: number;
  total_feedbacks?: number;
  services: DoctorFeedbackService[];
};

export async function fetchDoctorFeedbackByService(
  doctorId: number,
  range?: { from?: string | null; to?: string | null },
  signal?: AbortSignal,
): Promise<DoctorFeedbackByService> {
  const qs = new URLSearchParams();
  if (range?.from && range?.to) {
    qs.set('date_from', range.from);
    qs.set('date_to', range.to);
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return api.get<DoctorFeedbackByService>(
    `/api/reports/doctor-ratings/${doctorId}/by-service${suffix}`,
    { signal },
  );
}

export async function fetchDoctorRatingsReport(
  payload: DoctorRatingsRequest,
  signal?: AbortSignal,
): Promise<DoctorRatingsResult> {
  // The server expects centre_ids as an array; omit when empty so the
  // backend falls back to the user's allowed centres (ACL).
  const body: Record<string, unknown> = {
    date_from: payload.date_from,
    date_to: payload.date_to,
  };
  if (payload.centre_ids && payload.centre_ids.length > 0) body.centre_ids = payload.centre_ids;
  if (payload.doctor_id) body.doctor_id = payload.doctor_id;
  if (payload.service_id) body.service_id = payload.service_id;
  return api.post<DoctorRatingsResult>('/api/reports/doctor-ratings/data', body, { signal });
}
