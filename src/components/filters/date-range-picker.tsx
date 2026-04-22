import { useEffect, useMemo, useState } from 'react';
import { cn } from '@/lib/cn';
import { PopoverClose } from '@/components/ui/popover';

/**
 * Shared date-range picker — preset shortcuts + explicit From/To inputs.
 * Extracted from the Leads filter shelf so other modules (users, reports,
 * …) render the same shape without reimplementing preset maths.
 *
 * All presets yield ≤ 31 days (except Last 30 & This/Last month by design);
 * if a consumer needs larger windows they should cap their own inputs, the
 * picker intentionally leaves the raw type="date" inputs unconstrained.
 *
 * Dates are YYYY-MM-DD strings in the user's **local** time zone.
 * `toISOString()` would shift the day for users east/west of GMT around
 * midnight; the `toLocalISO()` helper keeps the calendar day stable.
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

export function DateRangePicker({
  from,
  to,
  onChange,
  presets = DEFAULT_DATE_PRESETS,
  weekStartsOn = 1,
}: DateRangePickerProps) {
  const [localFrom, setLocalFrom] = useState(from);
  const [localTo, setLocalTo] = useState(to);

  useEffect(() => {
    setLocalFrom(from);
    setLocalTo(to);
  }, [from, to]);

  const resolved = useMemo(
    () => presets.map((key) => ({ key, ...presetRange(key, weekStartsOn) })),
    [presets, weekStartsOn],
  );

  const activePreset = useMemo<DateRangePresetKey | null>(() => {
    if (!from || !to) return null;
    return resolved.find((p) => p.from === from && p.to === to)?.key ?? null;
  }, [from, to, resolved]);

  const apply = () => onChange(localFrom, localTo);
  const clear = () => {
    setLocalFrom('');
    setLocalTo('');
    onChange('', '');
  };

  const invalid = !!(localFrom && localTo && localFrom > localTo);
  const incomplete = !localFrom || !localTo;

  return (
    <div className="flex flex-col">
      <div className="border-b border-hairline p-2">
        <div className="mb-1.5 px-1 text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
          Quick ranges
        </div>
        <div className="grid grid-cols-2 gap-1">
          {resolved.map((p) => {
            const active = activePreset === p.key;
            return (
              <PopoverClose asChild key={p.key}>
                <button
                  type="button"
                  onClick={() => onChange(p.from, p.to)}
                  className={cn(
                    'rounded-md px-2 py-1.5 text-left text-[12.5px] transition-colors',
                    'focus-visible:outline-none focus-visible:bg-surface',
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
      <div className="flex flex-col gap-2 p-3">
        <div className="text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
          Custom range
        </div>
        <label className="flex flex-col gap-1">
          <span className="text-[11.5px] text-fg-subtle">From</span>
          <input
            type="date"
            value={localFrom}
            max={localTo || undefined}
            onChange={(e) => setLocalFrom(e.target.value)}
            className="h-9 rounded-lg bg-surface px-2.5 text-[13px] text-fg ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-accent-cyan/50"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11.5px] text-fg-subtle">To</span>
          <input
            type="date"
            value={localTo}
            min={localFrom || undefined}
            onChange={(e) => setLocalTo(e.target.value)}
            className="h-9 rounded-lg bg-surface px-2.5 text-[13px] text-fg ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-accent-cyan/50"
          />
        </label>
        {invalid ? (
          <p role="alert" className="text-[11.5px] text-danger">
            "From" must be on or before "To".
          </p>
        ) : incomplete ? (
          <p className="text-[11.5px] text-fg-subtle">Pick both dates to apply.</p>
        ) : null}
        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={clear}
            className="text-[12px] font-medium text-fg-subtle transition-colors hover:text-fg"
          >
            Clear
          </button>
          <PopoverClose asChild>
            <button
              type="button"
              disabled={invalid || incomplete}
              onClick={apply}
              className="rounded-md bg-accent-cyan px-3 py-1.5 text-[12.5px] font-medium text-white transition-colors hover:bg-accent-cyan-hover disabled:opacity-50 disabled:pointer-events-none"
            >
              Apply
            </button>
          </PopoverClose>
        </div>
      </div>
    </div>
  );
}

/** Pill label for a `{ from, to }` pair — "Apr 18 → Apr 24" / "From …" / "Until …". */
export function formatDateRangeLabel(from: string, to: string): string | undefined {
  if (!from && !to) return undefined;
  const fmt = (s: string, withYear = true) => {
    if (!s) return '…';
    return new Date(s).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      ...(withYear ? { year: '2-digit' } : {}),
    });
  };
  if (from && to) {
    const fy = new Date(from).getFullYear();
    const ty = new Date(to).getFullYear();
    const sameYear = fy === ty;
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
  // Monday=1 … Sunday=0. Compute how many days back we need to step.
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
