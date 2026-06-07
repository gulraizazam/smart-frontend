import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Activity, ArrowDownRight, ArrowUpRight, Minus, Stethoscope, TrendingUp, Wallet } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { mdApi, type FilterParams } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { periodLabel } from '@/lib/management-dashboard/format';
import { MdPanel } from '../shared/panel';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';
import { SalesByCentreSection } from './branch-leaderboard-panel';

/**
 * Quick-range presets for the Stats panel's own date dropdown. Each maps
 * to an explicit from/to pair computed the same way `periodLabel` matches
 * them, so the panel subtitle resolves to the preset's name (e.g. "Today").
 * Week start = Monday to match `periodLabel` / the shared DateRangePicker.
 */
type RangePreset = 'today' | 'yesterday' | 'thisweek' | 'thismonth' | 'last7days';

const RANGE_PRESETS: ReadonlyArray<{ value: RangePreset; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'thisweek', label: 'This Week' },
  { value: 'thismonth', label: 'This Month' },
  { value: 'last7days', label: 'Last 7 Days' },
];

function presetRange(preset: RangePreset): { from: string; to: string } {
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  const iso = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };
  const add = (d: Date, n: number) => {
    const c = new Date(d);
    c.setDate(c.getDate() + n);
    return c;
  };
  const today = iso(t);
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday': {
      const y = iso(add(t, -1));
      return { from: y, to: y };
    }
    case 'thisweek': {
      const offset = (t.getDay() - 1 + 7) % 7; // Monday-origin
      return { from: iso(add(t, -offset)), to: today };
    }
    case 'thismonth':
      return { from: iso(new Date(t.getFullYear(), t.getMonth(), 1)), to: today };
    case 'last7days':
      return { from: iso(add(t, -6)), to: today };
  }
}

/**
 * Row-1 left: Stats — 4 KPI tiles with delta chips at the top, then
 * the Sales-by-Centre ranked list underneath (pill-toggled between
 * Revenue / Conversion / Avg value, share bar visible in Revenue view).
 *
 * The two sections share this panel because they answer adjacent
 * questions — "how much did we do this period" (tiles) and "where did
 * it come from" (per-branch list). Keeping them in one card also
 * reclaims the vertical space the tiles previously left blank.
 *
 * `showSalesBreakdown` (default `true`) renders the sales breakdown under
 * the tiles. The breakdown is scope-aware: it shows the per-branch "Sales
 * by Centre" ranking normally, and auto-swaps to a per-doctor "Sales by
 * Practitioner" list when scoped to a single branch (e.g. the FDM
 * dashboard) — so a single-branch view still gets a meaningful ranking.
 *
 * `showRangePicker` (default `false`) adds a Today/Yesterday/This Week/
 * This Month/Last 7 Days dropdown to the panel header. When on, the
 * Stats tiles scope to the chosen preset (default Today) independent of
 * the page-level date filter; branch scope still comes from the shared
 * filter. The FDM dashboard turns this on so the front-desk's first read
 * defaults to today rather than the whole-week/month global window.
 */
export function StatsPanel({
  showSalesBreakdown = true,
  showRangePicker = false,
}: { showSalesBreakdown?: boolean; showRangePicker?: boolean } = {}) {
  const { committed } = useManagementFilters();
  const [preset, setPreset] = useState<RangePreset>('today');

  // With the picker on, the panel drives its own from/to from the preset
  // and keeps only the shared branch scope; otherwise it follows the
  // page-level date filter exactly as before.
  const params = useMemo<FilterParams>(() => {
    if (!showRangePicker) return committed;
    const { from, to } = presetRange(preset);
    const p: FilterParams = { from, to };
    if (committed.branches?.length) p.branches = committed.branches;
    return p;
  }, [showRangePicker, preset, committed]);

  const q = useQuery({
    queryKey: ['md', 'overview', params],
    queryFn: () => mdApi.overview(params),
    placeholderData: keepPreviousData,
  });

  const stats = q.data?.stats;

  return (
    <MdPanel
      title="Stats"
      subtitle={<span className="font-medium">{periodLabel(params.from, params.to)}</span>}
      inlineSubtitle
      actions={
        showRangePicker ? (
          <RangeSelect value={preset} onChange={setPreset} />
        ) : undefined
      }
    >
      <div className="grid grid-cols-2 gap-2">
        <Tile
          label="Sales"
          prefix="PKR"
          value={stats ? formatNumber(Math.round(stats.sales ?? 0)) : '—'}
          delta={stats?.deltas?.sales_pct ?? null}
          loading={q.isLoading}
          tone="emerald"
          icon={Wallet}
        />
        <Tile
          label="Revenue"
          prefix="PKR"
          value={stats ? formatNumber(Math.round(stats.revenue ?? 0)) : '—'}
          delta={stats?.deltas?.revenue_pct ?? null}
          loading={q.isLoading}
          tone="indigo"
          icon={TrendingUp}
        />
        <Tile
          label="Consultations"
          value={stats ? formatNumber(stats.consultations_arrived ?? 0) : '0'}
          secondary={stats ? arrivalSecondary(stats.consultations_arrived, stats.consultations_total) : null}
          delta={stats?.deltas?.consultations_arrived_pct ?? null}
          loading={q.isLoading}
          tone="sky"
          icon={Stethoscope}
        />
        <Tile
          label="Treatments"
          value={stats ? formatNumber(stats.treatments_arrived ?? 0) : '0'}
          secondary={stats ? arrivalSecondary(stats.treatments_arrived, stats.treatments_total) : null}
          delta={stats?.deltas?.treatments_arrived_pct ?? null}
          loading={q.isLoading}
          tone="violet"
          icon={Activity}
        />
      </div>

      {/* The breakdown keeps its own sub-heading — the tiles above don't
          need one (the panel title "Stats" already labels them). The
          section auto-swaps between Sales-by-Centre and Sales-by-Practitioner
          by scope; opt out entirely via `showSalesBreakdown`. */}
      {showSalesBreakdown && (
        <div className="mt-3">
          <SalesByCentreSection />
        </div>
      )}
    </MdPanel>
  );
}

