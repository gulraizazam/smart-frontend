import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  CalendarOff,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Plus,
  Repeat,
  ShieldOff,
  Stethoscope,
  Trash2,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { useLocations } from '@/lib/lookups';
import { usePermissions } from '@/lib/permissions';
import {
  useBusinessWorkingDays,
  useScheduleShifts,
  type ScheduleClosure,
  type ScheduleShift,
  type ScheduleTimeOff,
} from '@/lib/schedule-api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { ShiftEditDialog } from '@/components/scheduling-shifts/shift-edit-dialog';
import { TimeOffDialog } from '@/components/scheduling-shifts/time-off-dialog';
import { BulkDeleteShiftsDialog } from '@/components/scheduling-shifts/bulk-delete-shifts-dialog';
import {
  dayKey,
  useScheduleWeek,
} from '@/components/scheduling-shifts/use-schedule-week';
import { timeToMinutes, to12h, trimSeconds } from '@/components/scheduling-shifts/time-options';

/**
 * Scheduling Shifts — port of `/admin/resourcerotas/schedule`.
 *
 * Operators pick a centre + resource type (Doctors / Machines), see the
 * current week as a 7-column grid (Mon–Sun), and manage each cell's shifts
 * inline. Time-offs span across days as a coloured bar; business closures
 * render as read-only badges that link out to the Business Closed Periods
 * surface (so the closure source-of-truth lives in one place).
 *
 * Backend lives at `/api/schedule/*` (`Api\ScheduleController`) — the
 * frontend doesn't expose any new endpoints; everything was already there
 * for the legacy Bootstrap page.
 */

type DialogState =
  | { kind: 'none' }
  | { kind: 'shift'; resourceId: number; resourceName: string; date: string; dayLabel: string; existing: ScheduleShift[] }
  | { kind: 'time-off-create'; resourceId?: number; defaultDate?: string }
  | { kind: 'time-off-edit'; timeOffId: number }
  | { kind: 'bulk-delete' };

const DOW_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * Map a JS `Date` (Sun=0…Sat=6) onto the `working_days` keys the backend
 * uses. The Settings record stores one boolean per weekday name, so this
 * is the bridge between the two indexings.
 */
const DAY_NAME_FROM_JS_DOW: Record<number, string> = {
  0: 'sunday',
  1: 'monday',
  2: 'tuesday',
  3: 'wednesday',
  4: 'thursday',
  5: 'friday',
  6: 'saturday',
};

