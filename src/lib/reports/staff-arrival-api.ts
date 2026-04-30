import { api } from '../api';

/**
 * Staff Wise Arrival report client. Wraps:
 *   GET  /api/reports/staff-wise-arrival/filters → centres + role-restricted users
 *   POST /api/reports/staff-wise-arrival         → aggregate KPIs
 *
 * The report mirrors the legacy Blade view: every two consecutive
 * AppointmentsDailyStats rows for the same appointment count as one "set"
 * (a scheduled appointment); a set is "arrived" if any row carries an
 * arrived/converted status. Walk-ins are arrivals recorded by FDM-role
 * users — only counted when no `created_by` filter is applied.
 *
 * The "Created by" dropdown is restricted to users carrying the FDM, CSR,
 * or CSR Supervisor roles — those are the staff this report attributes
 * arrivals to. The backend enforces the restriction.
 */

export type StaffArrivalFilters = {
  locations: Array<{ id: number; name: string }>;
  users: Array<{ id: number; name: string }>;
};

export type StaffArrivalStats = {
  total_scheduled: number;
  total_scheduled_without_walkin: number;
  arrived: number;
  arrived_without_walkin: number;
  walkin_customers: number;
  arrival_ratio: number;
  arrival_ratio_without_walkin: number;
  user_name: string;
  centre_label: string;
};

export type StaffArrivalResponse = {
  stats: StaffArrivalStats;
  meta: {
    start_date: string | null;
    end_date: string | null;
  };
};

export type StaffArrivalRequest = {
  date_range: string;
  location_id?: number[];
  created_by?: number | null;
};

export async function fetchStaffArrivalFilters(signal?: AbortSignal): Promise<StaffArrivalFilters> {
  const data = await api.get<{
    locations: Array<{ id: number; name: string }>;
    users: Array<{ id: number; name: string }>;
  }>('/api/reports/staff-wise-arrival/filters', { signal });
  return {
    locations: data.locations ?? [],
    users: data.users ?? [],
  };
}

export async function fetchStaffArrivalReport(
  payload: StaffArrivalRequest,
  signal?: AbortSignal,
): Promise<StaffArrivalResponse> {
  const body: Record<string, unknown> = { date_range: payload.date_range };
  if (payload.location_id && payload.location_id.length > 0) body.location_id = payload.location_id;
  if (payload.created_by != null) body.created_by = payload.created_by;
  return api.post<StaffArrivalResponse>('/api/reports/staff-wise-arrival', body, { signal });
}

export function buildDateRange(from: string, to: string): string {
  return `${from} - ${to}`;
}
