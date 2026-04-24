/**
 * Business Working Days wire format.
 *
 *   GET    /api/business-working-days                                  → { working_days, exceptions }
 *   PUT    /api/business-working-days                                  → { working_days }
 *   GET    /api/business-working-days/exceptions                       → WorkingDayException[]
 *   POST   /api/business-working-days/exceptions                       → WorkingDayException (upsert)
 *   POST   /api/business-working-days/exceptions/bulk                  → { replaced_count }
 *   GET    /api/business-working-days/exceptions/{id}                  → WorkingDayException
 *   PATCH  /api/business-working-days/exceptions/{id}                  → WorkingDayException
 *   DELETE /api/business-working-days/exceptions/{id}                  → {}
 */

export type WeekdayKey =
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday'
  | 'sunday';

export const WEEKDAYS: Array<{ key: WeekdayKey; label: string; short: string }> = [
  { key: 'monday', label: 'Monday', short: 'Mon' },
  { key: 'tuesday', label: 'Tuesday', short: 'Tue' },
  { key: 'wednesday', label: 'Wednesday', short: 'Wed' },
  { key: 'thursday', label: 'Thursday', short: 'Thu' },
  { key: 'friday', label: 'Friday', short: 'Fri' },
  { key: 'saturday', label: 'Saturday', short: 'Sat' },
  { key: 'sunday', label: 'Sunday', short: 'Sun' },
];

export type WorkingDaysMap = Record<WeekdayKey, boolean>;

export type WorkingDayException = {
  id: number;
  exception_date: string; // YYYY-MM-DD
  exception_date_formatted: string; // e.g. "Monday, 22 Apr 2026"
  is_working: boolean;
  title: string | null;
  created_by?: { id: number; name: string } | null;
  created_at?: string;
  updated_at?: string;
};

export type BusinessWorkingDaysResponse = {
  working_days: WorkingDaysMap;
  exceptions: WorkingDayException[];
};

export type ExceptionStorePayload = {
  exception_date: string;
  is_working: boolean;
  title?: string;
};
