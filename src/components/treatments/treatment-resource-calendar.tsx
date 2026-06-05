import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import {
  Building2,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  Stethoscope,
  User,
  UserCheck,
} from 'lucide-react';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useDoctors, useLocations, type LookupItem } from '@/lib/lookups';
import type { Treatment } from '@/lib/treatments-api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/select';

/**
 * Resource calendar — doctor-column timeline of scheduled treatments
 * for a single location on a given day.
 *
 * Parity with the legacy `/admin/treatment` custom-resource-calendar:
 *   • If the user has multiple assigned locations, a dropdown appears.
 *     If they have exactly one, it auto-selects and the dropdown is
 *     hidden. (The user's centres are surfaced by
 *     `POST /api/appointments/load-locations` with no filter — it
 *     already scopes to `ACL::getUserCentres()` server-side.)
 *   • Doctor columns come from `POST /api/appointments/load-consultant-doctors`.
 *   • Each doctor's events + rotas + time-offs + closures + working
 *     days are all bundled into a single call per doctor:
 *     `GET /api/appointments/load/scheduled-serivce-appointments`.
 *   • Click an event → opens the treatment detail dialog (caller).
 *   • Click an available slot → opens the create form dialog pre-filled
 *     with date/time/location/doctor (caller).
 *
 * Drag-drop reschedule is a follow-up; v1 uses the existing Schedule
 * row action. The `check-and-save-appointment` endpoint is ready for it.
 */

const SLOT_MINUTES = 15;
const SLOT_HEIGHT_PX = 84;
/**
 * Drag-drop reschedule is DISABLED for treatments (product decision) —
 * treatments are rescheduled via the Schedule dialog / row action only.
 * Consultations keep drag-drop (see consultation-resource-calendar.tsx).
 * Flip to true to re-enable; the drop endpoint + handlers are still wired.
 */
const ALLOW_DRAG_RESCHEDULE = false;
/** Calendar is a fixed 10 AM – 10 PM window. */
const CAL_START_MIN = 10 * 60;
const CAL_END_MIN = 22 * 60;

type CalendarEvent = {
  id: number | string;
  service?: string;
  patient?: string;
  phone?: string;
  created_by?: string;
  duration?: string; // "HH:mm"
  start: string;     // "YYYY-MM-DD HH:mm"
  end: string;       // "YYYY-MM-DD HH:mm"
  color?: string;
  resourceId?: number;
};

type DoctorRotaEntry = {
  date: string;             // "YYYY-MM-DD"
  active: number | string;
  start_time?: string;
  end_time?: string;
  start_off?: string | null;
  end_off?: string | null;
};

type RotaGroup = {
  external_id: number;      // doctor_id
  doctor_rotas?: DoctorRotaEntry[];
};

type ClosureEntry = { date: string; title?: string };
type TimeOffEntry = {
  date: string;
  start_time?: string;
  end_time?: string;
  type_label?: string;
  doctor_id?: number;
};

type WorkingDays = Record<string, boolean> | null;
type WorkingDayException = { date: string; is_working: boolean };

type ScheduledAppointmentsResp = {
  status: number | boolean;
  events: Record<string, CalendarEvent> | CalendarEvent[];
  rotas: RotaGroup[];
  start_time: string;
  end_time: string;
  closures: ClosureEntry[];
  time_offs: TimeOffEntry[];
  working_days: WorkingDays;
  working_day_exceptions: WorkingDayException[];
};

interface Props {
  onOpenEvent: (id: number) => void;
  /** Omit (or pass `undefined`) to disable the slot-create affordance —
   *  use this when the user lacks permission to create treatments.
   *  Drag-drop reschedule is gated separately via `canReschedule`. */
  onCreateInSlot?: (ctx: {
    locationId: number;
    doctorId: number;
    date: string;        // YYYY-MM-DD
    time: string;        // HH:mm
  }) => void;
  /** When false, drag-drop reschedule is disabled even though events
   *  remain visible + clickable. Defaults to true (back-compat). */
  canReschedule?: boolean;
  /** Centre to open the calendar on. Used when the calendar is launched
   *  from elsewhere (e.g. the patient card's "New treatment" button,
   *  which targets the patient's last treatment centre). Seeds the
   *  location once on mount; the user can still switch centres after. */
  initialLocationId?: number;
}