export default function SchedulingShiftsPage() {
  const navigate = useNavigate();
  const { has } = usePermissions();
  const canManage = has('scheduling_shifts.list.view');
  const canCreate = has('scheduling_shifts.create');
  const canEdit   = has('scheduling_shifts.edit');
  const canDelete = has('scheduling_shifts.delete');

  const { startDate, endDate, days, label, goPrev, goNext, goToday } = useScheduleWeek();

  const [searchParams, setSearchParams] = useSearchParams();
  const urlLocationId = (() => {
    const raw = searchParams.get('location_id');
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) && n > 0 ? n : undefined;
  })();

  const [locationId, setLocationIdState] = useState<number | undefined>(urlLocationId);
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });

  const locationsQ = useLocations();
  const locations = locationsQ.data ?? [];

  // Reflect ?location_id back-navigation (e.g. returning from repeating-shifts).
  useEffect(() => {
    if (urlLocationId && urlLocationId !== locationId) {
      setLocationIdState(urlLocationId);
    }
  }, [urlLocationId]);

  // Auto-pick the first location once the lookup resolves and nothing is set.
  useEffect(() => {
    if (locationId == null && locations.length > 0) {
      setLocationIdState(locations[0].id);
    }
  }, [locations, locationId]);

  const setLocationId = (next: number | undefined) => {
    setLocationIdState(next);
    const sp = new URLSearchParams(searchParams);
    if (next) sp.set('location_id', String(next));
    else sp.delete('location_id');
    setSearchParams(sp, { replace: true });
  };

  const shiftsQ = useScheduleShifts({
    locationId,
    resourceTypeId: 2,
    startDate,
    endDate,
    enabled: canManage,
  });

  // Working-days settings: weekly defaults + per-date exceptions. We need
  // both to gate cell-level Add actions — operators shouldn't be able to
  // book a doctor on a centre's closed weekday, but a 1-day exception
  // (e.g. "open this Sunday for an event") flips that single date back on.
  const workingDaysQ = useBusinessWorkingDays({ enabled: canManage });

  const workingDayMap = useMemo(() => {
    const m = new Map<string, boolean>();
    const wd = workingDaysQ.data?.working_days ?? {};
    const exceptions = workingDaysQ.data?.exceptions ?? [];
    const exceptionByDate = new Map<string, boolean>();
    for (const ex of exceptions) {
      // Normalise to YYYY-MM-DD; some payloads include time.
      const d = String(ex.exception_date).slice(0, 10);
      exceptionByDate.set(d, !!ex.is_working);
    }
    for (const day of days) {
      const k = dayKey(day);
      if (exceptionByDate.has(k)) {
        m.set(k, exceptionByDate.get(k)!);
        continue;
      }
      const dayName = DAY_NAME_FROM_JS_DOW[day.getDay()];
      // Default to working when settings haven't loaded yet, so the page
      // doesn't flash a "closed" state during the first paint.
      m.set(k, workingDaysQ.data ? !!wd[dayName] : true);
    }
    return m;
  }, [days, workingDaysQ.data]);

  const data = shiftsQ.data;

  // Pre-bucket shifts and time-offs by `${resourceId}|${date}` so each cell
  // can look up its content in O(1) without re-scanning the whole array.
  const shiftsByCell = useMemo(() => {
    const m = new Map<string, ScheduleShift[]>();
    for (const s of data?.shifts ?? []) {
      const key = `${s.resource_id}|${s.date}`;
      const list = m.get(key) ?? [];
      list.push(s);
      m.set(key, list);
    }
    return m;
  }, [data?.shifts]);

  const timeOffsByCell = useMemo(() => {
    const m = new Map<string, ScheduleTimeOff[]>();
    const inRange = (date: string, t: ScheduleTimeOff): boolean => {
      if (date === t.start_date) return true;
      if (!t.is_repeat) return false;
      // Repeat-until inclusive; null means open-ended.
      if (t.repeat_until && date > t.repeat_until) return false;
      return date >= t.start_date;
    };
    for (const t of data?.time_offs ?? []) {
      for (const d of days) {
        const k = dayKey(d);
        if (!inRange(k, t)) continue;
        const cellKey = `${t.resource_id}|${k}`;
        const list = m.get(cellKey) ?? [];
        list.push(t);
        m.set(cellKey, list);
      }
    }
    return m;
  }, [data?.time_offs, days]);

  const closuresByDate = useMemo(() => {
    const m = new Map<string, ScheduleClosure[]>();
    for (const c of data?.closures ?? []) {
      const list = m.get(c.date) ?? [];
      list.push(c);
      m.set(c.date, list);
    }
    return m;
  }, [data?.closures]);

  const resources = data?.resources ?? [];

  if (!canManage) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Scheduling Shifts</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to manage schedules.
          </p>
        </Card>
      </div>
    );
  }

  const dayLabelFor = (d: Date) =>
    `${DOW_SHORT[(d.getDay() + 6) % 7]}, ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight">Scheduling Shifts</h1>
          <span className="text-[13px] text-fg-subtle">Plan when each resource is available.</span>
        </div>
        {(canCreate || canDelete) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" className="ml-auto">
                <Plus className="size-3.5" /> Add <ChevronDown className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-[200px]">
              {/* Create items — gated on scheduling_shifts.create. */}
              {canCreate && (
                <>
                  <DropdownMenuItem
                    onSelect={() => setDialog({ kind: 'time-off-create' })}
                  >
                    <CalendarOff className="size-3.5" /> Time off
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => navigate('/business-closures')}>
                    <ShieldOff className="size-3.5" /> Business closed period
                  </DropdownMenuItem>
                </>
              )}
              {/* Bulk-delete is destructive and was previously nested in
                  the canCreate-only dropdown, so view-only + delete roles
                  (and view-only-no-delete FDMs) hit the wrong gate. Gate
                  it on scheduling_shifts.delete independently. */}
              {canCreate && canDelete && <DropdownMenuSeparator />}
              {canDelete && (
                <DropdownMenuItem destructive onSelect={() => setDialog({ kind: 'bulk-delete' })}>
                  <Trash2 className="size-3.5" /> Delete shifts
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <Card className="p-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <MapPin className="size-3.5 text-fg-subtle" />
            <Select
              value={locationId ? String(locationId) : ''}
              onChange={(e) => setLocationId(e.target.value ? Number(e.target.value) : undefined)}
              className="h-9 w-[220px]"
              placeholder="Pick a location…"
            >
              <option value="">Pick a location…</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </div>

          <div className="ml-auto flex items-center gap-1">
            <Button variant="secondary" size="sm" onClick={goPrev} aria-label="Previous week">
              <ChevronLeft className="size-3.5" />
            </Button>
            <div className="px-2 min-w-[200px] text-center text-[13px] font-medium text-fg nums-tabular">
              {label}
            </div>
            <Button variant="secondary" size="sm" onClick={goNext} aria-label="Next week">
              <ChevronRight className="size-3.5" />
            </Button>
            <Button variant="ghost" size="sm" onClick={goToday}>
              Today
            </Button>
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden">
        {!locationId ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <MapPin className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">Pick a location to view the schedule</h3>
            <p className="mt-1 text-[12.5px] text-fg-subtle">
              Each centre keeps its own resource roster and rotas.
            </p>
          </div>
        ) : shiftsQ.isLoading ? (
          <ScheduleGridSkeleton />
        ) : shiftsQ.error ? (
          <div className="border-t border-hairline bg-danger-soft px-4 py-3 text-[12.5px] text-danger">
            Couldn't load schedule: {(shiftsQ.error as Error).message}
          </div>
        ) : resources.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <Stethoscope className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">
              No doctors allocated to this location yet
            </h3>
            <p className="mt-1 text-[12.5px] text-fg-subtle">
              Allocate a doctor to this centre first, then come back to set their schedule.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full table-fixed">
              <colgroup>
                <col style={{ width: 200 }} />
                {days.map((d) => (
                  <col key={dayKey(d)} />
                ))}
              </colgroup>
              <thead>
                <tr className="border-b border-hairline bg-surface/30">
                  <th className="sticky left-0 z-[1] bg-surface/30 px-3 py-2.5 text-start text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                    Team member
                  </th>
                  {days.map((d, i) => {
                    const k = dayKey(d);
                    const today = isToday(d);
                    const closed = closuresByDate.has(k);
                    const nonWorking = workingDayMap.get(k) === false;
                    return (
                      <th
                        key={k}
                        className={cn(
                          'px-2 py-2 text-start text-[11px] font-semibold uppercase tracking-wide text-fg-subtle min-w-[140px]',
                          today && 'bg-accent-cyan/5 text-accent-cyan-hover',
                          closed && 'bg-warning-soft/40',
                          nonWorking && !closed && 'bg-surface/60',
                        )}
                      >
                        <div className="flex items-baseline gap-1.5">
                          <span>{DOW_SHORT[i]}</span>
                          <span className="text-fg nums-tabular">{d.getDate()}</span>
                          <span className="text-fg-subtle">
                            {d.toLocaleDateString(undefined, { month: 'short' })}
                          </span>
                        </div>
                        {closed && (
                          <ClosureBadge closures={closuresByDate.get(k) ?? []} />
                        )}
                        {!closed && nonWorking && (
                          <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-fg/5 px-2 py-0.5 text-[10.5px] font-medium text-fg-subtle">
                            Closed
                          </span>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {resources.map((r) => (
                  <tr key={r.id} className="border-b border-hairline last:border-0 group/row">
                    <td className="sticky left-0 z-[1] bg-elevated px-3 py-2 align-top">
                      <div className="flex items-center gap-2">
                        <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent-cyan/10 text-accent-cyan">
                          <Stethoscope className="size-3.5" />
                        </div>
                        <span className="truncate text-[13px] font-medium text-fg">{r.name}</span>
                      </div>
                    </td>
                    {days.map((d) => {
                      const k = dayKey(d);
                      const cellKey = `${r.id}|${k}`;
                      const cellShifts = shiftsByCell.get(cellKey) ?? [];
                      const cellTimeOffs = timeOffsByCell.get(cellKey) ?? [];
                      const closed = closuresByDate.has(k);
                      const nonWorking = workingDayMap.get(k) === false;
                      return (
                        <td
                          key={k}
                          className={cn(
                            'p-1.5 align-top min-w-[140px]',
                            closed && 'bg-warning-soft/30',
                            !closed && nonWorking && 'bg-surface/40',
                          )}
                        >
                          <ShiftCell
                            closed={closed}
                            nonWorking={nonWorking}
                            shifts={cellShifts}
                            timeOffs={cellTimeOffs}
                            canCreate={canCreate}
                            onAddShift={() =>
                              setDialog({
                                kind: 'shift',
                                resourceId: r.id,
                                resourceName: r.name,
                                date: k,
                                dayLabel: dayLabelFor(d),
                                existing: cellShifts,
                              })
                            }
                            onEditShift={() =>
                              setDialog({
                                kind: 'shift',
                                resourceId: r.id,
                                resourceName: r.name,
                                date: k,
                                dayLabel: dayLabelFor(d),
                                existing: cellShifts,
                              })
                            }
                            onSetRepeating={() =>
                              navigate(
                                `/scheduling-shifts/repeating?` +
                                  new URLSearchParams({
                                    resource_id: String(r.id),
                                    resource_name: r.name,
                                    location_id: String(locationId),
                                    location_name: locations.find((l) => l.id === locationId)?.name ?? '',
                                    date: k,
                                  }).toString(),
                              )
                            }
                            onEditTimeOff={(id) => setDialog({ kind: 'time-off-edit', timeOffId: id })}
                            onAddTimeOff={() =>
                              setDialog({ kind: 'time-off-create', resourceId: r.id, defaultDate: k })
                            }
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {dialog.kind === 'shift' && locationId && (
        <ShiftEditDialog
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'none' })}
          resourceId={dialog.resourceId}
          resourceName={dialog.resourceName}
          locationId={locationId}
          date={dialog.date}
          dayLabel={dialog.dayLabel}
          existing={dialog.existing}
          canCreate={canCreate}
          canEdit={canEdit}
          canDelete={canDelete}
        />
      )}

      {dialog.kind === 'time-off-create' && locationId && (
        <TimeOffDialog
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'none' })}
          resourceId={dialog.resourceId}
          defaultDate={dialog.defaultDate}
          resources={resources}
          locationId={locationId}
        />
      )}

      {dialog.kind === 'time-off-edit' && locationId && (
        <TimeOffDialog
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'none' })}
          timeOffId={dialog.timeOffId}
          resources={resources}
          locationId={locationId}
        />
      )}

      {dialog.kind === 'bulk-delete' && locationId && (
        <BulkDeleteShiftsDialog
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'none' })}
          resources={resources}
          locationId={locationId}
          defaultStartDate={startDate}
          defaultEndDate={endDate}
        />
      )}
    </div>
  );
}

/* ───────── Cell ───────── */

interface ShiftCellProps {
  closed: boolean;
  /** Centre is closed on this day per business-working-days settings. */
  nonWorking: boolean;
  shifts: ScheduleShift[];
  timeOffs: ScheduleTimeOff[];
  canCreate: boolean;
  onAddShift: () => void;
  onEditShift: () => void;
  onSetRepeating: () => void;
  onAddTimeOff: () => void;
  onEditTimeOff: (id: number) => void;
}

/**
 * Build the chronological list of badges for one cell.
 *
 * Timed time-offs that overlap a shift split it into pre/post segments so
 * the operator sees a clean morning–break–afternoon stack instead of a full
 * shift bar with the time-off banner above it. Full-day time-offs short-
 * circuit the whole cell — there's nothing meaningful to render under a
 * full-day absence.
 */
type CellBlock =
  | { kind: 'shift'; start: number; end: number }
  | { kind: 'time-off'; start: number; end: number; ref: ScheduleTimeOff };

function buildCellBlocks(
  shifts: ScheduleShift[],
  timeOffs: ScheduleTimeOff[],
): { fullDayTimeOffs: ScheduleTimeOff[]; blocks: CellBlock[] } {
  const fullDay: ScheduleTimeOff[] = [];
  const timed: Array<{ start: number; end: number; ref: ScheduleTimeOff }> = [];
  for (const t of timeOffs) {
    if (t.is_full_day || !t.start_time || !t.end_time) {
      fullDay.push(t);
      continue;
    }
    const start = timeToMinutes(trimSeconds(t.start_time));
    let end = timeToMinutes(trimSeconds(t.end_time));
    if (end === 0 && start > 0) end = 1440;
    timed.push({ start, end, ref: t });
  }

  if (fullDay.length > 0) {
    return { fullDayTimeOffs: fullDay, blocks: [] };
  }

  const blocks: CellBlock[] = [];

  for (const s of shifts) {
    const sStart = timeToMinutes(trimSeconds(s.start_time));
    let sEnd = timeToMinutes(trimSeconds(s.end_time));
    if (sEnd === 0 && sStart > 0) sEnd = 1440;
    const overlaps = timed
      .filter((t) => t.start < sEnd && t.end > sStart)
      .sort((a, b) => a.start - b.start);
    let cursor = sStart;
    for (const t of overlaps) {
      const tStart = Math.max(t.start, sStart);
      const tEnd = Math.min(t.end, sEnd);
      if (tStart > cursor) blocks.push({ kind: 'shift', start: cursor, end: tStart });
      cursor = Math.max(cursor, tEnd);
    }
    if (cursor < sEnd) blocks.push({ kind: 'shift', start: cursor, end: sEnd });
  }

  for (const t of timed) {
    blocks.push({ kind: 'time-off', start: t.start, end: t.end, ref: t.ref });
  }
  blocks.sort((a, b) => a.start - b.start || (a.kind === 'time-off' ? -1 : 1));
  return { fullDayTimeOffs: [], blocks };
}

function minutesToHHmm(minutes: number): string {
  if (minutes >= 1440) return '00:00';
  const h = Math.floor(minutes / 60).toString().padStart(2, '0');
  const m = (minutes % 60).toString().padStart(2, '0');
  return `${h}:${m}`;
}

function ShiftCell({
  closed,
  nonWorking,
  shifts,
  timeOffs,
  canCreate,
  onAddShift,
  onEditShift,
  onSetRepeating,
  onAddTimeOff,
  onEditTimeOff,
}: ShiftCellProps) {
  const hasContent = shifts.length > 0 || timeOffs.length > 0;
  const { fullDayTimeOffs, blocks } = buildCellBlocks(shifts, timeOffs);
  return (
    <div className="flex min-h-[64px] flex-col gap-1">
      {fullDayTimeOffs.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => onEditTimeOff(t.id)}
          className="flex w-full items-center gap-1.5 rounded-md bg-warning-soft px-2 py-1 text-start text-[11.5px] font-medium text-warning ring-1 ring-inset ring-warning/30 hover:brightness-105"
          title={t.description ?? t.type_label}
        >
          <CalendarOff className="size-3" />
          <span className="truncate">{t.type_label}</span>
          <span className="ml-auto text-[10.5px] text-warning/80">All day</span>
        </button>
      ))}

      {blocks.map((b, i) => {
        const fromLabel = to12h(minutesToHHmm(b.start));
        const toLabel = to12h(minutesToHHmm(b.end));
        if (b.kind === 'time-off') {
          return (
            <button
              key={`t-${b.ref.id}-${i}`}
              type="button"
              onClick={() => onEditTimeOff(b.ref.id)}
              title={b.ref.description ?? b.ref.type_label}
              className="flex w-full items-center gap-1.5 rounded-md bg-warning-soft px-2 py-1 text-start text-[11.5px] font-medium text-warning ring-1 ring-inset ring-warning/30 hover:brightness-105"
            >
              <CalendarOff className="size-3" />
              <span className="truncate">{b.ref.type_label}</span>
              <span className="ml-auto text-[10.5px] text-warning/80 nums-tabular">
                {fromLabel}–{toLabel}
              </span>
            </button>
          );
        }
        return (
          <button
            key={`s-${i}-${b.start}`}
            type="button"
            onClick={onEditShift}
            className="flex w-full items-center gap-1.5 rounded-md bg-accent-cyan/10 px-2 py-1 text-start text-[11.5px] font-medium text-accent-cyan-hover ring-1 ring-inset ring-accent-cyan/25 hover:bg-accent-cyan/15"
          >
            <Clock className="size-3" />
            <span className="nums-tabular">
              {fromLabel} – {toLabel}
            </span>
          </button>
        );
      })}

      {canCreate && !closed && !nonWorking && (
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className={cn(
                'inline-flex items-center justify-center gap-1 rounded-md py-1 text-[11.5px] font-medium text-fg-subtle hover:bg-surface hover:text-fg',
                !hasContent
                  ? 'border border-dashed border-hairline'
                  : 'opacity-0 group-hover/row:opacity-100 transition-opacity',
              )}
            >
              <Plus className="size-3" />
              {!hasContent ? 'Add shift' : 'Add'}
            </button>
          </PopoverTrigger>
          <PopoverContent className="w-[180px] p-1" align="start">
            <button
              type="button"
              onClick={onAddShift}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-[12.5px] text-fg hover:bg-surface"
            >
              <Clock className="size-3.5" /> Add shift
            </button>
            <button
              type="button"
              onClick={onSetRepeating}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-[12.5px] text-fg hover:bg-surface"
            >
              <Repeat className="size-3.5" /> Set repeating shifts
            </button>
            <button
              type="button"
              onClick={onAddTimeOff}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-[12.5px] text-fg hover:bg-surface"
            >
              <CalendarOff className="size-3.5" /> Add time off
            </button>
          </PopoverContent>
        </Popover>
      )}

      {closed && !hasContent && (
        <div className="text-center text-[11px] text-warning">Closed</div>
      )}
      {!closed && nonWorking && !hasContent && (
        <div className="text-center text-[11px] text-fg-subtle">Closed</div>
      )}
    </div>
  );
}

function ClosureBadge({ closures }: { closures: ScheduleClosure[] }) {
  const navigate = useNavigate();
  const titles = Array.from(new Set(closures.map((c) => c.title))).join(', ');
  return (
    <button
      type="button"
      onClick={() => navigate('/business-closures')}
      title={titles}
      className="mt-1 inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-[10.5px] font-medium text-warning hover:brightness-105"
    >
      <ShieldOff className="size-3" />
      <span className="truncate max-w-[100px]">{titles}</span>
    </button>
  );
}

function ScheduleGridSkeleton() {
  return (
    <div className="p-4 space-y-2">
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} className="flex gap-2">
          <Skeleton className="h-10 w-[200px] shrink-0" />
          {Array.from({ length: 7 }).map((__, j) => (
            <Skeleton key={j} className="h-10 flex-1 min-w-[100px]" />
          ))}
        </div>
      ))}
    </div>
  );
}

function isToday(d: Date): boolean {
  const t = new Date();
  return (
    d.getFullYear() === t.getFullYear() &&
    d.getMonth() === t.getMonth() &&
    d.getDate() === t.getDate()
  );
}

