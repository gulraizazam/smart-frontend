import { api } from '../api';

export type FutureTreatmentsFilters = {
  locations: Array<{ id: number; name: string }>;
  services: Array<{ id: number; name: string }>;
};

export type FutureTreatmentRow = {
  patient_name: string;
  service_name: string;
  scheduled_date: string;
  appointment_status: string;
};

export type FutureTreatmentsResponse = {
  rows: FutureTreatmentRow[];
  meta: { start_date: string | null; end_date: string | null; count: number; elapsed_ms?: number };
};

export type FutureTreatmentsRequest = {
  location_id?: number[];
  service_id?: string | number | null;
};

export async function fetchFutureTreatmentsFilters(signal?: AbortSignal): Promise<FutureTreatmentsFilters> {
  return api.get<FutureTreatmentsFilters>('/api/reports/future-treatments/filters', { signal });
}

export async function fetchFutureTreatmentsReport(
  payload: FutureTreatmentsRequest,
  signal?: AbortSignal,
): Promise<FutureTreatmentsResponse> {
  return api.post<FutureTreatmentsResponse>('/api/reports/future-treatments', buildBody(payload), { signal });
}

export function buildFutureTreatmentsExportBody(
  payload: FutureTreatmentsRequest & { format: 'pdf' | 'excel' },
): Record<string, unknown> {
  return { ...buildBody(payload), format: payload.format };
}

function buildBody(payload: FutureTreatmentsRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (payload.location_id && payload.location_id.length > 0) body.location_id = payload.location_id;
  if (payload.service_id) body.service_id = String(payload.service_id);
  return body;
}
