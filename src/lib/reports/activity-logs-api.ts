import { api } from '../api';

/**
 * Activity Logs report client. Wraps:
 *   GET  /api/reports/activity-logs/filters → centres, services, users, tags
 *   POST /api/reports/activity-logs         → cursor-paginated rows
 *   POST /api/reports/activity-logs/export  → PDF / XLSX
 */

export type ActivityLogFilters = {
  locations: Array<{ id: number; name: string }>;
  services: Array<{ id: number; name: string }>;
  users: Array<{ id: number; name: string }>;
  tags: Array<{ id: string; name: string; color: string | null }>;
};

export type ActivityLogRow = {
  type: string | null;
  description: string;
  description_html: string;
  created_at: string | null;
  time_formatted: string | null;
  time_short: string | null;
};

export type ActivityLogsResponse = {
  rows: ActivityLogRow[];
  next_cursor: string | null;
  total: number | null;
  meta: {
    start_date: string | null;
    end_date: string | null;
    elapsed_ms?: number;
  };
};

export type ActivityLogsRequest = {
  date_range?: string;
  location_id?: number[];
  service_id?: string;
  user_id?: number | string;
  activity_type?: string;
  search?: string;
  patient_id?: number;
  amount_min?: number | null;
  amount_max?: number | null;
  tags?: string[];
  cursor?: string | null;
};

export async function fetchActivityLogsFilters(signal?: AbortSignal): Promise<ActivityLogFilters> {
  return api.get<ActivityLogFilters>('/api/reports/activity-logs/filters', { signal });
}

export async function fetchActivityLogs(
  payload: ActivityLogsRequest,
  signal?: AbortSignal,
): Promise<ActivityLogsResponse> {
  return api.post<ActivityLogsResponse>('/api/reports/activity-logs', buildBody(payload), { signal });
}

export function buildDateRange(from: string, to: string): string {
  return `${from} - ${to}`;
}

export function buildActivityLogsExportBody(
  payload: ActivityLogsRequest & { format: 'pdf' | 'excel' },
): Record<string, unknown> {
  return { ...buildBody(payload), format: payload.format };
}

function buildBody(payload: ActivityLogsRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (payload.date_range) body.date_range = payload.date_range;
  if (payload.location_id && payload.location_id.length > 0) body.location_id = payload.location_id;
  if (payload.service_id) body.service_id = payload.service_id;
  if (payload.user_id) body.user_id = payload.user_id;
  if (payload.activity_type && payload.activity_type !== 'all') body.activity_type = payload.activity_type;
  if (payload.search) body.search = payload.search;
  if (payload.patient_id) body.patient_id = payload.patient_id;
  if (payload.amount_min != null) body.amount_min = payload.amount_min;
  if (payload.amount_max != null) body.amount_max = payload.amount_max;
  if (payload.tags && payload.tags.length > 0) body.tags = payload.tags;
  if (payload.cursor) body.cursor = payload.cursor;
  return body;
}
