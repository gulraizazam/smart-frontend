import { api } from '../api';

export type FollowUpFilters = {
  locations: Array<{ id: number; name: string }>;
};

export type FollowUpReportType = 'default' | 'monthly';

export type FollowUpRow = {
  patient_id: number;
  name: string;
  phone: string | null;
  centre: string | null;
  cash_receive: number;
  settle_amount_with_tax: number;
  balance: number;
  created_at: string | null;
  scheduled_date: string | null;
  is_treatment: 0 | 1;
  location_id: number | null;
};

export type FollowUpResponse = {
  rows: FollowUpRow[];
  meta: { report_type: FollowUpReportType; count: number; elapsed_ms?: number };
};

export type FollowUpRequest = {
  report_type?: FollowUpReportType;
  location_id?: number[];
  patient_id?: number;
  /** Partial match against patient name or phone. */
  search?: string;
  /** "Y-m-d - Y-m-d" — narrows conversion_date (default) or last_arrived (monthly). */
  date_range?: string;
};

export async function fetchFollowUpFilters(signal?: AbortSignal): Promise<FollowUpFilters> {
  return api.get<FollowUpFilters>('/api/reports/follow-up/filters', { signal });
}

export async function fetchFollowUpReport(
  payload: FollowUpRequest,
  signal?: AbortSignal,
): Promise<FollowUpResponse> {
  return api.post<FollowUpResponse>('/api/reports/follow-up', buildBody(payload), { signal });
}

export function buildFollowUpExportBody(
  payload: FollowUpRequest & { format: 'pdf' | 'excel' },
): Record<string, unknown> {
  return { ...buildBody(payload), format: payload.format };
}

function buildBody(payload: FollowUpRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (payload.report_type) body.report_type = payload.report_type;
  if (payload.location_id && payload.location_id.length > 0) body.location_id = payload.location_id;
  if (payload.patient_id) body.patient_id = payload.patient_id;
  if (payload.search && payload.search.trim() !== '') body.search = payload.search.trim();
  if (payload.date_range) body.date_range = payload.date_range;
  return body;
}

export function buildDateRange(from: string, to: string): string {
  return `${from} - ${to}`;
}