/**
 * Compact preset dropdown rendered in the Stats panel header. Native
 * `<select>` styled to match the FDM branch picker so the two controls
 * read as a pair.
 */
function RangeSelect({
  value,
  onChange,
}: {
  value: RangePreset;
  onChange: (next: RangePreset) => void;
}) {
  return (
    <>
      <label htmlFor="stats-range" className="sr-only">
        Date range
      </label>
      <select
        id="stats-range"
        value={value}
        onChange={(e) => onChange(e.target.value as RangePreset)}
        className={cn(
          'rounded-md border border-hairline bg-elevated px-2 py-1 text-[12px] font-medium text-slate-900',
          'focus:outline-none focus:ring-2 focus:ring-emerald-500/40',
        )}
      >
        {RANGE_PRESETS.map((r) => (
          <option key={r.value} value={r.value}>
            {r.label}
          </option>
        ))}
      </select>
    </>
  );
}

type Tone = 'emerald' | 'indigo' | 'sky' | 'violet';

// Tiles share a neutral slate surface; only the 2px left accent and a
// small inline icon in the label row carry color. Icon stays at label
// size so it never competes with the headline number.
const TONES: Record<Tone, { accent: string; icon: string }> = {
  emerald: { accent: 'border-l-emerald-500', icon: 'text-emerald-600' },
  indigo: { accent: 'border-l-indigo-500', icon: 'text-indigo-600' },
  sky: { accent: 'border-l-sky-500', icon: 'text-sky-600' },
  violet: { accent: 'border-l-violet-500', icon: 'text-violet-600' },
};

function Tile({
  label,
  value,
  prefix,
  secondary,
  delta,
  loading,
  tone,
  icon: Icon,
}: {
  label: string;
  value: string;
  prefix?: string;
  secondary?: React.ReactNode;
  delta?: number | null;
  loading: boolean;
  tone: Tone;
  icon: LucideIcon;
}) {
  const t = TONES[tone];
  return (
    <div
      className={cn(
        'rounded-md border-l-2 bg-slate-50/80 px-3 py-2.5 transition-colors hover:bg-slate-50',
        t.accent,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
            <Icon aria-hidden className={cn('size-3.5', t.icon)} strokeWidth={2} />
            <span>{label}</span>
          </div>
          {loading ? (
            <Skeleton className="mt-1 h-5 w-28" />
          ) : (
            <div className="mt-0.5 flex items-baseline gap-1 leading-tight text-slate-900">
              {prefix && (
                <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
                  {prefix}
                </span>
              )}
              <span className="text-[17px] font-semibold tracking-tight tabular-nums">{value}</span>
              {secondary}
            </div>
          )}
        </div>
        {!loading && delta !== undefined && <DeltaChip pct={delta} />}
      </div>
    </div>
  );
}

/**
 * Prior-period delta chip. Up = emerald, down = rose, flat / no baseline
 * = slate. Placed in the tile's top-right, never clipping behind the
 * watermark icon because it sits above it in the same flex row.
 */
function DeltaChip({ pct }: { pct: number | null }) {
  if (pct === null || pct === undefined) {
    return (
      <span
        title="No prior-period baseline"
        className="inline-flex items-center gap-0.5 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-400"
      >
        <Minus className="size-2.5" />
        n/a
      </span>
    );
  }
  const up = pct > 0;
  const flat = Math.abs(pct) < 0.1;
  const tone = flat
    ? 'bg-slate-100 text-slate-500'
    : up
    ? 'bg-emerald-50 text-emerald-700'
    : 'bg-rose-50 text-rose-700';
  const Glyph = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      title="vs same window, 1 month earlier"
      className={cn(
        'inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums',
        tone,
      )}
    >
      <Glyph className="size-2.5" />
      {up && !flat ? '+' : ''}
      {pct.toFixed(1)}%
    </span>
  );
}

function formatNumber(n: number): string {
  return n.toLocaleString();
}

/**
 * For the consultation / treatment tiles: the primary number is the
 * arrived count (what actually happened); the quieter secondary is
 * "/ booked · arrival%" so the ratio stays one glance away without
 * dominating the tile.
 */
function arrivalSecondary(arrived: number | null | undefined, total: number | null | undefined): React.ReactNode {
  const t = total ?? 0;
  const a = arrived ?? 0;
  if (t === 0) return null;
  const pct = (a / t) * 100;
  return (
    <span className="text-[11px] font-normal text-slate-400">
      / {t.toLocaleString()} · {pct.toFixed(0)}%
    </span>
  );
}

