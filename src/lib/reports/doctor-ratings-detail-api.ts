import { api } from '../api';

export type DoctorRatingsDetailFilters = {
  locations: Array<{ id: number; name: string }>;
  doctors: Array<{ id: number; name: string }>;
  services: Array<{ id: number; name: string }>;
};

export type DoctorRatingsDetailRow = {
  doctor_id: number | null;
  doctor: string | null;
  service_id: number | null;
  service: string | null;
  avg_rating: number;
  total_feedbacks: number;
};

export type DoctorRatingsDetailStats = {
  overall_avg_rating: number;
  total_feedbacks: number;
  best_rated: { name: string | null; avg_rating: number } | null;
  worst_rated: { name: string | null; avg_rating: number } | null;
};

export type DoctorRatingsDetailResponse = {
  rows: DoctorRatingsDetailRow[];
  stats: DoctorRatingsDetailStats;
  meta: { count: number; elapsed_ms?: number; grouping: 'doctor' | 'service' | 'doctor_service' };
};

export type DoctorRatingsDetailRequest = {
  location_id?: number[];
  doctor_id?: number | null;
  service_id?: number | null;
  date_range: string;
};

export async function fetchDoctorRatingsDetailFilters(
  signal?: AbortSignal,
): Promise<DoctorRatingsDetailFilters> {
  return api.get<DoctorRatingsDetailFilters>('/api/reports/doctor-ratings-detail/filters', { signal });
}

export async function fetchDoctorsForCentres(
  centreIds: number[],
  signal?: AbortSignal,
): Promise<Array<{ id: number; name: string }>> {
  const sp = new URLSearchParams();
  for (const id of centreIds) sp.append('centre_ids[]', String(id));
  const qs = sp.toString();
  const url = qs
    ? `/api/reports/doctor-ratings-detail/doctors?${qs}`
    : '/api/reports/doctor-ratings-detail/doctors';
  const data = await api.get<{ doctors: Array<{ id: number; name: string }> }>(url, { signal });
  return data.doctors ?? [];
}

export async function fetchDoctorRatingsDetailReport(
  payload: DoctorRatingsDetailRequest,
  signal?: AbortSignal,
): Promise<DoctorRatingsDetailResponse> {
  return api.post<DoctorRatingsDetailResponse>(
    '/api/reports/doctor-ratings-detail',
    buildBody(payload),
    { signal },
  );
}

export function buildDateRange(from: string, to: string): string {
  return `${from} - ${to}`;
}

export function buildDoctorRatingsDetailExportBody(
  payload: DoctorRatingsDetailRequest & { format: 'pdf' | 'excel' },
): Record<string, unknown> {
  return { ...buildBody(payload), format: payload.format };
}

function buildBody(payload: DoctorRatingsDetailRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {
    date_range: payload.date_range,
  };
  if (payload.location_id && payload.location_id.length > 0) body.location_id = payload.location_id;
  if (payload.doctor_id) body.doctor_id = payload.doctor_id;
  if (payload.service_id) body.service_id = payload.service_id;
  return body;
}
