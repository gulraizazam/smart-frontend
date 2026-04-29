import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { mdPercent, periodLabel } from '@/lib/management-dashboard/format';
import { useSingleBranchScope } from '@/lib/management-dashboard/use-single-branch-scope';
import type {
  UtilizationRow,
  UtilizationTrendPoint,
} from '@/lib/management-dashboard/types';
import { MdEmpty, MdPanel } from '../shared/panel';
import { ViewToggle } from '../shared/view-toggle';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';

type View = 'list' | 'trend';

/**
 * Practitioner Utilization — service time delivered as a share of rota-
 * available time, with a consult/treatment mix pill and a per-doctor
 * daily trend sparkline.
 *
 * Layout, top to bottom per row:
 *   1) name + health dot  ·  util %  (big, health-coloured)
 *   2) sparkline (one bar per day in window, height=daily util, colour=band)
 *      alongside a tiny mix strip showing consult:treatment ratio
 *   3) compact "busy / available" hours summary on the right edge
 *
 * Missing rota days show as faint grey bars so weekly cadence stays
 * readable. Mix strip hides when both halves are zero (no arrived work).
 */
export function UtilizationPanel() {
  const { committed, state } = useManagementFilters();
  const [view, setView] = useState<View>('list');

  // Drop the `enabled: view === 'list'` gate — loading both views'
  // data in parallel makes toggling between tabs instantaneous, and
  // placeholderData keeps the last payload visible through any filter
  // refetch so the panel never collapses to an empty skeleton.
  const q = useQuery({
    queryKey: ['md', 'utilization', committed],
    queryFn: () => mdApi.utilization(committed),
    placeholderData: keepPreviousData,
  });

  const rows = q.data?.rows ?? [];
  const totals = q.data?.totals;

  // Sort by util% desc, nulls last. No toggle — a single canonical order
  // keeps the panel skimmable; busy/available are both shown per row
  // already via the sparkline and trailing hours label.
  const sorted = useMemo(
    () => rows.slice().sort((a, b) => numericDesc(a.util_pct, b.util_pct)),
    [rows],
  );

  return (
    <MdPanel
      title="Resource Utilization"
      actions={
        <div className="flex items-center gap-2">
          <ViewToggle<View>
            value={view}
            onChange={setView}
            options={[
              { value: 'list', label: 'By Practitioner' },
              { value: 'trend', label: 'Trend' },
            ]}
            ariaLabel="Utilization view"
          />
          {view === 'list' && (
            <span className="text-[12px] font-medium text-fg-subtle">
              {periodLabel(state.from, state.to)}
            </span>
          )}
        </div>
      }
    >
      {/* min-h-[480px] anchors the panel body so neither view nor the
          loading skeleton can shrink the panel — prevents the "wink/
          jump" when swapping views or re-fetching after a filter
          change. The list's own scroll cap is <= this so they nest
          cleanly. */}
      <div className="min-h-[480px]">
      {view === 'trend' ? (
        <TrendView />
      ) : q.isLoading ? (
        // Skeleton mirrors the real row shape exactly — same 2-column
        // grid, same skeleton sizes in each cell — so the loading-to-
        // loaded transition doesn't reflow. The `-mt-2` pulls the list
        // closer to the header divider, matching the populated frame.
        <div className="-mt-3">
          <ul className="divide-y divide-hairline/25">
            {Array.from({ length: 8 }).map((_, i) => (
              <li
                key={i}
                className="grid grid-cols-[minmax(0,1fr)_5rem] items-center gap-3 py-1.5"
              >
                <div className="min-w-0">
                  <Skeleton className="h-3 w-2/5" />
                  <Skeleton className="mt-1.5 h-4 w-full" />
                </div>
                <div className="flex flex-col items-end gap-1">
                  <Skeleton className="h-3 w-10" />
                  <Skeleton className="h-2.5 w-14" />
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-2 space-y-1 border-t border-hairline/60 pt-2">
            <Skeleton className="h-3 w-2/3" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        </div>
      ) : q.isError ? (
        <MdEmpty>Utilization data unavailable</MdEmpty>
      ) : sorted.length === 0 ? (
        <MdEmpty>No practitioners with rota in this window</MdEmpty>
      ) : (
        // `-mt-2` compresses the stock MdPanel pt-4 so the list hugs the
        // title divider (the first row's py-1.5 still keeps the name
        // from touching the border).
        <div className="-mt-3 flex flex-col">
          {/* Scroll inside a capped viewport so the panel doesn't stretch
              the whole Overview when there are 50+ practitioners. */}
          <div className="max-h-[480px] overflow-y-auto pr-1">
            <ul className="divide-y divide-hairline/25">
              {sorted.map((r) => (
                <Row key={r.resource_id} row={r} />
              ))}
            </ul>
          </div>
          <UtilizationFooter rows={sorted} totals={totals} />
        </div>
      )}
      </div>
    </MdPanel>
  );
}

/**
 * Footer — two stacked lines, same visual weight as BranchFeedbackPanel's
 * footer strip (mt-2 · hairline top border · pt-2 · 11.5px subtle text).
 *
 * Line 1 (pool summary): "Pool avg X% · Yh of Zh". Previously lived in
 * the subtitle; moved here so the header is just the title + date range.
 *
 * Line 2 (pool shape): "N practitioners · X green · Y amber · Z red" —
 * colour-coded so the band distribution reads at a glance.
 */
function UtilizationFooter({
  rows,
  totals,
}: {
  rows: UtilizationRow[];
  totals: { util_pct: number | null; busy_minutes: number; available_minutes: number } | undefined;
}) {
  // Split into "on-rota" (had ≥1 minute scheduled in window) and
  // "off-rota" (zero scheduled — PTO / no shifts). Bands only apply
  // to on-rota practitioners; surfacing the off count here means the
  // numbers reconcile (G + A + R + off = total) instead of looking
  // broken when most of the roster is off in the window.
  const { green, amber, red, onRota, offRota } = useMemo(() => {
    let g = 0;
    let a = 0;
    let r = 0;
    let on = 0;
    let off = 0;
    for (const row of rows) {
      if (row.available_minutes <= 0) {
        off++;
        continue;
      }
      on++;
      if (row.health === 'green') g++;
      else if (row.health === 'amber') a++;
      else if (row.health === 'red') r++;
    }
    return { green: g, amber: a, red: r, onRota: on, offRota: off };
  }, [rows]);

  return (
    <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-hairline/60 pt-2 text-[11.5px] text-fg-subtle">
      {totals && totals.util_pct !== null && (
        <span>
          <span>Pool avg </span>
          <span className="font-semibold text-fg">{mdPercent(totals.util_pct)}</span>
          <span> · </span>
          <span className="font-semibold text-fg">{formatHoursCompact(totals.busy_minutes)}</span>
          <span> of </span>
          <span className="font-semibold text-fg">{formatHoursCompact(totals.available_minutes)}</span>
        </span>
      )}
      <span title="Bands apply to on-rota practitioners (≥1 scheduled minute in window). Off-rota = no shifts in window.">
        <span className="font-semibold text-fg">{rows.length}</span>
        <span> practitioner{rows.length === 1 ? '' : 's'}</span>
        {onRota > 0 && (
          <>
            <span> · </span>
            <span className="font-semibold text-emerald-600">{green}</span>
            <span> green · </span>
            <span className="font-semibold text-amber-600">{amber}</span>
            <span> amber · </span>
            <span className="font-semibold text-rose-600">{red}</span>
            <span> red</span>
          </>
        )}
        {offRota > 0 && (
          <>
            <span> · </span>
            <span className="font-semibold text-slate-500">{offRota}</span>
            <span> off-rota</span>
          </>
        )}
      </span>
    </div>
  );
}

function Row({ row }: { row: UtilizationRow }) {
  const consult = row.mix.consult_minutes;
  const treatment = row.mix.treatment_minutes;
  const mixTotal = consult + treatment;
  const consultShare = mixTotal > 0 ? Math.round((consult / mixTotal) * 100) : 0;
  // Utilization already combines consult + treatment, so the mix
  // doesn't need its own bar. We surface the split as: (1) a compact
  // "C/T" caption below the % on the right, (2) a `title` on the
  // hours line, (3) the per-day sparkline tooltip. One row, one bar.
  const hoursTitle =
    mixTotal > 0
      ? `Busy ${formatHoursCompact(row.busy_minutes)} of ${formatHoursCompact(row.available_minutes)} available · Consult ${formatHoursCompact(consult)} (${consultShare}%) · Treatment ${formatHoursCompact(treatment)} (${100 - consultShare}%)`
      : `Busy ${formatHoursCompact(row.busy_minutes)} of ${formatHoursCompact(row.available_minutes)} available`;

  return (
    <li className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-center gap-3 py-1.5">
      {/* Left column: name row above, sparkline below. */}
      <div className="min-w-0">
        <div className="flex items-baseline gap-1.5">
          <HealthDot health={row.health} />
          <span
            className="truncate text-[12px] font-medium text-slate-800"
            title={row.resource_name}
          >
            {row.resource_name}
          </span>
        </div>
        <Sparkline daily={row.daily} />
      </div>
      {/* Right column: util% + hours, with the consult/treatment split
          as a compact caption so the mix info stays discoverable
          without adding a second bar to the row. */}
      <div className="flex flex-col items-end leading-[1.1]" title={hoursTitle}>
        <span
          className={cn(
            'text-[13px] font-semibold tabular-nums',
            row.util_pct === null ? 'text-slate-400' : utilColorClass(row.health),
          )}
        >
          {mdPercent(row.util_pct, 0)}
        </span>
        <span className="mt-0.5 text-[10px] tabular-nums text-slate-400">
          {formatHoursCompact(row.busy_minutes)} / {formatHoursCompact(row.available_minutes)}
        </span>
        {mixTotal > 0 && (
          <span className="mt-0.5 text-[9.5px] tabular-nums text-slate-400">
            <span className="text-indigo-500/80">{consultShare}%</span>
            <span> C · </span>
            <span className="text-slate-600">{100 - consultShare}%</span>
            <span> T</span>
          </span>
        )}
      </div>
    </li>
  );
}

function HealthDot({ health }: { health: UtilizationRow['health'] }) {
  const color =
    health === 'green'
      ? 'bg-emerald-500'
      : health === 'amber'
        ? 'bg-amber-500'
        : health === 'red'
          ? 'bg-rose-500'
          : 'bg-slate-300';
  return (
    <span
      className={cn('inline-block size-1.5 flex-none translate-y-[-1px] rounded-full', color)}
      aria-label={health ? `Health: ${health}` : undefined}
    />
  );
}

/**
 * One thin bar per day in the window. Fill height is the day's util %
 * (capped at 100% for visual scale, real value still drives colour).
 * Days with zero available (off/closure) render as muted ticks so the
 * weekly cadence stays legible instead of reading as a gap.
 *
 * Hovering any cell shows a floating pill with the full date, day name,
 * util %, and busy / available hours — a lot richer than the native
 * browser `title` tooltip, with no delay. The hit-area wraps the cell
 * with horizontal padding so the 5px-wide bars are still easy to land.
 */
function Sparkline({ daily }: { daily: UtilizationRow['daily'] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (daily.length === 0) return <div className="mt-1 h-4" />;

  const hovered = hoverIdx !== null ? daily[hoverIdx] : null;
  const hoverPos = hoverIdx !== null ? (hoverIdx + 0.5) / daily.length : 0;

  return (
    <div className="relative mt-1" role="img" aria-label="Daily utilization trend">
      {hovered && (
        <SparklineTip cell={hovered} anchorFraction={hoverPos} />
      )}
      <div
        className="flex h-4 items-end gap-px"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {daily.map((d, i) => {
          const isOff = d.a === 0;
          const pct = d.u ?? 0;
          const heightPct = Math.max(6, Math.min(100, pct));
          const bg = isOff
            ? 'bg-slate-200'
            : pct > 60
              ? 'bg-emerald-500'
              : pct >= 40
                ? 'bg-amber-500'
                : 'bg-rose-400';
          return (
            // Wrapper is the hit area — adds a tiny padding column so the
            // bars gain ~4px of hoverable width without overlapping neighbours.
            <button
              key={d.d}
              type="button"
              onMouseEnter={() => setHoverIdx(i)}
              onFocus={() => setHoverIdx(i)}
              onBlur={() => setHoverIdx(null)}
              className="group flex h-full flex-1 cursor-default items-end bg-transparent p-0 outline-none"
              aria-label={formatSparkTip(d)}
            >
              <span
                className={cn(
                  'w-full rounded-sm transition-[opacity] group-hover:opacity-80',
                  bg,
                )}
                style={{ height: isOff ? '2px' : `${heightPct}%` }}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Floating info pill anchored above the hovered bar. Uses absolute
 * positioning with a percent-based `left` to track whichever cell is
 * hovered, and `translate-x-[-50%]` to centre under the cursor. Edge
 * cells can overflow the row visually — that's acceptable at this
 * scale, and avoiding a portal keeps the render cheap inside a list
 * of 50+ sparklines.
 */
function SparklineTip({
  cell,
  anchorFraction,
}: {
  cell: UtilizationRow['daily'][number];
  anchorFraction: number;
}) {
  const isOff = cell.a === 0;
  const pct = cell.u;
  const color =
    pct === null
      ? 'text-slate-400'
      : pct > 60
        ? 'text-emerald-600'
        : pct >= 40
          ? 'text-amber-600'
          : 'text-rose-600';
  return (
    <div
      className="pointer-events-none absolute -top-[34px] z-20 whitespace-nowrap rounded-md border border-hairline bg-elevated px-2 py-1 text-[10.5px] leading-tight shadow-[0_4px_12px_rgb(15_23_42/0.1)]"
      style={{ left: `${anchorFraction * 100}%`, transform: 'translateX(-50%)' }}
      role="tooltip"
    >
      <div className="font-medium text-slate-700">
        {formatTipDate(cell.d)}
      </div>
      {isOff ? (
        <div className="mt-0.5 text-slate-400">Off / closure</div>
      ) : (
        <div className="mt-0.5 flex items-baseline gap-2 tabular-nums">
          <span className={cn('font-semibold', color)}>
            {pct === null ? '—' : `${pct.toFixed(0)}%`}
          </span>
          <span className="text-slate-400">
            {formatHoursCompact(cell.b)} / {formatHoursCompact(cell.a)}
          </span>
        </div>
      )}
    </div>
  );
}

/** "Mon · 7 Mar" — day-of-week + compact date for the hover pill. */
function formatTipDate(iso: string): string {
  const d = new Date(iso);
  const dow = d.toLocaleDateString('en-US', { weekday: 'short' });
  const dm = d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
  return `${dow} · ${dm}`;
}

/** Plain-text version of the tip, reused for aria-label on the button. */
function formatSparkTip(cell: UtilizationRow['daily'][number]): string {
  const date = formatTipDate(cell.d);
  if (cell.a === 0) return `${date}: off`;
  const pct = cell.u === null ? '—' : `${cell.u.toFixed(0)}%`;
  return `${date}: ${pct} · ${formatHoursCompact(cell.b)} of ${formatHoursCompact(cell.a)}`;
}

/**
 * Horizontal two-colour strip: consult share (indigo) vs treatment share
 * (slate-700). Tooltip shows both minute totals and percentages. Kept
 * very thin (3px) so it reads as a quantitative marker next to the
 * sparkline rather than a second chart.
 */
function utilColorClass(health: UtilizationRow['health']): string {
  if (health === 'green') return 'text-emerald-600';
  if (health === 'amber') return 'text-amber-600';
  if (health === 'red') return 'text-rose-600';
  return 'text-slate-900';
}

/**
 * "7.5h" or "45m" — compact form tuned for tight right columns and
 * tooltips. Zero renders as "0h" so the slot never reads blank.
 */
function formatHoursCompact(mins: number): string {
  if (!mins || mins <= 0) return '0h';
  if (mins < 60) return `${Math.round(mins)}m`;
  const h = mins / 60;
  if (h >= 10) return `${Math.round(h)}h`;
  return `${h.toFixed(1).replace(/\.0$/, '')}h`;
}

function numericDesc(a: number | null | undefined, b: number | null | undefined) {
  const an = a === null || a === undefined ? -Infinity : a;
  const bn = b === null || b === undefined ? -Infinity : b;
  return bn - an;
}

/* ================================================================
 *  Trend view — same panel, different content. Pool utilization
 *  month-over-month across a trailing window (independent of the
 *  top-bar date filter, since this is a fixed-horizon historical view).
 *
 *  Design notes (researched against Stripe / Linear / Pabau Insights
 *  trend-chart patterns):
 *    — Hero strip at top: latest-completed-month value + MoM delta +
 *      window average + peak month. Puts the headline numbers in one
 *      glance before any chart reading is needed.
 *    — Single-accent bar colour. Band colours (red/amber/green) for
 *      every bar made the whole chart read as "problem"; moving the
 *      status signalling to background zone stripes frees the bars to
 *      show trend shape instead.
 *    — Health zone background (rose / amber / emerald at very low
 *      opacity) shows *where* the pool is sitting without adding
 *      visual weight.
 *    — Average reference line across the chart for quick comparison.
 *    — Adaptive Y-axis ceiling so the bars actually fill the frame.
 *    — Current month: pattern-filled softer bar + "(partial)" label.
 *    — Segmented toggle for 6/12 months instead of a dropdown.
 * ================================================================ */

const TREND_CURRENT_COLOR = '#c7d2fe'; // indigo-200 — partial-month fill

const TREND_MONTHS = 6;

function TrendView() {
  const { singleBranchId } = useSingleBranchScope();

  // Multi-branch scope keeps the existing per-branch trend. Single-
  // branch (FDM) auto-swaps to the per-doctor variant — same grid
  // rendering, doctors as rows, branch totals in the pool footer.
  const qBranch = useQuery({
    enabled: singleBranchId === null,
    queryKey: ['md', 'utilization-trend-by-branch', TREND_MONTHS],
    queryFn: () => mdApi.utilizationTrendByBranch(TREND_MONTHS),
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  });

  const qDoctor = useQuery({
    enabled: singleBranchId !== null,
    queryKey: ['md', 'branch-doctor-utilization-trend', singleBranchId, TREND_MONTHS],
    queryFn: () =>
      mdApi.branchDoctorUtilizationTrend(singleBranchId as number, TREND_MONTHS),
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  });

  if (singleBranchId !== null) {
    const data = qDoctor.data;
    // Reshape doctors into the same `BranchSeriesRow` contract so the
    // existing grid renders without forking. branch_id holds doctor_id;
    // the only consumer that needs to disambiguate is the row label.
    const rows: BranchSeriesRow[] = (data?.rows ?? []).map((r) => ({
      branch_id: r.doctor_id,
      branch_name: r.doctor_name,
      series: r.series,
      totals: r.totals,
    }));
    const poolName = data?.branch_name ?? 'Branch avg';
    return (
      <div className="-mt-3 flex flex-col">
        <BranchTrendGrid
          months={TREND_MONTHS}
          branches={rows}
          isLoading={qDoctor.isLoading}
          isError={qDoctor.isError}
          rowLabel="Doctor"
          poolOverride={
            data?.branch_pool
              ? {
                  branch_id: 0,
                  branch_name: poolName,
                  series: data.branch_pool.series,
                  totals: data.branch_pool.totals,
                }
              : null
          }
        />
      </div>
    );
  }

  return (
    <div className="-mt-3 flex flex-col">
      <BranchTrendGrid
        months={TREND_MONTHS}
        branches={qBranch.data?.branches ?? []}
        isLoading={qBranch.isLoading}
        isError={qBranch.isError}
        rowLabel="Branch"
        poolOverride={null}
      />
    </div>
  );
}

type ChartRow = UtilizationTrendPoint & {
  is_current: boolean;
  is_peak: boolean;
  pct_display: number;
  /**
   * Height for the neutral placeholder rendered when util_pct is null
   * but some activity happened (busy minutes attributed to the branch
   * even though no availability share landed there). A faint 4% bar
   * tells the reader "this month isn't a data gap" without pretending
   * to show a meaningful ratio.
   */
  placeholder_display: number;
};

/**
 * Compact one-line tooltip — designed to be small enough to sit next to
 * the cursor without ever blocking the data the user is moving toward.
 * `pointer-events-none` on the wrapper means the mouse glides straight
 * through; Recharts' own offset positions it to the bottom-right of
 * the cursor by default. All info fits in a single line: month · util%
 * · busy/available — no stacked rows, no minimum width.
 */
function TrendTooltip({ row }: { row: ChartRow }) {
  const isAttrAnomaly
    = row.util_pct === null && row.busy_minutes > 0 && row.available_minutes === 0;
  return (
    <div className="pointer-events-none whitespace-nowrap rounded border border-hairline/70 bg-elevated/95 px-1.5 py-1 text-[10.5px] leading-tight tabular-nums shadow-[0_2px_6px_rgb(15_23_42/0.08)] backdrop-blur">
      <span className="font-semibold text-slate-700">{row.month_label}</span>
      <span className="mx-1 text-slate-300">·</span>
      <span
        className={cn(
          'font-semibold',
          row.util_pct === null ? 'text-slate-400' : bandTextClass(row.util_pct),
        )}
      >
        {row.util_pct === null ? '—' : `${row.util_pct.toFixed(0)}%`}
      </span>
      <span className="mx-1 text-slate-300">·</span>
      <span className="text-slate-500">
        {formatHoursCompact(row.busy_minutes)}/{formatHoursCompact(row.available_minutes)}
      </span>
      {isAttrAnomaly && (
        <>
          <span className="mx-1 text-slate-300">·</span>
          <span className="text-slate-400" title="Rota share was attributed elsewhere this month">
            no rota share
          </span>
        </>
      )}
      {!isAttrAnomaly && (row.is_current || row.is_peak) && (
        <>
          <span className="mx-1 text-slate-300">·</span>
          <span className={row.is_current ? 'text-indigo-500' : 'text-indigo-700'}>
            {row.is_current ? 'in progress' : 'peak'}
          </span>
        </>
      )}
    </div>
  );
}

function bandTextClass(pct: number): string {
  if (pct > 60) return 'text-emerald-600';
  if (pct >= 40) return 'text-amber-600';
  return 'text-rose-600';
}

/**
 * Bar fill for a util % — same health bands the practitioner list uses
 * (green >60, amber 40–60, red <40), plus a muted slate for null /
 * zero-available months so "no data" reads differently from "low data".
 */
function bandFill(pct: number | null): string {
  if (pct === null) return '#e2e8f0'; // slate-200 — no data
  if (pct > 60) return '#10b981'; // emerald-500
  if (pct >= 40) return '#f59e0b'; // amber-500
  return '#fb7185'; // rose-400 — a touch lighter than rose-500 so the small bars don't over-shout
}

function BandSwatch({
  color,
  label,
  hashed,
}: {
  color: string;
  label: string;
  hashed?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-1">
      <span
        className={cn(
          'inline-block h-2 w-3 rounded-sm',
          color,
          hashed && 'ring-1 ring-inset ring-indigo-300',
        )}
      />
      <span>{label}</span>
    </span>
  );
}

/* ================================================================
 *  By-Branch small-multiples grid.
 *
 *  Shows one miniature bar chart per branch arranged in a responsive
 *  grid. Every mini-chart shares the same Y-axis scale (set to the
 *  global max across all branches, so side-by-side bars are directly
 *  comparable). Each card carries:
 *    — branch name + window util %  (with health tone)
 *    — MoM delta chip  (completed month vs previous)
 *    — 6/12 tiny month bars, peak highlighted, current hashed
 *    — x-axis label on only the first bar of each card to keep height low
 *
 *  The grid is sorted desc by window utilization so the busiest
 *  branches sit top-left — the natural "reading order" for a dashboard.
 * ================================================================ */

type BranchSeriesRow = {
  branch_id: number;
  branch_name: string;
  series: UtilizationTrendPoint[];
  totals: { available_minutes: number; busy_minutes: number; util_pct: number | null };
};

function BranchTrendGrid({
  months,
  branches,
  isLoading,
  isError,
  rowLabel = 'Branch',
  poolOverride = null,
}: {
  months: number;
  branches: BranchSeriesRow[];
  isLoading: boolean;
  isError: boolean;
  rowLabel?: 'Branch' | 'Doctor';
  /**
   * In single-branch (per-doctor) mode the pool row should show the
   * branch's own monthly totals, not the sum of doctor rows (which
   * would inflate when a doctor is rostered across multiple branches
   * during the window). Pass the branch_pool here to short-circuit
   * the per-row sum below.
   */
  poolOverride?: BranchSeriesRow | null;
}) {
  // Pool totals = sum across branches per month. Keeps pool numbers
  // consistent with what the branch rows above sum to, so the pool row
  // visibly reconciles with its constituents.
  const poolBranch = useMemo<BranchSeriesRow | null>(() => {
    if (poolOverride) return poolOverride;
    if (branches.length === 0) return null;
    const monthKeys = branches[0].series.map((p) => p.month);
    const labelByKey = Object.fromEntries(
      branches[0].series.map((p) => [p.month, p.month_label]),
    );
    const byMonth: Record<string, { a: number; b: number }> = {};
    for (const key of monthKeys) byMonth[key] = { a: 0, b: 0 };
    for (const b of branches) {
      for (const p of b.series) {
        if (byMonth[p.month]) {
          byMonth[p.month].a += p.available_minutes;
          byMonth[p.month].b += p.busy_minutes;
        }
      }
    }
    const series: UtilizationTrendPoint[] = monthKeys.map((key) => {
      const { a, b } = byMonth[key];
      return {
        month: key,
        month_label: labelByKey[key] ?? key,
        available_minutes: a,
        busy_minutes: b,
        util_pct: a > 0 ? Math.round((b / a) * 1000) / 10 : null,
      };
    });
    const totalA = series.reduce((s, p) => s + p.available_minutes, 0);
    const totalB = series.reduce((s, p) => s + p.busy_minutes, 0);
    return {
      branch_id: 0,
      branch_name: 'Pool (all branches)',
      series,
      totals: {
        available_minutes: totalA,
        busy_minutes: totalB,
        util_pct: totalA > 0 ? Math.round((totalB / totalA) * 1000) / 10 : null,
      },
    };
  }, [branches, poolOverride]);

  // Shared scale — include the pool row so the pool sparkline bars are
  // on the same axis as the branches'. Pool totals tend to dominate so
  // its max pulls the ceiling up, which is what we want.
  const globalYMax = useMemo(() => {
    if (branches.length === 0) return 100;
    let maxVal = 0;
    for (const b of branches) {
      for (const p of b.series) {
        if (p.util_pct !== null && p.util_pct > maxVal) maxVal = p.util_pct;
      }
    }
    if (poolBranch) {
      for (const p of poolBranch.series) {
        if (p.util_pct !== null && p.util_pct > maxVal) maxVal = p.util_pct;
      }
    }
    return Math.min(100, Math.max(50, Math.ceil((maxVal + 8) / 10) * 10));
  }, [branches, poolBranch]);

  if (isLoading) {
    return (
      <div className="mt-1 space-y-1.5">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-9 w-full" />
        ))}
      </div>
    );
  }
  if (isError) {
    return <MdEmpty>{rowLabel === 'Doctor' ? 'Doctor trend' : 'Branch trend'} unavailable</MdEmpty>;
  }
  if (branches.length === 0) {
    return <MdEmpty>No {rowLabel === 'Doctor' ? 'doctors' : 'branches'} in this window</MdEmpty>;
  }

  return (
    <div className="mt-1 flex flex-col">
      {/* Legend — tells the reader what each bar colour means before
          they start scanning. Tiny swatches, single line. */}
      <div className="flex items-center gap-2 pb-1 text-[10px] text-slate-500">
        <span className="uppercase tracking-[0.06em] text-slate-400">Legend</span>
        <BandSwatch color="bg-emerald-500" label=">60%" />
        <BandSwatch color="bg-amber-500" label="40–60%" />
        <BandSwatch color="bg-rose-400" label="<40%" />
        <BandSwatch color="bg-indigo-200" label="in progress" hashed />
      </div>

      {/* Column header — each value now sits in its own column so the
          header labels align directly above the numbers. */}
      <div className="grid grid-cols-[1.25rem_minmax(0,1fr)_minmax(0,1fr)_3rem_3.5rem] items-center gap-3 border-b border-hairline/50 pb-0.5 pt-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-400">
        <span>#</span>
        <span>{rowLabel}</span>
        <span>{months}-month trend</span>
        <span
          className="text-right"
          title={`Utilization across the last ${months} months — busy ÷ rostered`}
        >
          {months}M
        </span>
        <span
          className="text-right"
          title="MoM — most recent completed month vs previous (percentage points)"
        >
          ΔMoM
        </span>
      </div>

      {/* Scrollable branch list — cap matches the By-Practitioner panel
          so the two tabs occupy the same vertical footprint. */}
      <div className="max-h-[440px] overflow-y-auto pr-1">
        <ul className="divide-y divide-hairline/25">
          {branches.map((b, i) => (
            <BranchRow
              key={b.branch_id}
              branch={b}
              rank={i + 1}
              yMax={globalYMax}
            />
          ))}
        </ul>
      </div>

      {/* Pool summary — pinned outside the scroll area so the totals row
          stays visible while the caller scrolls through branches. */}
      {poolBranch && (
        <div className="mt-1 border-t-2 border-hairline/70">
          <BranchRow branch={poolBranch} rank={0} yMax={globalYMax} isPool />
        </div>
      )}
    </div>
  );
}

function BranchRow({
  branch,
  rank,
  yMax,
  isPool = false,
}: {
  branch: BranchSeriesRow;
  rank: number;
  yMax: number;
  /** Render in "totals row" style — bold name, emphasised util, Σ glyph in place of rank. */
  isPool?: boolean;
}) {
  const todayMonth = new Date().toISOString().slice(0, 7);
  const completed = branch.series.filter((p) => p.month !== todayMonth);
  const latest = completed.length > 0 ? completed[completed.length - 1] : null;
  const previous = completed.length > 1 ? completed[completed.length - 2] : null;
  const peakMonth = completed.reduce<UtilizationTrendPoint | null>((max, p) => {
    if (p.util_pct === null) return max;
    if (max === null || max.util_pct === null) return p;
    return p.util_pct > max.util_pct ? p : max;
  }, null);

  const rows: ChartRow[] = branch.series.map((p) => {
    // Placeholder stands in when util is null but busy minutes still
    // landed at the branch — prevents the month from looking like a
    // visual gap in the sparkline.
    const shouldPlaceholder
      = p.util_pct === null && p.busy_minutes > 0;
    return {
      ...p,
      is_current: p.month === todayMonth,
      is_peak: peakMonth !== null && p.month === peakMonth.month,
      pct_display: p.util_pct === null ? 0 : Math.min(yMax, Math.max(0, p.util_pct)),
      placeholder_display: shouldPlaceholder ? Math.round(yMax * 0.1) : 0,
    };
  });

  const windowUtil = branch.totals.util_pct;
  const deltaPct
    = latest && previous && latest.util_pct !== null && previous.util_pct !== null
      ? latest.util_pct - previous.util_pct
      : null;

  const shortName
    = branch.branch_name.replace(/^\s*CUTERA\s+/i, '').trim() || branch.branch_name;

  return (
    <li
      className={cn(
        'grid grid-cols-[1.25rem_minmax(0,1fr)_minmax(0,1fr)_3rem_3.5rem] items-center gap-3 py-1',
        isPool && 'bg-slate-50/60 rounded-sm px-1',
      )}
    >
      <span
        className={cn(
          'tabular-nums',
          isPool ? 'text-[12px] font-semibold text-slate-500' : 'text-[10.5px] text-slate-400',
        )}
      >
        {isPool ? 'Σ' : rank}
      </span>
      <span
        className={cn(
          'truncate',
          isPool ? 'text-[12px] font-semibold text-fg' : 'text-[11.5px] font-medium text-slate-800',
        )}
        title={branch.branch_name}
      >
        {shortName}
      </span>
      <div style={{ width: '100%', height: 22 }}>
        <ResponsiveContainer>
          <BarChart data={rows} margin={{ top: 2, right: 2, bottom: 0, left: 0 }} barCategoryGap="22%">
            <defs>
              <pattern
                id={`util-partial-hash-${branch.branch_id}`}
                patternUnits="userSpaceOnUse"
                width="6"
                height="6"
                patternTransform="rotate(45)"
              >
                <rect width="6" height="6" fill={TREND_CURRENT_COLOR} />
                <line x1="0" y1="0" x2="0" y2="6" stroke="#a5b4fc" strokeWidth="2" />
              </pattern>
            </defs>
            <XAxis dataKey="month_label" hide />
            <YAxis type="number" domain={[0, yMax]} hide />
            <Tooltip
              // cursor transparent → no hover highlight masking the bar.
              cursor={{ fill: 'transparent' }}
              // pointer-events none so the mouse never collides with the
              // tooltip on the way to a neighbouring bar. offset pushes
              // it bottom-right of the cursor so it doesn't cover the
              // bar itself.
              wrapperStyle={{ outline: 'none', pointerEvents: 'none', zIndex: 40 }}
              offset={14}
              allowEscapeViewBox={{ x: true, y: true }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const row = payload[0]?.payload as ChartRow | undefined;
                if (!row) return null;
                return <TrendTooltip row={row} />;
              }}
            />
            <Bar dataKey="pct_display" radius={[2, 2, 0, 0]} maxBarSize={14} isAnimationActive={false}>
              {rows.map((r) => (
                <Cell
                  key={r.month}
                  fill={
                    r.is_current
                      ? `url(#util-partial-hash-${branch.branch_id})`
                      : bandFill(r.util_pct)
                  }
                />
              ))}
            </Bar>
            {/* Secondary bar — renders a tiny neutral tick for months
                where util is null but some activity happened (e.g. busy
                minutes arrived at this branch but no rota share was
                attributed here). Otherwise those months read as a
                visual gap, which confuses readers scanning the sparkline. */}
            <Bar
              dataKey="placeholder_display"
              radius={[1, 1, 0, 0]}
              maxBarSize={14}
              isAnimationActive={false}
            >
              {rows.map((r) => (
                <Cell
                  key={`ph-${r.month}`}
                  fill={r.placeholder_display > 0 ? '#cbd5e1' : 'transparent'}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <span
        className={cn(
          'text-right font-semibold tabular-nums',
          isPool ? 'text-[13px]' : 'text-[12px]',
          windowUtil === null ? 'text-slate-400' : bandTextClass(windowUtil),
        )}
        title="Utilization across the full window — total busy minutes ÷ total rostered minutes"
      >
        {windowUtil === null ? '—' : mdPercent(windowUtil, 0)}
      </span>
      <span
        className={cn(
          'text-right font-semibold tabular-nums',
          isPool ? 'text-[12px]' : 'text-[10.5px]',
          deltaPct === null
            ? 'text-slate-300'
            : deltaPct > 0
              ? 'text-emerald-600'
              : deltaPct < 0
                ? 'text-rose-600'
                : 'text-slate-400',
        )}
        title="MoM — most recent completed month vs the previous, in percentage points (pp)"
      >
        {deltaPct === null
          ? '—'
          : `${deltaPct > 0 ? '+' : ''}${deltaPct.toFixed(1)} pp`}
      </span>
    </li>
  );
}
