import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/cn';
import { PopoverClose } from '@/components/ui/popover';

/**
 * Shared date-range picker — preset chips + a real inline mini-calendar.
 *
 * Used by every list-page filter shelf in the app (treatments, vouchers,
 * orders, reports, cashflow, …); changes here ripple everywhere. The
 * picker is the single source of truth, so:
 *   - **All preset maths live here.** Don't reimplement "last 7 days" in a
 *     consumer; use the `presets` prop or a manual `presetRange` call if
 *     you really need a custom shape.
 *   - **The calendar is keyboard- and screen-reader-accessible.** Each
 *     day is a real `<button>` with an aria-label of its ISO date so AT
 *     reads "May 4 2026" rather than just "4".
 *   - **Selection is a two-click range.** First click sets `from` (and
 *     clears `to`); the second click sets `to` (swapping if it's earlier
 *     than the start). Apply happens on the second click — no separate
 *     Apply button. Presets short-circuit and apply immediately.
 *   - **Local time zone, not UTC.** `toISOString()` would shift the day
 *     for users east/west of GMT around midnight; `toLocalISO()` keeps
 *     the calendar day stable.
 */

export type DateRangePresetKey =
  | 'today'
  | 'yesterday'
  | 'last7days'
  | 'last30days'
  | 'thisweek'
  | 'thismonth'
  | 'lastmonth';

const PRESET_LABELS: Record<DateRangePresetKey, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  last7days: 'Last 7 days',
  last30days: 'Last 30 days',
  thisweek: 'This week',
  thismonth: 'This month',
  lastmonth: 'Last month',
};

export const DEFAULT_DATE_PRESETS: DateRangePresetKey[] = [
  'today',
  'yesterday',
  'last7days',
  'thisweek',
  'thismonth',
  'lastmonth',
];

