import { api } from '../api';

/**
 * Appointments report client. Wraps:
 *   POST /api/reports/appointments         → filtered rows
 *   POST /api/reports/appointments/export  → PDF / Excel download
 *
 * Filters (centres + users) are sourced from the shared
 * `/api/reports/general-sales/filters` endpoint — no separate filters
 * endpoint exists for this report.
 *
 * Each row represents a consultation appointment whose first invoice was
 * created within the chosen time interval (10 / 20 / 30 minutes) of the
 * appointment's creation.
 */

export type AppointmentsFilters = {
  locations: Array<{ id: number; name: string }>;
  users: Array<{ id: number; name: string }>;
};

export type AppointmentsReportRow = {
  patient_id: number | null;
  patient_name: string;
  scheduled_date: string | null;
  scheduled_time: string | null;
  location: string;
  created_at: string | null;
  arrival_date_time: string | null;
  created_by: string;
};

export type AppointmentsReportResponse = {
  rows: AppointmentsReportRow[];
  meta: {
    total: number;
    start_date: string | null;
    end_date: string | null;
    time_interval: number;
  };
};

export type TimeInterval = 10 | 20 | 30;

export type AppointmentsReportRequest = {
  date_range: string;
  /** Minutes between appointment creation and first invoice. */
  time: TimeInterval;
  /** Centre IDs — empty/undefined falls back to ACL centres on the server. */
  centre_id?: number[];
  /** User ID who created the appointment. */
  created_by?: number | null;
};

export async function fetchAppointmentsFilters(signal?: AbortSignal): Promise<AppointmentsFilters> {
  // Reuse the General Sales filters endpoint — it already exposes the same
  // centre + user lists this report needs, and adding a duplicate endpoint
  // on the backend just for two fields isn't worth the surface area.
  const data = await api.get<{
    locations: Array<{ id: number; name: string }>;
    users: Array<{ id: number; name: string }>;
  }>('/api/reports/general-sales/filters', { signal });
  return {
    locations: data.locations ?? [],
    users: data.users ?? [],
  };
}

export async function fetchAppointmentsReport(
  payload: AppointmentsReportRequest,
  signal?: AbortSignal,
): Promise<AppointmentsReportResponse> {
  const body: Record<string, unknown> = {
    date_range: payload.date_range,
    time: payload.time,
  };
  if (payload.centre_id && payload.centre_id.length > 0) body.centre_id = payload.centre_id;
  if (payload.created_by != null) body.created_by = payload.created_by;
  return api.post<AppointmentsReportResponse>('/api/reports/appointments', body, { signal });
}

export function buildDateRange(from: string, to: string): string {
  return `${from} - ${to}`;
}

export function buildAppointmentsExportBody(
  payload: AppointmentsReportRequest & { format: 'pdf' | 'excel' },
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    date_range: payload.date_range,
    time: payload.time,
    format: payload.format,
  };
  if (payload.centre_id && payload.centre_id.length > 0) body.centre_id = payload.centre_id;
  if (payload.created_by != null) body.created_by = payload.created_by;
  return body;
}
