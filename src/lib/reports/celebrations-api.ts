import { api, downloadBlob } from '../api';

/**
 * HR Celebrations report client. Wraps:
 *   GET /api/hr/reports/celebrations
 *   GET /api/hr/reports/celebrations/birthdays/export
 *   GET /api/hr/reports/celebrations/anniversaries/export
 *
 * The single fetch returns both the employee cards and pre-aggregated
 * calendar/event data so the page renders in one round trip.
 */

export type CelebrationsTab = 'birthdays' | 'anniversaries';
export type ExportScope = 'month' | 'all';

export type CelebrationEmployee = {
  id: number;
  name: string;
  department: string | null;
  designation: string | null;
  /** ISO Y-m-d — the original DOB or hire date (year is the original year). */
  event_date: string;
  /** Day-of-month, 1..31. */
  day: number;
  /** Three-letter month label, e.g. "Apr". */
  month_short: string;
  /** Years since the original event. For anniversaries: 0 means hired this year. */
  magnitude: number;
  /** Localised label like "Turning 36" or "5 years"; null when not applicable. */
  magnitude_label: string | null;
  is_event_today: boolean;
  is_event_past: boolean;
  /** Signed days away — negative for past events. */
  days_away: number;
};

export type CelebrationDayEvent = {
  id: number;
  name: string;
  sub: string;
};

export type CelebrationCalendar = {
  days_in_month: number;
  /** Number of empty cells before day 1 to align with a Sunday-start grid. */
  leading_blanks: number;
  /** Day-of-month for "today" if it falls in this calendar month, else null. */
  today: number | null;
};

export type CelebrationsResponse = {
  tab: CelebrationsTab;
  month: number;
  year: number;
  department_id: number | null;
  employees: CelebrationEmployee[];
  events_by_day: Record<string, CelebrationDayEvent[]>;
  calendar: CelebrationCalendar;
  departments: Array<{ id: number; name: string }>;
  months: Array<{ value: number; label: string }>;
};

export type CelebrationsParams = {
  tab?: CelebrationsTab;
  month?: number;
  department_id?: number | null;
};

export async function fetchCelebrations(
  params: CelebrationsParams,
  signal?: AbortSignal,
): Promise<CelebrationsResponse> {
  const sp = new URLSearchParams();
  if (params.tab) sp.set('tab', params.tab);
  if (params.month) sp.set('month', String(params.month));
  if (params.department_id) sp.set('department_id', String(params.department_id));
  const qs = sp.toString();
  const url = qs ? `/api/hr/reports/celebrations?${qs}` : '/api/hr/reports/celebrations';
  return api.get<CelebrationsResponse>(url, { signal });
}

export function downloadCelebrationsExport(
  tab: CelebrationsTab,
  scope: ExportScope,
  month: number,
  departmentId: number | null,
): Promise<void> {
  const sp = new URLSearchParams();
  sp.set('scope', scope);
  if (scope === 'month') sp.set('month', String(month));
  if (departmentId) sp.set('department_id', String(departmentId));
  const path =
    tab === 'anniversaries'
      ? `/api/hr/reports/celebrations/anniversaries/export?${sp.toString()}`
      : `/api/hr/reports/celebrations/birthdays/export?${sp.toString()}`;
  return downloadBlob('GET', path);
}
