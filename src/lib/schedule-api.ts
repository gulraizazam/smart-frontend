/**
 * Scheduling Shifts API client.
 *
 * Wraps `/api/schedule/*` (Api\ScheduleController) — the per-resource weekly
 * rota surface used by the legacy `/admin/resourcerotas/schedule` and
 * `/admin/resourcerotas/repeating-shifts` pages. Backend keeps shifts as
 * per-day `resource_has_rota_days` rows; "repeating" patterns are expanded
 * server-side into the same row shape, so the frontend deals with one shape
 * for both flows.
 *
 * Time conventions on the wire:
 *  - All endpoints accept either 24h `HH:mm[:ss]` or 12h `h:mma`. Backend
 *    runs every value through Carbon::parse before storing. We always send
 *    24h `HH:mm` because the SPA's UI is uniformly 24h.
 *  - Dates are `YYYY-MM-DD`; backend re-parses for tolerance, but staying
 *    canonical avoids surprises.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

/* ───────── Types ───────── */

export type ResourceTypeId = 1 | 2; // 1 = machine, 2 = doctor

export type TimeOffType =
  | 'time_off'
  | 'annual_leave'
  | 'sick_leave'
  | 'personal_leave'
  | 'unpaid_leave'
  | 'other';

export const TIME_OFF_TYPE_OPTIONS: Array<{ value: TimeOffType; label: string }> = [
  { value: 'time_off', label: 'Time Off' },
  { value: 'annual_leave', label: 'Annual Leave' },
  { value: 'sick_leave', label: 'Sick Leave' },
  { value: 'personal_leave', label: 'Personal Leave' },
  { value: 'unpaid_leave', label: 'Unpaid Leave' },
  { value: 'other', label: 'Other' },
];

export interface ScheduleResource {
  id: number;
  name: string;
  external_id?: number | null;
}

export interface ScheduleShift {
  id: number;
  resource_id: number;
  date: string;        // YYYY-MM-DD
  start_time: string;  // HH:mm or HH:mm:ss
  end_time: string;
  start_off?: string | null;
  end_off?: string | null;
}

export interface ScheduleClosure {
  id: number;
  title: string;
  date: string;        // backend expands the closure into one row per day
}

export interface ScheduleTimeOff {
  id: number;
  resource_id: number;
  location_id?: number | null;
  type: TimeOffType | string;
  type_label: string;
  start_date: string;
  start_time: string | null;
  end_time: string | null;
  is_full_day: boolean;
  is_repeat: boolean;
  repeat_until: string | null;
  description: string | null;
}

export interface GetShiftsResponse {
  resources: ScheduleResource[];
  shifts: ScheduleShift[];
  closures: ScheduleClosure[];
  time_offs: ScheduleTimeOff[];
}

export interface BusinessWorkingDays {
  working_days: Record<string, boolean>; // monday..sunday → true/false
  exceptions: Array<{
    id: number;
    exception_date: string;
    is_working: boolean;
  }>;
}

/* ───────── Query keys ───────── */

export const scheduleKeys = {
  shifts: (p: { locationId: number; resourceTypeId: ResourceTypeId; startDate: string; endDate: string }) =>
    ['schedule', 'shifts', p] as const,
  timeOffs: (p: { locationId: number; startDate: string; endDate: string }) =>
    ['schedule', 'time-offs', p] as const,
  timeOff: (id: number | undefined) => ['schedule', 'time-off', id ?? null] as const,
  workingDays: () => ['schedule', 'working-days'] as const,
};

/* ───────── Hooks ───────── */

export function useScheduleShifts(params: {
  locationId: number | undefined;
  resourceTypeId: ResourceTypeId;
  startDate: string;
  endDate: string;
  enabled?: boolean;
}) {
  const { locationId, resourceTypeId, startDate, endDate, enabled = true } = params;
  return useQuery({
    queryKey: locationId
      ? scheduleKeys.shifts({ locationId, resourceTypeId, startDate, endDate })
      : ['schedule', 'shifts', 'noop'],
    queryFn: () =>
      api.post<GetShiftsResponse>('/api/schedule/get-shifts', {
        location_id: locationId,
        resource_type_id: resourceTypeId,
        start_date: startDate,
        end_date: endDate,
      }),
    enabled: enabled && !!locationId && !!startDate && !!endDate,
    staleTime: 30_000,
  });
}

export function useStoreShifts() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      resource_id: number;
      location_id: number;
      date: string;
      shifts: Array<{ start_time: string; end_time: string }>;
    }) => api.post<{ shifts: ScheduleShift[] }>('/api/schedule/store-shifts', body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['schedule', 'shifts'] });
    },
  });
}

export function useDeleteShiftsForDate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { resource_id: number; location_id: number; date: string }) =>
      api.post<{ deleted_count: number }>('/api/schedule/delete-shifts', body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['schedule', 'shifts'] });
    },
  });
}

export function useDeleteSingleShift() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (shiftId: number) =>
      api.post<{ message?: string }>('/api/schedule/delete-single-shift', { shift_id: shiftId }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['schedule', 'shifts'] });
    },
  });
}

