import { api } from '../api';

/**
 * Membership report client. Wraps the legacy `/admin/reports/membership_reports`
 * flow:
 *   GET  /api/reports/memberships/filters → centres + membership types
 *   POST /api/reports/memberships         → filtered rows
 *
 * Each row represents a membership service consumed/assigned to a user; one
 * row per (user, service, package). Membership type "no_membership" is a
 * sentinel that returns rows for users without any membership at all.
 */

export type MembershipFilters = {
  locations: Array<{ id: number; name: string }>;
  membership_types: Array<{ id: number; name: string }>;
};

export type MembershipReportRow = {
  user_id: number | null;
  user_name: string;
  location: string;
  service_name: string;
  service_status: string;
  membership_code: string;
  membership_type: string;
  membership_type_id: number;
  assigned_at: string | null;
};

export type MembershipReportResponse = {
  rows: MembershipReportRow[];
  meta: {
    total: number;
    /** Rows actually returned — may be less than `total` when truncated. */
    returned?: number;
    /** True when the server hit its row cap and clipped the result. */
    truncated?: boolean;
    start_date: string | null;
    end_date: string | null;
    /** Server-side query timing, in milliseconds. */
    elapsed_ms?: number;
  };
};

export type MembershipReportRequest = {
  /** Centre IDs — empty/undefined falls back to ACL centres on the server. */
  location_id?: number[];
  /** Pass `'no_membership'` to filter rows for users without any membership. */
  membership_type_id?: number | string | null;
  /** Y-m-d - Y-m-d range; matches the legacy server format. */
  date_range?: string;
};

export async function fetchMembershipFilters(signal?: AbortSignal): Promise<MembershipFilters> {
  return api.get<MembershipFilters>('/api/reports/memberships/filters', { signal });
}

export async function fetchMembershipReport(
  payload: MembershipReportRequest,
  signal?: AbortSignal,
): Promise<MembershipReportResponse> {
  const body: Record<string, unknown> = {};
  if (payload.location_id && payload.location_id.length > 0) body.location_id = payload.location_id;
  if (payload.membership_type_id !== undefined && payload.membership_type_id !== null && payload.membership_type_id !== '') {
    body.membership_type_id = String(payload.membership_type_id);
  }
  if (payload.date_range) body.date_range = payload.date_range;
  return api.post<MembershipReportResponse>('/api/reports/memberships', body, { signal });
}

export function buildDateRange(from: string, to: string): string {
  return `${from} - ${to}`;
}

export function buildMembershipExportUrl(
  payload: MembershipReportRequest & { format: 'pdf' | 'excel' },
): string {
  const sp = new URLSearchParams();
  sp.set('format', payload.format);
  if (payload.location_id && payload.location_id.length > 0) {
    for (const id of payload.location_id) sp.append('location_id[]', String(id));
  }
  if (
    payload.membership_type_id !== undefined &&
    payload.membership_type_id !== null &&
    payload.membership_type_id !== ''
  ) {
    sp.set('membership_type_id', String(payload.membership_type_id));
  }
  if (payload.date_range) sp.set('date_range', payload.date_range);
  return `/api/reports/memberships/export?${sp.toString()}`;
}
