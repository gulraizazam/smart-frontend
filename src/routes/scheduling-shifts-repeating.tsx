import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router';
import {
  CalendarClock,
  ChevronLeft,
  ChevronsUpDown,
  Clock,
  Copy,
  Loader2,
  MapPin,
  Plus,
  Repeat,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import { usePermissions } from '@/lib/permissions';
import {
  useResourcesForLocation,
  useStoreRepeatingShifts,
  type RepeatingShiftsBody,
  type ScheduleResource,
} from '@/lib/schedule-api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select } from '@/components/ui/select';
import {
  TIME_OPTIONS_24H,
  findShiftOverlapError,
  minutesToHours,
  to12h,
  totalMinutes,
} from '@/components/scheduling-shifts/time-options';

/**
 * Repeating Shifts editor — port of `/admin/resourcerotas/repeating-shifts`.
 *
 * Operators land here from the schedule grid's "Set repeating shifts" link.
 * They pick a weekly pattern (every 1/2/3/4 weeks), per-day shift rows, and
 * a date range. Backend (`storeRepeatingShifts`) expands the pattern into
 * individual `resource_has_rota_days` rows in one shot, deleting any
 * existing rows in the same range that aren't pinned by appointments.
 */

type DayKey =
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday'
  | 'sunday';

const DAYS: Array<{ key: DayKey; label: string }> = [
  { key: 'monday', label: 'Monday' },
  { key: 'tuesday', label: 'Tuesday' },
  { key: 'wednesday', label: 'Wednesday' },
  { key: 'thursday', label: 'Thursday' },
  { key: 'friday', label: 'Friday' },
  { key: 'saturday', label: 'Saturday' },
  { key: 'sunday', label: 'Sunday' },
];

interface Shift { start_time: string; end_time: string }
interface DayState {
  enabled: boolean;
  shifts: Shift[];
}

const DEFAULT_DAY: DayState = {
  enabled: true,
  shifts: [{ start_time: '10:00', end_time: '19:00' }],
};

function buildDefaults(): Record<DayKey, DayState> {
  return {
    monday:    { ...DEFAULT_DAY, shifts: [{ ...DEFAULT_DAY.shifts[0] }] },
    tuesday:   { ...DEFAULT_DAY, shifts: [{ ...DEFAULT_DAY.shifts[0] }] },
    wednesday: { ...DEFAULT_DAY, shifts: [{ ...DEFAULT_DAY.shifts[0] }] },
    thursday:  { ...DEFAULT_DAY, shifts: [{ ...DEFAULT_DAY.shifts[0] }] },
    friday:    { ...DEFAULT_DAY, shifts: [{ ...DEFAULT_DAY.shifts[0] }] },
    saturday:  { enabled: false, shifts: [{ start_time: '10:00', end_time: '19:00' }] },
    sunday:    { enabled: false, shifts: [{ start_time: '10:00', end_time: '19:00' }] },
  };
}

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  const yy = dt.getFullYear();
  const mm = (dt.getMonth() + 1).toString().padStart(2, '0');
  const dd = dt.getDate().toString().padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function todayISO(): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return `${d.getFullYear()}-${(d.getMonth() + 1).toString().padStart(2, '0')}-${d.getDate().toString().padStart(2, '0')}`;
}

export default function SchedulingShiftsRepeatingPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { has } = usePermissions();
  const canManage = has('scheduling_shifts.list.view');
  const canCreate = has('scheduling_shifts.create');

  const resourceId = Number(params.get('resource_id') ?? 0);
  const resourceName = params.get('resource_name') ?? '';
  const locationId = Number(params.get('location_id') ?? 0);
  const locationName = params.get('location_name') ?? '';
  const seedDate = params.get('date') ?? todayISO();

  const [scheduleType, setScheduleType] =
    useState<RepeatingShiftsBody['schedule_type']>('every_week');
  const [startDate, setStartDate] = useState(seedDate);
  const [endDate, setEndDate] = useState(addDays(seedDate, 30));
  const [days, setDays] = useState<Record<DayKey, DayState>>(buildDefaults);
  const [additionalIds, setAdditionalIds] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);

  const mut = useStoreRepeatingShifts();

  // Other doctors at the same location, used to populate the "also apply
  // to" multiselect. Filter out the primary doctor — copying the schedule
  // back to themselves is a no-op and would be confusing in the UI.
  const resourcesQuery = useResourcesForLocation({
    locationId,
    resourceTypeId: 2,
  });
  const otherDoctors = useMemo<ScheduleResource[]>(() => {
    const list = resourcesQuery.data?.resources ?? [];
    return list.filter((r) => r.id !== resourceId);
  }, [resourcesQuery.data, resourceId]);

  // Reflect the URL change → reset the form (e.g. operator opens repeating
  // for a different doctor without unmounting the page).
  useEffect(() => {
    setStartDate(seedDate);
    setEndDate(addDays(seedDate, 30));
    setDays(buildDefaults());
    setAdditionalIds([]);
    setError(null);
  }, [seedDate, resourceId]);

  const totalWeekly = useMemo(() => {
    let sum = 0;
    for (const day of DAYS) {
      const state = days[day.key];
      if (!state.enabled) continue;
      sum += totalMinutes(state.shifts);
    }
    return sum;
  }, [days]);

  if (!canManage) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Repeating Shifts</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to manage schedules.
          </p>
        </Card>
      </div>
    );
  }

  if (!resourceId || !locationId) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Repeating Shifts</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            Open this page from the Schedule grid's "Set repeating shifts" action so the resource and location are set.
          </p>
          <div className="mt-4">
            <Link to="/scheduling-shifts" className="inline-flex items-center gap-1 text-[13px] text-accent-cyan-hover hover:text-accent-cyan">
              <ChevronLeft className="size-3.5" /> Back to schedule
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  const updateDay = (key: DayKey, patch: Partial<DayState>) => {
    setDays((cur) => ({ ...cur, [key]: { ...cur[key], ...patch } }));
  };

  const updateShift = (key: DayKey, idx: number, patch: Partial<Shift>) => {
    setDays((cur) => {
      const state = cur[key];
      const next = state.shifts.map((s, i) => (i === idx ? { ...s, ...patch } : s));
      return { ...cur, [key]: { ...state, shifts: next } };
    });
  };

  const addShift = (key: DayKey) => {
    setDays((cur) => ({
      ...cur,
      [key]: {
        ...cur[key],
        shifts: [...cur[key].shifts, { start_time: '10:00', end_time: '19:00' }],
      },
    }));
  };

  const removeShift = (key: DayKey, idx: number) => {
    setDays((cur) => {
      const state = cur[key];
      if (state.shifts.length === 1) return cur;
      return {
        ...cur,
        [key]: { ...state, shifts: state.shifts.filter((_, i) => i !== idx) },
      };
    });
  };

  const copyToAllDays = (sourceKey: DayKey) => {
    setDays((cur) => {
      const source = cur[sourceKey];
      if (!source.enabled) return cur;
      const cloneShifts = () => source.shifts.map((s) => ({ ...s }));
      const next = { ...cur };
      for (const day of DAYS) {
        if (day.key === sourceKey) continue;
        if (!next[day.key].enabled) continue;
        next[day.key] = { ...next[day.key], shifts: cloneShifts() };
      }
      return next;
    });
    toast.success('Copied to all enabled days.');
  };

  const onSave = async () => {
    setError(null);
    if (!startDate || !endDate) return setError('Pick a start and end date.');
    if (endDate < startDate) return setError('End date must be on or after the start date.');

    // Per-day overlap check matches the server's validateShiftOverlaps.
    for (const day of DAYS) {
      const state = days[day.key];
      if (!state.enabled) continue;
      const overlap = findShiftOverlapError(state.shifts);
      if (overlap) {
        setError(`${day.label}: ${overlap}`);
        return;
      }
    }

    const enabledDays = DAYS.filter((d) => days[d.key].enabled && days[d.key].shifts.length > 0);
    if (enabledDays.length === 0) {
      setError('Enable at least one day with shifts.');
      return;
    }

    const body: RepeatingShiftsBody = {
      resource_id: resourceId,
      location_id: locationId,
      schedule_type: scheduleType,
      start_date: startDate,
      end_date: endDate,
      days: DAYS.map((d) => ({
        day: d.key,
        enabled: days[d.key].enabled,
        shifts: days[d.key].enabled ? days[d.key].shifts : [],
      })),
      ...(additionalIds.length > 0 ? { additional_resource_ids: additionalIds } : {}),
    };

    try {
      const res = await mut.mutateAsync(body);
      const doctorCount = res.resources_processed ?? 1;
      const doctorPart =
        doctorCount > 1 ? ` across ${doctorCount} doctors` : '';
      toast.success(
        `Saved ${res.shifts_created} shift${res.shifts_created === 1 ? '' : 's'}${doctorPart}.`,
      );
      navigate(`/scheduling-shifts?date=${res.start_date}&location_id=${locationId}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-4 sm:px-6 lg:px-8">
      <div className="mb-3 flex items-center gap-2">
        <Link to="/scheduling-shifts" className="inline-flex items-center gap-1 text-[12.5px] text-fg-subtle hover:text-fg">
          <ChevronLeft className="size-3.5" /> Back to schedule
        </Link>
        <span className="text-fg-subtle">/</span>
        <h1 className="text-2xl font-semibold tracking-tight">
          Set <span className="text-accent-cyan-hover">{resourceName}</span>'s repeating shifts
        </h1>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-4">
        <div className="space-y-3">
          <Card className="p-4">
            <div className="flex items-center gap-2 text-[12.5px] font-medium text-fg-muted">
              <MapPin className="size-3.5 text-fg-subtle" /> Location
            </div>
            <div className="mt-1.5 flex items-center gap-2 text-[14px] font-medium text-fg">
              {locationName || `#${locationId}`}
            </div>
          </Card>

          <Card className="p-4 space-y-3">
            <div className="flex items-center gap-2 text-[12.5px] font-medium text-fg-muted">
              <Repeat className="size-3.5 text-fg-subtle" /> Schedule
            </div>

            <div>
              <Label htmlFor="rep-type">Repeat</Label>
              <Select
                id="rep-type"
                value={scheduleType}
                onChange={(e) => setScheduleType(e.target.value as RepeatingShiftsBody['schedule_type'])}
                className="h-9"
                searchable={false}
              >
                <option value="every_week">Every week</option>
                <option value="every_2_weeks">Every 2 weeks</option>
                <option value="every_3_weeks">Every 3 weeks</option>
                <option value="every_4_weeks">Every 4 weeks</option>
              </Select>
            </div>

            <div>
              <Label htmlFor="rep-start">Start date</Label>
              <Input id="rep-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>

            <div>
              <Label htmlFor="rep-end">End date</Label>
              <Input id="rep-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </div>
          </Card>

          <Card className="p-4 space-y-2">
            <div className="flex items-center gap-2 text-[12.5px] font-medium text-fg-muted">
              <Users className="size-3.5 text-fg-subtle" /> Also apply to
            </div>
            <DoctorsMultiSelect
              options={otherDoctors}
              value={additionalIds}
              onChange={setAdditionalIds}
              loading={resourcesQuery.isLoading}
              disabled={mut.isPending}
            />
            <p className="text-[11.5px] text-fg-subtle">
              Optional. The same weekly pattern will be saved for every selected doctor at this location.
            </p>
          </Card>

          <Card className="p-4 bg-accent-cyan/5 ring-accent-cyan/20">
            <p className="text-[12px] text-fg-muted">
              Team members will not be scheduled on business closed periods. Existing shifts inside the date range that have linked appointments are kept.
            </p>
          </Card>
        </div>

        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-hairline bg-surface/30 px-4 py-2.5">
            <div className="flex items-center gap-2 text-[13px] font-medium text-fg">
              <CalendarClock className="size-3.5 text-fg-subtle" /> Weekly pattern
            </div>
            <div className="text-[12px] text-fg-muted nums-tabular">
              Total: <span className="font-medium text-fg">{minutesToHours(totalWeekly)}</span>
            </div>
          </div>

          <div className="divide-y divide-hairline">
            {DAYS.map((d) => {
              const state = days[d.key];
              const dayMinutes = state.enabled ? totalMinutes(state.shifts) : 0;
              return (
                <div key={d.key} className={cn('px-4 py-3', !state.enabled && 'bg-surface/30')}>
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-2 min-w-[140px]">
                      <input
                        type="checkbox"
                        checked={state.enabled}
                        onChange={(e) => updateDay(d.key, { enabled: e.target.checked })}
                        className="size-3.5 rounded border-hairline"
                      />
                      <span className={cn('text-[13px] font-medium', state.enabled ? 'text-fg' : 'text-fg-subtle')}>
                        {d.label}
                      </span>
                    </label>
                    {state.enabled && (
                      <span className="text-[11.5px] text-fg-subtle nums-tabular">{minutesToHours(dayMinutes)}</span>
                    )}
                    {state.enabled && (
                      <button
                        type="button"
                        onClick={() => copyToAllDays(d.key)}
                        className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] text-fg-subtle hover:bg-surface hover:text-fg"
                      >
                        <Copy className="size-3" /> Copy to all days
                      </button>
                    )}
                  </div>

                  {state.enabled && (
                    <div className="mt-2 space-y-2 pl-[148px]">
                      {state.shifts.map((s, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <Clock className="size-3.5 text-fg-subtle" />
                          <Select
                            value={s.start_time}
                            onChange={(e) => updateShift(d.key, i, { start_time: e.target.value })}
                            className="h-9 w-[120px]"
                            searchable={false}
                          >
                            {TIME_OPTIONS_24H.map((t) => (
                              <option key={`s-${d.key}-${i}-${t}`} value={t}>
                                {to12h(t)}
                              </option>
                            ))}
                          </Select>
                          <span className="text-[11.5px] text-fg-subtle">to</span>
                          <Select
                            value={s.end_time}
                            onChange={(e) => updateShift(d.key, i, { end_time: e.target.value })}
                            className="h-9 w-[120px]"
                            searchable={false}
                          >
                            {TIME_OPTIONS_24H.map((t) => (
                              <option key={`e-${d.key}-${i}-${t}`} value={t}>
                                {to12h(t)}
                              </option>
                            ))}
                            <option value="00:00">12:00am (midnight)</option>
                          </Select>
                          {i === state.shifts.length - 1 && (
                            <button
                              type="button"
                              onClick={() => addShift(d.key)}
                              aria-label="Add another shift"
                              title="Add another shift"
                              className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle hover:bg-surface hover:text-fg"
                            >
                              <Plus className="size-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => removeShift(d.key, i)}
                            disabled={state.shifts.length === 1}
                            aria-label="Remove shift"
                            title="Remove"
                            className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle hover:bg-surface hover:text-danger disabled:opacity-40 disabled:hover:text-fg-subtle"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      {error && (
        <div role="alert" className="mt-4 rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
          {error}
        </div>
      )}

      <div className="mt-4 flex items-center justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={() => navigate(-1)} disabled={mut.isPending}>
          Cancel
        </Button>
        <Button size="sm" onClick={onSave} disabled={mut.isPending || !canCreate} title={!canCreate ? 'You don\'t have permission to create shifts.' : undefined}>
          {mut.isPending && <Loader2 className="size-3.5 animate-spin" />}
          Save
        </Button>
      </div>
    </div>
  );
}

/**
 * Compact multi-select for picking other doctors at the same location.
 * Trigger shows up to 3 selected names as chips with a "+N more" overflow
 * badge. Popover has a search filter, scrollable list, and Select-all /
 * Clear-all helpers — same shape as the discounts page's roles picker.
 */
function DoctorsMultiSelect({
  options,
  value,
  onChange,
  loading,
  disabled,
}: {
  options: ScheduleResource[];
  value: number[];
  onChange: (next: number[]) => void;
  loading?: boolean;
  disabled?: boolean;
}) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const filtered = q
    ? options.filter((o) => o.name.toLowerCase().includes(q))
    : options;

  const selectedSet = new Set(value);
  const selectedEntries = options.filter((o) => selectedSet.has(o.id));
  const visibleChips = selectedEntries.slice(0, 3);
  const overflow = selectedEntries.length - visibleChips.length;

  const toggle = (id: number) => {
    const next = new Set(value);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(Array.from(next));
  };

  const allChecked = options.length > 0 && selectedSet.size === options.length;
  const selectAll = () => onChange(options.map((o) => o.id));
  const clearAll = () => onChange([]);

  const triggerDisabled = disabled || loading || options.length === 0;
  const placeholder = loading
    ? 'Loading doctors…'
    : options.length === 0
      ? 'No other doctors at this location'
      : 'Select doctors…';

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={triggerDisabled}
          aria-label="Select additional doctors"
          className={
            'flex min-h-9 w-full items-center gap-2 rounded-lg bg-elevated px-3 py-1 text-left text-[13px] ring-1 ring-inset ring-hairline ' +
            'hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50 ' +
            'disabled:cursor-not-allowed disabled:opacity-60'
          }
        >
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
            {selectedEntries.length === 0 ? (
              <span className="text-fg-subtle">{placeholder}</span>
            ) : (
              <>
                {visibleChips.map((o) => (
                  <span
                    key={o.id}
                    className="inline-flex items-center gap-1 rounded-md bg-brand-blue-soft px-1.5 py-0.5 text-[11.5px] text-brand-blue"
                  >
                    <span className="truncate max-w-[140px]">{o.name}</span>
                  </span>
                ))}
                {overflow > 0 && (
                  <span className="inline-flex items-center rounded-md bg-surface px-1.5 py-0.5 text-[11.5px] text-fg-muted ring-1 ring-inset ring-hairline">
                    +{overflow} more
                  </span>
                )}
              </>
            )}
          </div>
          <ChevronsUpDown className="size-3.5 shrink-0 text-fg-subtle" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[300px] p-0" align="start">
        <div className="border-b border-hairline p-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter doctors…"
              aria-label="Filter doctors"
              autoFocus
              className="h-8 w-full rounded-md bg-elevated pl-7 pr-2 text-[12.5px] ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            />
          </div>
        </div>
        <ul className="max-h-60 overflow-y-auto p-1">
          {filtered.length === 0 ? (
            <li className="px-2 py-1.5 text-[12.5px] text-fg-muted">No matches.</li>
          ) : (
            filtered.map((o) => {
              const checked = selectedSet.has(o.id);
              return (
                <li key={o.id}>
                  <button
                    type="button"
                    onClick={() => toggle(o.id)}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] transition-colors hover:bg-surface"
                  >
                    <input
                      type="checkbox"
                      tabIndex={-1}
                      readOnly
                      checked={checked}
                      className="size-3.5 rounded border-hairline text-brand-blue pointer-events-none"
                    />
                    <span className="truncate">{o.name}</span>
                  </button>
                </li>
              );
            })
          )}
        </ul>
        <div className="flex items-center justify-between border-t border-hairline p-2 text-[11.5px]">
          <button
            type="button"
            onClick={allChecked ? clearAll : selectAll}
            className="font-medium text-fg-subtle hover:text-fg"
            disabled={options.length === 0}
          >
            {allChecked ? 'Clear all' : 'Select all'}
          </button>
          {selectedEntries.length > 0 && !allChecked && (
            <button
              type="button"
              onClick={clearAll}
              className="inline-flex items-center gap-1 font-medium text-fg-subtle hover:text-fg"
            >
              <X className="size-3" /> Clear ({selectedEntries.length})
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