export function TreatmentResourceCalendar({
  onOpenEvent,
  onCreateInSlot,
  canReschedule = true,
  initialLocationId,
}: Props) {
  const [date, setDate] = useState(() => todayYmd());

  const locations = useLocations();
  const [locationId, setLocationId] = useState<number | undefined>(
    () => initialLocationId,
  );

  // Auto-pick the only location for single-centre users, otherwise
  // leave it unset so the user has to choose (the dropdown is visible
  // only when there's more than one).
  useEffect(() => {
    if (!locations.data) return;
    // Don't clobber an explicit seed (initialLocationId) or a choice the
    // user already made.
    setLocationId((cur) =>
      cur === undefined && locations.data!.length === 1
        ? locations.data![0].id
        : cur,
    );
  }, [locations.data]);

  const doctors = useDoctors(locationId, { enabled: !!locationId });

  const qc = useQueryClient();

  /**
   * Drag-drop reschedule. Fires the legacy
   * `POST /api/appointments/check-and-save-service-appointment` endpoint which
   * accepts `{ id, start, end, doctor_id, location_id }` where start/end
   * are `YYYY-MM-DDTHH:mm:ss` strings in local time. On success we
   * invalidate the calendar queries so the event rerenders in its new
   * position. On failure we surface the backend message and refetch,
   * which snaps the card back to its original slot.
   */
  const reschedule = useMutation({
    mutationFn: (params: {
      id: number;
      start: string;
      end: string;
      doctor_id: number;
      location_id: number;
    }) => api.post('/api/treatments/drag-drop-reschedule', {
      id: params.id,
      start: params.start,
      end: params.end,
      doctor_id: params.doctor_id,
      // The dedicated drag-drop endpoint takes the resource id under
      // its camelCase form (the legacy treatment-calendar.js field
      // name); we don't send location_id because the dedicated
      // endpoint resolves it from the appointment row.
      resourceId: null,
    }),
    onSuccess: () => {
      toast.success('Treatment rescheduled.');
      qc.invalidateQueries({ queryKey: ['calendar', 'scheduled-treatments'] });
      qc.invalidateQueries({ queryKey: ['treatments'] });
    },
    onError: (err) => {
      toast.error((err as Error).message || 'Could not reschedule.');
      qc.invalidateQueries({ queryKey: ['calendar', 'scheduled-treatments'] });
    },
  });

  const handleDrop = (payload: {
    eventId: number;
    durationMin: number;
    newDoctorId: number;
    newStartMin: number;
  }) => {
    if (!locationId) return;
    const startHm = minutesToHm(payload.newStartMin);
    const endHm = minutesToHm(payload.newStartMin + payload.durationMin);
    reschedule.mutate({
      id: payload.eventId,
      start: `${date}T${startHm}:00`,
      end: `${date}T${endHm}:00`,
      doctor_id: payload.newDoctorId,
      location_id: locationId,
    });
  };

  const perDoctor = useQueries({
    queries: (doctors.data ?? []).map((d) => ({
      queryKey: ['calendar', 'scheduled-treatments', locationId, d.id, date],
      queryFn: () => fetchDoctorSchedule({ locationId: locationId!, doctorId: d.id, date }),
      enabled: !!locationId,
      staleTime: 30_000,
    })),
  });

  const doctorsList = doctors.data ?? [];
  const anyLoading = perDoctor.some((q) => q.isLoading) || doctors.isLoading;

  // Merge per-doctor responses. Working-days / closures come from any
  // doctor's response (they're account-scoped, not doctor-scoped).
  const merged = useMemo(() => {
    const rotas: RotaGroup[] = [];
    const timeOffs: TimeOffEntry[] = [];
    let closures: ClosureEntry[] = [];
    let workingDays: WorkingDays = null;
    let exceptions: WorkingDayException[] = [];
    const eventsByDoctor = new Map<number, CalendarEvent[]>();

    perDoctor.forEach((q, idx) => {
      const doctorId = doctorsList[idx]?.id;
      const resp = q.data;
      if (!resp) return;
      const eventsArr = Array.isArray(resp.events)
        ? resp.events
        : Object.values(resp.events ?? {});
      eventsByDoctor.set(doctorId, eventsArr);
      if (Array.isArray(resp.rotas)) rotas.push(...resp.rotas);
      if (Array.isArray(resp.time_offs)) {
        for (const to of resp.time_offs) {
          timeOffs.push({ ...to, doctor_id: to.doctor_id ?? doctorId });
        }
      }
      if (Array.isArray(resp.closures) && resp.closures.length && !closures.length) {
        closures = resp.closures;
      }
      if (resp.working_days && !workingDays) workingDays = resp.working_days;
      if (Array.isArray(resp.working_day_exceptions) && !exceptions.length) {
        exceptions = resp.working_day_exceptions;
      }
    });

    return {
      eventsByDoctor,
      rotas,
      timeOffs,
      closures,
      workingDays,
      exceptions,
    };
  }, [perDoctor, doctorsList]);

  const { closed, closedMessage } = useMemo(() => {
    const closure = merged.closures.find((c) => c.date === date);
    if (closure) return { closed: true, closedMessage: closure.title ?? 'Business Closed' };
    if (merged.workingDays) {
      const day = new Date(date).toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase();
      const exception = merged.exceptions.find((e) => e.date === date);
      const isWorking = exception ? exception.is_working : !!merged.workingDays[day];
      if (!isWorking) return { closed: true, closedMessage: 'Business Closed' };
    }
    return { closed: false, closedMessage: '' };
  }, [merged, date]);

  // Pre-compute per-doctor time-off bands for the visible date. Full-day
  // time-offs (no start/end) span the whole calendar window so they read as
  // a single grey block on the lane.
  const doctorTimeOffBands = useMemo(() => {
    const map = new Map<number, Array<{ start: number; end: number; label?: string }>>();
    for (const t of merged.timeOffs) {
      if (t.date !== date) continue;
      const did = t.doctor_id;
      if (!did) continue;
      const s = t.start_time ? timeStrToMinutes(t.start_time) : CAL_START_MIN;
      const e = t.end_time ? timeStrToMinutes(t.end_time) : CAL_END_MIN;
      if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) continue;
      const list = map.get(did) ?? [];
      list.push({ start: s, end: e, label: t.type_label });
      map.set(did, list);
    }
    return map;
  }, [merged.timeOffs, date]);

  // Pre-compute per-doctor rota availability segments for the visible date.
  const doctorAvail = useMemo(() => {
    const map = new Map<number, Array<{ start: number; end: number }>>();
    for (const group of merged.rotas) {
      const did = group.external_id;
      if (!group.doctor_rotas?.length) {
        map.set(did, []);
        continue;
      }
      const segments: Array<{ start: number; end: number }> = [];
      for (const r of group.doctor_rotas) {
        if (String(r.active) !== '1') continue;
        if (r.date !== date) continue;
        const s = timeStrToMinutes(r.start_time ?? '');
        const e = timeStrToMinutes(r.end_time ?? '');
        if (!Number.isFinite(s) || !Number.isFinite(e)) continue;
        if (r.start_off && r.end_off) {
          segments.push({ start: s, end: timeStrToMinutes(r.start_off) });
          segments.push({ start: timeStrToMinutes(r.end_off), end: e });
        } else {
          segments.push({ start: s, end: e });
        }
      }
      // Subtract time offs.
      const dayTimeOffs = merged.timeOffs.filter((t) => t.doctor_id === did && t.date === date);
      const carved = dayTimeOffs.length ? carveTimeOffs(segments, dayTimeOffs) : segments;
      map.set(did, carved);
    }
    return map;
  }, [merged, date]);

  const startMin = CAL_START_MIN;
  const endMin = CAL_END_MIN;
  const totalSlots = Math.ceil((endMin - startMin) / SLOT_MINUTES);
  const gridHeight = totalSlots * SLOT_HEIGHT_PX;

  // Generate the y-axis time labels — one per 15-minute slot, all uniform.
  const timeLabels = useMemo(() => {
    const out: { label: string; topPx: number }[] = [];
    for (let i = 0; i < totalSlots; i++) {
      const minutes = startMin + i * SLOT_MINUTES;
      out.push({
        label: minutesToLabel(minutes),
        topPx: i * SLOT_HEIGHT_PX,
      });
    }
    return out;
  }, [totalSlots, startMin]);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  const isMultiLocation = (locations.data?.length ?? 0) > 1;

  return (
    <div className="space-y-3">
      {/* Top bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button variant="secondary" size="sm" onClick={() => setDate(addDays(date, -1))}>
            <ChevronLeft className="size-3.5" /> Prev
          </Button>
          <Button
            variant={date === todayYmd() ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setDate(todayYmd())}
          >
            Today
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setDate(addDays(date, 1))}>
            Next <ChevronRight className="size-3.5" />
          </Button>
        </div>
        <label className="inline-flex items-center gap-2 text-[13px] text-fg-muted">
          <CalendarIcon className="size-3.5" />
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="h-8 rounded-lg bg-elevated px-2 text-[13px] text-fg ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          />
        </label>
        <div className="text-[13px] font-medium text-fg">
          {new Date(date).toLocaleDateString(undefined, {
            weekday: 'long',
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          })}
        </div>

        {isMultiLocation && (
          <div className="ml-auto flex items-center gap-2">
            <Building2 className="size-3.5 text-fg-subtle" />
            <Select
              value={locationId ? String(locationId) : ''}
              onChange={(e) => setLocationId(e.target.value ? Number(e.target.value) : undefined)}
              className="h-8 min-w-[220px]"
            >
              <option value="">Select location…</option>
              {locations.data?.map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </Select>
          </div>
        )}
      </div>

      <Card className="relative overflow-hidden">
        {/* Empty state: no location picked yet (only possible for multi-location users) */}
        {!locationId && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <Building2 className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">Pick a location to view the calendar</h3>
            <p className="mt-1 text-[12.5px] text-fg-muted">
              Scheduled treatments are grouped per doctor at a centre.
            </p>
          </div>
        )}

        {locationId && doctorsList.length === 0 && !anyLoading && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <Stethoscope className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">No consultant doctors at this location</h3>
          </div>
        )}

        {locationId && doctorsList.length > 0 && (
          <div ref={scrollRef} className="relative overflow-auto">
            {/* Doctor header row */}
            <div
              className="sticky top-0 z-20 grid border-b border-hairline bg-elevated"
              style={{ gridTemplateColumns: `72px repeat(${doctorsList.length}, minmax(180px, 1fr))` }}
            >
              <div className="border-r border-hairline bg-surface/50 px-2 py-2 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Time
              </div>
              {doctorsList.map((d) => (
                <div
                  key={d.id}
                  className="border-r border-hairline px-3 py-2 text-[12.5px] font-medium text-fg truncate"
                >
                  {d.name}
                </div>
              ))}
            </div>

            {/* Grid body */}
            <div
              className={cn('relative grid', closed && 'pointer-events-none select-none')}
              style={{
                gridTemplateColumns: `72px repeat(${doctorsList.length}, minmax(180px, 1fr))`,
                height: gridHeight,
              }}
            >
              {/* Time labels column */}
              <div className="relative border-r border-hairline bg-surface/30" style={{ height: gridHeight }}>
                {timeLabels.map((t) => (
                  <div
                    key={t.topPx}
                    className="absolute left-0 right-1 flex items-center justify-end pr-1 text-[11px] nums-tabular text-fg-muted"
                    style={{ top: t.topPx, height: SLOT_HEIGHT_PX }}
                  >
                    {t.label}
                  </div>
                ))}
              </div>

              {/* Doctor lanes */}
              {doctorsList.map((d) => (
                <DoctorLane
                  key={d.id}
                  doctor={d}
                  date={date}
                  locationId={locationId}
                  startMin={startMin}
                  endMin={endMin}
                  totalSlots={totalSlots}
                  availability={doctorAvail.get(d.id) ?? []}
                  timeOffs={doctorTimeOffBands.get(d.id) ?? []}
                  events={merged.eventsByDoctor.get(d.id) ?? []}
                  onOpenEvent={onOpenEvent}
                  onCreateInSlot={onCreateInSlot}
                  canReschedule={canReschedule}
                  onDropEvent={handleDrop}
                />
              ))}

              {/* Non-working day overlay */}
              {closed && (
                <div className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-white/60 backdrop-blur-[1px]">
                  <div className="rounded-xl bg-elevated px-6 py-4 shadow-lg ring-1 ring-inset ring-hairline">
                    <div className="text-[13px] font-semibold text-fg">{closedMessage}</div>
                    <div className="mt-1 text-[12px] text-fg-muted">No treatments can be booked on this day.</div>
                  </div>
                </div>
              )}
            </div>

            {anyLoading && (
              <div className="absolute inset-0 z-40 flex items-start justify-center pt-10">
                <div className="flex items-center gap-2 rounded-full bg-elevated px-3 py-1.5 text-[12px] text-fg-muted shadow-sm ring-1 ring-inset ring-hairline">
                  <Loader2 className="size-3.5 animate-spin" /> Loading…
                </div>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}

/* ───────── Doctor lane ───────── */

interface LaneProps {
  doctor: LookupItem;
  date: string;
  locationId: number;
  startMin: number;
  endMin: number;
  totalSlots: number;
  availability: Array<{ start: number; end: number }>;
  timeOffs: Array<{ start: number; end: number; label?: string }>;
  events: CalendarEvent[];
  onOpenEvent: (id: number) => void;
  onCreateInSlot: Props['onCreateInSlot'];
  canReschedule: boolean;
  onDropEvent: (payload: {
    eventId: number;
    durationMin: number;
    newDoctorId: number;
    newStartMin: number;
  }) => void;
}

function DoctorLane(props: LaneProps) {
  const { doctor, date, locationId, startMin, endMin, totalSlots, availability, timeOffs, events, onOpenEvent, onCreateInSlot, canReschedule, onDropEvent } = props;
  const [dragOverSlot, setDragOverSlot] = useState<number | null>(null);

  // A slot is "available" if the slot's start minute falls inside any rota segment.
  const availableSet = useMemo(() => {
    const set = new Set<number>();
    availability.forEach((seg) => {
      for (let m = seg.start; m < seg.end; m += SLOT_MINUTES) {
        // Align to the grid's slot start.
        const aligned = Math.floor((m - startMin) / SLOT_MINUTES) * SLOT_MINUTES + startMin;
        if (aligned >= startMin && aligned < endMin) set.add(aligned);
      }
    });
    return set;
  }, [availability, startMin, endMin]);

  const hasAnyRota = availability.length > 0;

  return (
    <div className="relative border-r border-hairline">
      {/* Slot backdrop — uniform 15-minute rows. Each available slot
          also acts as an HTML5 drop target for dragged event cards;
          dropping on a non-rota slot is rejected client-side. */}
      {hasAnyRota
        ? Array.from({ length: totalSlots }).map((_, i) => {
            const m = startMin + i * SLOT_MINUTES;
            const available = availableSet.has(m);
            const isDragOver = dragOverSlot === m;
            return (
              <button
                key={i}
                type="button"
                disabled={!available || !onCreateInSlot}
                onClick={() => {
                  if (!available || !onCreateInSlot) return;
                  onCreateInSlot({
                    locationId,
                    doctorId: doctor.id,
                    date,
                    time: minutesToHm(m),
                  });
                }}
                onDragOver={(e) => {
                  if (!ALLOW_DRAG_RESCHEDULE || !available || !canReschedule) return;
                  // preventDefault on dragOver is required to fire a drop.
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  setDragOverSlot(m);
                }}
                onDragLeave={() => {
                  if (dragOverSlot === m) setDragOverSlot(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverSlot(null);
                  if (!ALLOW_DRAG_RESCHEDULE || !available || !canReschedule) return;
                  const raw = e.dataTransfer.getData('application/x-treatment');
                  if (!raw) return;
                  try {
                    const parsed = JSON.parse(raw) as {
                      eventId: number;
                      durationMin: number;
                    };
                    onDropEvent({
                      eventId: parsed.eventId,
                      durationMin: parsed.durationMin,
                      newDoctorId: doctor.id,
                      newStartMin: m,
                    });
                  } catch {
                    /* bad payload, ignore */
                  }
                }}
                className={cn(
                  'block w-full border-t border-hairline transition-colors',
                  available && onCreateInSlot
                    ? 'bg-[#e5fdec] hover:bg-[#c6f5d5] cursor-pointer'
                    : available
                      ? 'bg-[#e5fdec] cursor-default'
                      : 'bg-surface/60 cursor-not-allowed',
                  isDragOver && available && canReschedule && 'bg-accent-cyan/20 ring-2 ring-inset ring-accent-cyan',
                )}
                style={{ height: SLOT_HEIGHT_PX }}
                aria-label={available && onCreateInSlot ? `Create treatment at ${minutesToLabel(m)}` : undefined}
              />
            );
          })
        : (
          <div
            className="flex items-center justify-center bg-surface/70 text-[11.5px] text-fg-subtle"
            style={{ height: totalSlots * SLOT_HEIGHT_PX }}
          >
            No rota for this day
          </div>
        )}

      {/* Time-off grey overlays — render below event cards so a booked
          event still shows on top, but above the slot backdrop so the
          operator sees the doctor is off at a glance. */}
      {timeOffs.map((to, i) => {
        const top = Math.max(0, (to.start - startMin) * (SLOT_HEIGHT_PX / SLOT_MINUTES));
        const height = Math.max(
          SLOT_HEIGHT_PX / 2,
          (Math.min(to.end, endMin) - Math.max(to.start, startMin)) * (SLOT_HEIGHT_PX / SLOT_MINUTES),
        );
        const label = to.label || 'Time off';
        const range = `${minutesToLabel(to.start)} – ${minutesToLabel(to.end)}`;
        return (
          <div
            key={`to-${i}`}
            aria-hidden
            className="pointer-events-none absolute left-1 right-1 flex items-center justify-center overflow-hidden rounded-md bg-fg-subtle/25 px-2 text-center text-[11.5px] font-medium text-fg-muted ring-1 ring-inset ring-fg-subtle/30"
            style={{ top, height }}
            title={`${label} · ${range}`}
          >
            <span className="truncate">{label}</span>
          </div>
        );
      })}

      {/* Absolutely-positioned event cards — service colour as the
          base, with a subtle dark gradient on top so white text stays
          readable regardless of how pale the service colour is, and a
          left accent stripe for visual pop. Body rows are information-
          dense but self-collapsing: service + created_by only render
          when the card has enough vertical room. */}
      {events.map((ev) => {
        const startStr = extractTime(ev.start);
        const endStr = extractTime(ev.end);
        const s = timeStrToMinutes(startStr);
        const e = timeStrToMinutes(endStr);
        if (!Number.isFinite(s) || !Number.isFinite(e)) return null;
        const top = Math.max(0, (s - startMin) * (SLOT_HEIGHT_PX / SLOT_MINUTES));
        const height = Math.max(SLOT_HEIGHT_PX, (e - s) * (SLOT_HEIGHT_PX / SLOT_MINUTES));
        const bg = ev.color && ev.color !== '#fff' && ev.color !== '' ? ev.color : '#3B82F6';
        const timeRange = `${minutesToLabel(s)} – ${minutesToLabel(e)}`;
        const showService = height >= 72 && !!ev.service;
        const showCreatedBy = height >= 108 && !!ev.created_by;
        const durationMin = Math.max(15, e - s);
        return (
          <button
            key={ev.id}
            type="button"
            draggable={ALLOW_DRAG_RESCHEDULE && canReschedule}
            onDragStart={(dragEvt) => {
              if (!ALLOW_DRAG_RESCHEDULE || !canReschedule) return;
              // Put the payload on dataTransfer so drop targets can read
              // it without needing module-level state. Custom mime type
              // avoids collisions with the browser's URL/text defaults.
              dragEvt.dataTransfer.effectAllowed = 'move';
              dragEvt.dataTransfer.setData(
                'application/x-treatment',
                JSON.stringify({ eventId: Number(ev.id), durationMin }),
              );
            }}
            onClick={() => onOpenEvent(Number(ev.id))}
            className={cn(
              'group absolute left-1 right-1 overflow-hidden rounded-md text-left text-white shadow-sm ring-1 ring-inset ring-black/10 transition-all hover:-translate-y-px hover:shadow-md hover:brightness-[1.02]',
              canReschedule ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer',
            )}
            style={{
              top,
              height,
              backgroundColor: bg,
              textShadow: '0 1px 2px rgba(0, 0, 0, 0.25)',
            }}
            title={`${ev.patient ?? ''} · ${ev.service ?? ''} · ${timeRange}${ev.created_by ? ` · by ${ev.created_by}` : ''}`}
          >
            {/* Subtle dark overlay for contrast on pale service colours. */}
            <span
              aria-hidden
              className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/0 via-black/5 to-black/20"
            />
            {/* Left accent stripe — a darker stripe of the same hue. */}
            <span
              aria-hidden
              className="pointer-events-none absolute inset-y-0 left-0 w-[3px] bg-black/25"
            />
            <div className="relative flex h-full flex-col gap-0.5 px-2.5 py-1.5">
              <div className="flex items-center gap-1 text-[10.5px] font-medium opacity-95 nums-tabular">
                <Clock className="size-3 shrink-0" />
                <span className="truncate">{timeRange}</span>
              </div>
              <div className="flex items-center gap-1 text-[12px] font-semibold leading-tight">
                <User className="size-3 shrink-0" />
                <span className="truncate">{ev.patient ?? `#${ev.id}`}</span>
              </div>
              {showService && (
                <div className="flex items-center gap-1 text-[10.5px] opacity-95">
                  <Stethoscope className="size-3 shrink-0" />
                  <span className="truncate">{ev.service}</span>
                </div>
              )}
              {showCreatedBy && (
                <div className="mt-auto flex items-center gap-1 text-[10px] opacity-85">
                  <UserCheck className="size-3 shrink-0" />
                  <span className="truncate">by {ev.created_by}</span>
                </div>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}

/* ───────── Helpers ───────── */

function todayYmd(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + n);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function timeStrToMinutes(str: string): number {
  if (!str) return NaN;
  const [hh, mm] = str.split(':').map((p) => Number(p));
  if (!Number.isFinite(hh)) return NaN;
  return hh * 60 + (Number.isFinite(mm) ? mm : 0);
}

function minutesToHm(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function minutesToLabel(mins: number): string {
  const h = Math.floor(mins / 60) % 24;
  const m = mins % 60;
  const hour12 = h % 12 || 12;
  const ampm = h < 12 ? 'AM' : 'PM';
  return `${hour12}:${String(m).padStart(2, '0')} ${ampm}`;
}

function extractTime(datetimeStr: string): string {
  // Accepts "YYYY-MM-DD HH:mm[:ss]" or ISO. Returns "HH:mm".
  if (!datetimeStr) return '';
  const parts = datetimeStr.includes('T') ? datetimeStr.split('T') : datetimeStr.split(' ');
  if (parts.length < 2) return '';
  return parts[1].slice(0, 5);
}

function carveTimeOffs(
  segments: Array<{ start: number; end: number }>,
  timeOffs: TimeOffEntry[],
): Array<{ start: number; end: number }> {
  let current = segments.slice();
  for (const to of timeOffs) {
    if (!to.start_time || !to.end_time) continue;
    const toS = timeStrToMinutes(to.start_time);
    const toE = timeStrToMinutes(to.end_time);
    if (!Number.isFinite(toS) || !Number.isFinite(toE)) continue;
    const next: typeof current = [];
    for (const seg of current) {
      if (toE <= seg.start || toS >= seg.end) {
        next.push(seg);
        continue;
      }
      if (toS > seg.start) next.push({ start: seg.start, end: Math.min(seg.end, toS) });
      if (toE < seg.end) next.push({ start: Math.max(seg.start, toE), end: seg.end });
    }
    current = next;
  }
  return current.filter((s) => s.end > s.start);
}

async function fetchDoctorSchedule(params: {
  locationId: number;
  doctorId: number;
  date: string;
}): Promise<ScheduledAppointmentsResp> {
  const qs = new URLSearchParams({
    location_id: String(params.locationId),
    doctor_id: String(params.doctorId),
    start: `${params.date}T00:00:00`,
    end: `${params.date}T23:59:59`,
  }).toString();

  const resp = await api.get<ScheduledAppointmentsResp>(
    `/api/appointments/load/scheduled-serivce-appointments?${qs}`,
    { raw: true },
  );

  // Bug-fix for the legacy backend: the treatment-flavoured endpoint
  // calls `Appointments::getScheduledAppointments($req, …, true)` with
  // `$skip_doctor = true`, which means the `doctor_id` filter is
  // silently dropped server-side — every doctor's request returns the
  // full list of treatments at the location for the day. The legacy
  // Bootstrap page hid this with FullCalendar routing each event to
  // its `resourceId` column, but our calendar fires one fetch per
  // doctor, so without filtering here the same appointment shows up
  // under every column.
  //
  // Trim the response to events whose `resourceId` (or the row's own
  // `doctor_id` / `resource_id`) matches the requested doctor. This
  // mirrors what the consultation endpoint does naturally.
  const matchesDoctor = (e: CalendarEvent): boolean => {
    const candidate =
      (e as CalendarEvent & { doctor_id?: number | string; resource_id?: number | string })
        .doctor_id ??
      (e as CalendarEvent & { resource_id?: number | string }).resource_id ??
      e.resourceId;
    if (candidate === undefined || candidate === null) return true;
    return Number(candidate) === params.doctorId;
  };

  if (Array.isArray(resp.events)) {
    resp.events = resp.events.filter(matchesDoctor);
  } else if (resp.events && typeof resp.events === 'object') {
    const filtered: Record<string, CalendarEvent> = {};
    for (const [k, v] of Object.entries(resp.events as Record<string, CalendarEvent>)) {
      if (matchesDoctor(v)) filtered[k] = v;
    }
    resp.events = filtered;
  }

  return resp;
}

/* Note: the Treatment type isn't used in this component directly, but
   it's re-exported to keep the public shape of the module predictable
   for the list page that imports this calendar. */
export type { Treatment };