interface DateRangePickerProps {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
  /** Subset of presets to expose. Defaults to DEFAULT_DATE_PRESETS. */
  presets?: DateRangePresetKey[];
  /** Week start day. `1` = Monday (ISO), `0` = Sunday. Defaults to 1. */
  weekStartsOn?: 0 | 1;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const WEEKDAY_LABELS_MON = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const WEEKDAY_LABELS_SUN = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

export function DateRangePicker({
  from,
  to,
  onChange,
  presets = DEFAULT_DATE_PRESETS,
  weekStartsOn = 1,
}: DateRangePickerProps) {
  /* Selection state machine:
     - both empty, or both filled  → next day-click sets `from` (start over)
     - only `from` filled          → next day-click sets `to` (or swaps) */
  const [pendingStart, setPendingStart] = useState<string | null>(
    from && !to ? from : null,
  );

  useEffect(() => {
    if (from && !to) {
      setPendingStart(from);
    } else {
      setPendingStart(null);
    }
  }, [from, to]);

  /* Visible month — anchored to `from` if present, else today. The user
     can navigate freely with the prev/next chevrons; navigating doesn't
     touch the selection. */
  const initialAnchor = useMemo(() => {
    if (from) return parseLocalISO(from);
    return today();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- mount only

  const [view, setView] = useState({
    year: initialAnchor.getFullYear(),
    month: initialAnchor.getMonth(),
  });

  /* When the start date changes externally (e.g. preset clicked, or the
     consumer reset the value), jump the calendar to that month so the
     selection is visible. Don't fight the user's manual nav otherwise. */
  useEffect(() => {
    if (!from) return;
    const d = parseLocalISO(from);
    setView((prev) => {
      if (prev.year === d.getFullYear() && prev.month === d.getMonth()) return prev;
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  }, [from]);

  const todayISO = useMemo(() => toLocalISO(new Date()), []);

  const resolvedPresets = useMemo(
    () => presets.map((key) => ({ key, ...presetRange(key, weekStartsOn) })),
    [presets, weekStartsOn],
  );

  const activePreset = useMemo<DateRangePresetKey | null>(() => {
    if (!from || !to) return null;
    return resolvedPresets.find((p) => p.from === from && p.to === to)?.key ?? null;
  }, [from, to, resolvedPresets]);

  /* 6 × 7 = 42 cells, always — keeps the popover height stable across
     months that span 5 vs 6 visual weeks. */
  const cells = useMemo(() => {
    const firstOfMonth = new Date(view.year, view.month, 1);
    const dow = firstOfMonth.getDay();
    const offset = (dow - weekStartsOn + 7) % 7;
    const start = addDays(firstOfMonth, -offset);
    const out: { date: Date; iso: string; otherMonth: boolean }[] = [];
    for (let i = 0; i < 42; i++) {
      const d = addDays(start, i);
      out.push({
        date: d,
        iso: toLocalISO(d),
        otherMonth: d.getMonth() !== view.month,
      });
    }
    return out;
  }, [view, weekStartsOn]);

  const handleDayClick = (iso: string) => {
    if (!pendingStart) {
      setPendingStart(iso);
      onChange(iso, '');
      return;
    }
    if (iso < pendingStart) {
      onChange(iso, pendingStart);
    } else {
      onChange(pendingStart, iso);
    }
    setPendingStart(null);
  };

  const goPrev = () =>
    setView(({ year, month }) =>
      month === 0 ? { year: year - 1, month: 11 } : { year, month: month - 1 },
    );
  const goNext = () =>
    setView(({ year, month }) =>
      month === 11 ? { year: year + 1, month: 0 } : { year, month: month + 1 },
    );

  const clear = () => {
    onChange('', '');
    setPendingStart(null);
  };

  const summary = useMemo(() => {
    if (from && to) return `${formatShort(from)} → ${formatShort(to)} · ${dayCount(from, to)}d`;
    if (pendingStart) return `Start: ${formatShort(pendingStart)} — pick end date`;
    return 'Pick a date or range';
  }, [from, to, pendingStart]);

  const weekdays = weekStartsOn === 1 ? WEEKDAY_LABELS_MON : WEEKDAY_LABELS_SUN;
  const hasAnySelection = !!(from || to || pendingStart);

  return (
    <div className="flex flex-col">
      {/* Preset chips — wrap so we can fit 6–7 without growing tall. */}
      <div className="border-b border-hairline p-2">
        <div className="flex flex-wrap gap-1">
          {resolvedPresets.map((p) => {
            const active = activePreset === p.key;
            return (
              <PopoverClose asChild key={p.key}>
                <button
                  type="button"
                  onClick={() => onChange(p.from, p.to)}
                  className={cn(
                    'rounded-md px-2 py-1 text-[11.5px] transition-colors',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
                    active
                      ? 'bg-accent-cyan/10 text-fg font-medium ring-1 ring-inset ring-accent-cyan/30'
                      : 'text-fg-muted hover:bg-surface hover:text-fg',
                  )}
                >
                  {PRESET_LABELS[p.key]}
                </button>
              </PopoverClose>
            );
          })}
        </div>
      </div>

      {/* Calendar */}
      <div className="px-3 pt-2.5 pb-1.5">
        <div className="mb-2 flex items-center justify-between">
          <button
            type="button"
            onClick={goPrev}
            aria-label="Previous month"
            className="rounded p-1 text-fg-subtle transition-colors hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          >
            <ChevronLeft className="size-4" />
          </button>
          <div className="text-[12.5px] font-medium text-fg tabular-nums">
            {MONTH_NAMES[view.month]} {view.year}
          </div>
          <button
            type="button"
            onClick={goNext}
            aria-label="Next month"
            className="rounded p-1 text-fg-subtle transition-colors hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>

        <div className="mb-1 grid grid-cols-7 text-center text-[10px] font-semibold uppercase tracking-wide text-fg-subtle">
          {weekdays.map((d) => (
            <div key={d} className="py-1">
              {d}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-y-0.5">
          {cells.map((cell) => {
            const isToday = cell.iso === todayISO;
            const isStart = from === cell.iso;
            const isEnd = to === cell.iso;
            const inRange = !!(from && to && cell.iso > from && cell.iso < to);
            const isPending = pendingStart === cell.iso && !to;
            const isSelected = isStart || isEnd || isPending;
            const isSingleDay = !!(from && to && from === to && (isStart || isEnd));

            return (
              <button
                key={cell.iso}
                type="button"
                onClick={() => handleDayClick(cell.iso)}
                aria-label={cell.iso}
                aria-current={isToday ? 'date' : undefined}
                aria-pressed={isSelected}
                className={cn(
                  'relative h-8 text-[12px] tabular-nums transition-colors',
                  'focus-visible:outline-none focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
                  cell.otherMonth ? 'text-fg-subtle/40' : 'text-fg',
                  /* Soft fill for in-range cells (between start and end). */
                  inRange && 'bg-accent-cyan/10 text-fg',
                  /* Continuous look at the endpoints — extend the soft
                     fill on the inside half so it visually merges with
                     the in-range cells. */
                  isStart && !isSingleDay && 'bg-gradient-to-r from-transparent to-accent-cyan/10 to-50%',
                  isEnd && !isSingleDay && 'bg-gradient-to-l from-transparent to-accent-cyan/10 to-50%',
                  /* Hover — only when not part of the selection. */
                  !isSelected && !inRange && 'hover:bg-surface',
                )}
              >
                {/* Today indicator: subtle dot under the number when
                    today is not part of the selection. */}
                {isToday && !isSelected && (
                  <span
                    aria-hidden
                    className="absolute bottom-0.5 left-1/2 size-1 -translate-x-1/2 rounded-full bg-accent-cyan/60"
                  />
                )}
                {/* Filled accent pill for endpoints + pending start. */}
                {isSelected && (
                  <span
                    aria-hidden
                    className="absolute inset-y-0.5 inset-x-0.5 rounded-md bg-accent-cyan"
                  />
                )}
                <span className={cn('relative', isSelected && 'text-white font-medium')}>
                  {cell.date.getDate()}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Footer — summary + clear, no Apply button (range applies on the
          second day-click; presets apply on click). */}
      <div className="flex items-center justify-between gap-2 border-t border-hairline px-3 py-2">
        <div className="min-w-0 flex-1 truncate text-[11.5px] text-fg-subtle">
          {summary}
        </div>
        {hasAnySelection && (
          <button
            type="button"
            onClick={clear}
            className="shrink-0 text-[11.5px] font-medium text-fg-subtle transition-colors hover:text-fg focus-visible:outline-none focus-visible:text-fg"
          >
            Clear
          </button>
        )}
      </div>
    </div>
  );
}

/** Pill label for a `{ from, to }` pair — "Apr 18 → Apr 24" / "Apr 18, 26"
 *  (when from === to) / "From …" / "Until …". */
export function formatDateRangeLabel(from: string, to: string): string | undefined {
  if (!from && !to) return undefined;
  const fmt = (s: string, withYear = true) => {
    if (!s) return '…';
    return parseLocalISO(s).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      ...(withYear ? { year: '2-digit' } : {}),
    });
  };
  if (from && to) {
    // Single-day range (e.g. the "Today" / "Yesterday" presets) — collapse
    // to one date so the pill reads "May 1, 26" rather than the silly
    // "May 1 → May 1, 26".
    if (from === to) return fmt(from);
    const sameYear = parseLocalISO(from).getFullYear() === parseLocalISO(to).getFullYear();
    return `${fmt(from, !sameYear)} → ${fmt(to)}`;
  }
  if (from) return `From ${fmt(from)}`;
  return `Until ${fmt(to)}`;
}

/* ───────── Date maths ───────── */

function toLocalISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Parse a YYYY-MM-DD string as a local-tz date at midnight, avoiding the
 * UTC interpretation that `new Date('2026-05-02')` triggers. */
function parseLocalISO(iso: string): Date {
  return new Date(`${iso}T00:00:00`);
}

function addDays(d: Date, n: number): Date {
  const c = new Date(d);
  c.setDate(c.getDate() + n);
  return c;
}

/** Local midnight for "today". */
function today(): Date {
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  return t;
}

function startOfWeek(d: Date, weekStartsOn: 0 | 1): Date {
  const day = d.getDay();
  const offset = (day - weekStartsOn + 7) % 7;
  return addDays(d, -offset);
}

function presetRange(
  key: DateRangePresetKey,
  weekStartsOn: 0 | 1,
): { from: string; to: string } {
  const t = today();
  switch (key) {
    case 'today':
      return { from: toLocalISO(t), to: toLocalISO(t) };
    case 'yesterday': {
      const y = addDays(t, -1);
      return { from: toLocalISO(y), to: toLocalISO(y) };
    }
    case 'last7days':
      return { from: toLocalISO(addDays(t, -6)), to: toLocalISO(t) };
    case 'last30days':
      return { from: toLocalISO(addDays(t, -29)), to: toLocalISO(t) };
    case 'thisweek': {
      const start = startOfWeek(t, weekStartsOn);
      return { from: toLocalISO(start), to: toLocalISO(t) };
    }
    case 'thismonth': {
      const start = new Date(t.getFullYear(), t.getMonth(), 1);
      return { from: toLocalISO(start), to: toLocalISO(t) };
    }
    case 'lastmonth': {
      const start = new Date(t.getFullYear(), t.getMonth() - 1, 1);
      const end = new Date(t.getFullYear(), t.getMonth(), 0);
      return { from: toLocalISO(start), to: toLocalISO(end) };
    }
  }
}

function formatShort(iso: string): string {
  return parseLocalISO(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

function dayCount(from: string, to: string): number {
  const a = parseLocalISO(from).getTime();
  const b = parseLocalISO(to).getTime();
  return Math.round((b - a) / 86_400_000) + 1;
}
