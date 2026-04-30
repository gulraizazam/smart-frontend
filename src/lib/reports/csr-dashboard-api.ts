import { api } from '../api';

/**
 * CSR Dashboard report client. Wraps:
 *   GET /api/reports/csr-dashboard → server-side aggregated snapshot
 *
 * The backend cache TTL is 5 minutes; payload covers today + next 4 days
 * of consultation appointments, broken down by branch and CSR.
 */

export type CsrDateInfo = {
  date: string;
  display: string;
  is_today: boolean;
};

export type CsrDateRange = Record<string, CsrDateInfo>;

export type CsrLocationStat = {
  name: string;
  total: number;
  /** Per-date counts keyed by `Y-m-d`. */
  dates: Record<string, number>;
};

export type CsrUserStat = {
  name: string;
  /** Per-date counts keyed by `Y-m-d`. */
  new_created: Record<string, number>;
  rescheduled: Record<string, number>;
  total_new: number;
  total_rescheduled: number;
};

export type CsrDashboardResponse = {
  location_stats: Record<string, CsrLocationStat>;
  date_range: CsrDateRange;
  total_appointments: number;
  total_by_date: Record<string, number>;
  csr_stats: Record<string, CsrUserStat>;
  today: string;
  csr_target: number;
};

export async function fetchCsrDashboard(signal?: AbortSignal): Promise<CsrDashboardResponse> {
  return api.get<CsrDashboardResponse>('/api/reports/csr-dashboard', { signal });
}