export function useBulkDeleteShifts() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      resource_id: number;
      location_id: number;
      start_date: string;
      end_date: string;
    }) =>
      api.post<{ deleted_count: number; unlinked_appointments: number }>(
        '/api/schedule/bulk-delete-shifts',
        body,
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['schedule', 'shifts'] });
    },
  });
}

export interface RepeatingShiftsBody {
  resource_id: number;
  location_id: number;
  schedule_type: 'every_week' | 'every_2_weeks' | 'every_3_weeks' | 'every_4_weeks';
  start_date: string;
  end_date: string;
  days: Array<{
    day: 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday';
    enabled: boolean;
    shifts: Array<{ start_time: string; end_time: string }>;
  }>;
  // Other doctors at the same location to copy the same pattern to.
  // Backend filters this list to active doctors actually allocated to the
  // location, so unauthorized ids are silently dropped.
  additional_resource_ids?: number[];
}

export interface StoreRepeatingShiftsResponse {
  shifts_created: number;
  resources_processed?: number;
  start_date: string;
  end_date: string;
}

export function useStoreRepeatingShifts() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RepeatingShiftsBody) =>
      api.post<StoreRepeatingShiftsResponse>(
        '/api/schedule/store-repeating-shifts',
        body,
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['schedule', 'shifts'] });
    },
  });
}

/**
 * Lightweight resources-by-location lookup. Used to populate the
 * "also apply to" multiselect on the repeating-shifts page without paying
 * the cost of `useScheduleShifts` (which also returns shifts/closures/time
 * offs for a date range).
 */
export function useResourcesForLocation(params: {
  locationId: number | undefined;
  resourceTypeId?: ResourceTypeId;
  enabled?: boolean;
}) {
  const { locationId, resourceTypeId = 2, enabled = true } = params;
  return useQuery({
    queryKey: ['schedule', 'resources', { locationId, resourceTypeId }],
    queryFn: () =>
      api.post<{ resources: ScheduleResource[] }>('/api/schedule/get-resources', {
        location_id: locationId,
        resource_type_id: resourceTypeId,
      }),
    enabled: enabled && !!locationId,
    staleTime: 60_000,
  });
}

/* ───────── Time-off ───────── */

export interface TimeOffBody {
  resource_id: number;
  location_id?: number | null;
  type: TimeOffType;
  start_date: string;
  start_time?: string | null;
  end_time?: string | null;
  is_repeat: boolean;
  repeat_until?: string | null;
  description?: string | null;
}

export function useTimeOffs(params: {
  locationId: number | undefined;
  startDate: string;
  endDate: string;
  enabled?: boolean;
}) {
  const { locationId, startDate, endDate, enabled = true } = params;
  return useQuery({
    queryKey: locationId
      ? scheduleKeys.timeOffs({ locationId, startDate, endDate })
      : ['schedule', 'time-offs', 'noop'],
    queryFn: () =>
      api.post<{ time_offs: ScheduleTimeOff[] }>('/api/schedule/get-time-offs', {
        location_id: locationId,
        start_date: startDate,
        end_date: endDate,
      }),
    enabled: enabled && !!locationId,
    staleTime: 30_000,
  });
}

export function useTimeOff(timeOffId: number | undefined) {
  return useQuery({
    queryKey: scheduleKeys.timeOff(timeOffId),
    queryFn: () =>
      api.post<{ time_off: ScheduleTimeOff }>('/api/schedule/get-time-off', {
        time_off_id: timeOffId,
      }),
    enabled: !!timeOffId,
    staleTime: 10_000,
  });
}

export function useStoreTimeOff() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: TimeOffBody) =>
      api.post<{ time_off: ScheduleTimeOff }>('/api/schedule/store-time-off', body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['schedule', 'time-offs'] });
      qc.invalidateQueries({ queryKey: ['schedule', 'shifts'] });
    },
  });
}

export function useUpdateTimeOff() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: TimeOffBody & { time_off_id: number }) =>
      api.post<{ time_off: ScheduleTimeOff }>('/api/schedule/update-time-off', body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['schedule', 'time-offs'] });
      qc.invalidateQueries({ queryKey: ['schedule', 'shifts'] });
      qc.invalidateQueries({ queryKey: ['schedule', 'time-off'] });
    },
  });
}

export function useDeleteTimeOff() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (timeOffId: number) =>
      api.post<{ message?: string }>('/api/schedule/delete-time-off', { time_off_id: timeOffId }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['schedule', 'time-offs'] });
      qc.invalidateQueries({ queryKey: ['schedule', 'shifts'] });
    },
  });
}

/* ───────── Business working days (read-only consumer) ───────── */

export function useBusinessWorkingDays(opts: { enabled?: boolean } = {}) {
  const { enabled = true } = opts;
  return useQuery({
    queryKey: scheduleKeys.workingDays(),
    queryFn: () => api.get<BusinessWorkingDays>('/api/schedule/get-business-working-days'),
    enabled,
    staleTime: 5 * 60_000,
  });
}
