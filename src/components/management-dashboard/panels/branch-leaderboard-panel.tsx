import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { useSingleBranchScope } from '@/lib/management-dashboard/use-single-branch-scope';
import { mdCurrencyFull, mdPercent, stripBranchPrefix } from '@/lib/management-dashboard/format';
import { MdEmpty } from '../shared/panel';
import { ViewToggle } from '../shared/view-toggle';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';
import type {
  BranchDoctorPerformanceRow,
  BranchRow,
} from '@/lib/management-dashboard/types';

type MetricKey = 'net_revenue' | 'conversion_rate' | 'avg_value';

/**
 * Sales by Centre — the single per-branch economics surface.
 * Consolidates the legacy "Sales by Centre" list (revenue + share bars)
 * with the Branch Leaderboard (multi-metric table). Pill toggle picks
 * which metric drives the ranking; Revenue view additionally renders a
 * share-of-total bar + % so the distribution stays visible alongside
 * the absolute number.
 *
 * The stats panel no longer carries its own "Sales by centre" strip —
 * this panel is the canonical home for that breakdown.
 */
/**
 * Embeddable Sales breakdown content — no outer MdPanel, no title. Used
 * inside other panels (currently the Stats panel) so the leaderboard
 * can sit under the tiles without introducing a second card frame.
 * Carries its own pill toggle and sub-heading so callers just render
 * <SalesByCentreSection /> and everything else is self-contained.
 *
 * Scope-aware (same auto-swap idiom as the at-risk / branch-feedback /
 * utilization / client-retention panels via `useSingleBranchScope`):
 *   - Multi-branch (or none) → "Sales by Centre" ranked branch table.
 *   - Exactly one branch (e.g. the FDM dashboard) → "Sales by
 *     Practitioner": the per-doctor breakdown for that branch, rendered
 *     inline from the SAME `branchDoctorBreakdown` data the per-row hover
 *     card uses. The branch list collapses to one row when scoped to a
 *     single centre, so the doctor breakdown is the meaningful view.
 *
 * Both queries are declared unconditionally and gated with `enabled` so
 * only the in-scope one fetches (no wasted request, no conditional hook).
 */
/**
 * Optional props (2026-08-10):
 *  - `lockedMetric` — when set, the pill toggle is hidden and the section
 *    renders that metric only. Used by CentreWiseSalesPanel /
 *    CentreWiseConversionPanel to split this section into two dedicated
 *    dashboard cards.
 *  - `hideHeader` — hides the inline `<h3>` header + toggle row entirely
 *    (used when a wrapping MdPanel already provides the title).
 */
export function SalesByCentreSection({
  lockedMetric,
  hideHeader = false,
}: {
  lockedMetric?: MetricKey;
  hideHeader?: boolean;
} = {}) {
  const { committed, singleBranchId, isBranchScope } = useSingleBranchScope();
  const [pickedMetric, setPickedMetric] = useState<MetricKey>('net_revenue');
  const metric: MetricKey = lockedMetric ?? pickedMetric;
  const setMetric = lockedMetric ? () => { /* locked */ } : setPickedMetric;

  const branchesQ = useQuery({
    queryKey: ['md', 'branches', committed],
    queryFn: () => mdApi.branches(committed),
    enabled: isBranchScope,
    placeholderData: keepPreviousData,
  });

  // Reuses the hover card's query key, so the inline single-branch view
  // shares the cache with any branch-doctor hover already fetched.
  const doctorsQ = useQuery({
    enabled: !isBranchScope && (singleBranchId ?? 0) > 0,
    queryKey: ['md', 'branch-doctor-breakdown', singleBranchId, committed],
    queryFn: () => mdApi.branchDoctorBreakdown(committed, singleBranchId as number),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

  const rows = branchesQ.data?.rows ?? [];

  // Sort follows the selected pill so the ranking always reflects the
  // current lens. Nulls sink to the bottom (e.g. branches with no
  // bookings can't have a conversion rate).
  const sorted = useMemo(
    () => rows.slice().sort((a, b) => numericDesc(a[metric], b[metric])),
    [rows, metric],
  );

  // Sum of the active metric across all rows — drives the Share %
  // shown next to the bar. For revenue this is the canonical share of
  // total; for conversion/avg it's a relative contribution view so the
  // column reads consistently across pills.
  const metricTotal = useMemo(() => {
    const key = metric;
    return rows.reduce((s, r) => s + (r[key] ?? 0), 0);
  }, [rows, metric]);

  const doctorRows = doctorsQ.data?.rows ?? [];

  return (
    <section>
      {!hideHeader && (
        <header className="mb-2 flex items-baseline justify-between gap-2">
          <h3 className="text-11 font-semibold uppercase tracking-[0.08em] text-fg-subtle">
            {isBranchScope ? 'Sales by Centre' : 'Sales by Practitioner'}
          </h3>
          {!lockedMetric && (
            <ViewToggle<MetricKey>
              value={metric}
              onChange={setMetric}
              options={[
                { value: 'net_revenue', label: 'Sales' },
                { value: 'conversion_rate', label: 'Conversion' },
                { value: 'avg_value', label: 'Avg value' },
              ]}
              ariaLabel={isBranchScope ? 'Per-branch metric' : 'Per-practitioner metric'}
            />
          )}
        </header>
      )}
      {isBranchScope ? (
        branchesQ.isLoading ? (
          <BreakdownSkeleton />
        ) : sorted.length === 0 ? (
          <MdEmpty>No branches in scope</MdEmpty>
        ) : (
          <BranchTable rows={sorted} metric={metric} metricTotal={metricTotal} />
        )
      ) : doctorsQ.isLoading ? (
        <BreakdownSkeleton />
      ) : doctorsQ.isError ? (
        <MdEmpty>Unable to load practitioner breakdown</MdEmpty>
      ) : doctorRows.length === 0 ? (
        <MdEmpty>No practitioner activity in range</MdEmpty>
      ) : (
        <DoctorBreakdownTable rows={doctorRows} metric={metric} fluid />
      )}
    </section>
  );
}

/** Shared loading shimmer for both the branch and practitioner tables. */
function BreakdownSkeleton() {
  return (
    <div className="space-y-1.5">
      {Array.from({ length: 5 }).map((_, i) => (
        <Skeleton key={i} className="h-6 w-full" />
      ))}
    </div>
  );
}


/**
 * Renders the ranked table with column emphasis following the active
 * metric. Column positions stay fixed so the eye doesn't re-orient on
 * every pill toggle — only typography/colour shift.
 */
function BranchTable({
  rows,
  metric,
  metricTotal,
}: {
  rows: BranchRow[];
  metric: MetricKey;
  metricTotal: number;
}) {
  const [hoveredBranchId, setHoveredBranchId] = useState<number | null>(null);

  // Every pill now has the same 6-column layout — the "Share" slot
  // always renders, just with metric-specific semantics:
  //   Revenue    → % of total revenue + bar scaled to top branch
  //   Conversion → blank (rate already self-normalised 0–100) + bar
  //                scaled to top branch's rate
  //   Avg value  → blank + bar scaled to top branch's avg
  // This keeps all three views visually parallel — same column widths,
  // same row height, same scan pattern — so toggling pills doesn't
  // reflow the eye.
  const gridCols = 'grid-cols-[1.25rem_minmax(0,1fr)_5rem_3.5rem_3rem_4.5rem]';

  // Max of the ACTIVE metric — drives the bar's length scale so each
  // view's leader fills the bar fully and the rest trail proportionally.
  const metricMax = useMemo(() => {
    let max = 0;
    for (const r of rows) {
      const v =
        metric === 'net_revenue'
          ? r.net_revenue ?? 0
          : metric === 'conversion_rate'
            ? r.conversion_rate ?? 0
            : r.avg_value ?? 0;
      if (v > max) max = v;
    }
    return max || 1;
  }, [rows, metric]);

  return (
    <div className="relative">
      <div
        className={cn(
          'grid min-w-full gap-1.5 pb-0.5 text-11 font-semibold uppercase tracking-[0.06em] text-fg-subtle',
          gridCols,
        )}
      >
        <span>#</span>
        <span>Branch</span>
        <span className={cn('text-right', metric === 'net_revenue' && 'text-fg-muted')}>
          Sales
        </span>
        <span
          className="text-right"
          title={
            metric === 'net_revenue'
              ? 'Share of total sales'
              : metric === 'conversion_rate'
                ? 'Share of total conversion rate across branches'
                : 'Share of total avg value across branches'
          }
        >
          Share
        </span>
        <span className={cn('text-right', metric === 'conversion_rate' && 'text-fg-muted')}>
          Conv.
        </span>
        <span className={cn('text-right', metric === 'avg_value' && 'text-fg-muted')}>Avg</span>
      </div>
      {/* Explicit border-t on every row instead of `divide-y`. With
          divide-y, Tailwind uses :first-child to skip the first row's
          border — but when rows reorder on pill-switch, React briefly
          resolves the new first-child after paint, so the old-first
          row's border flashes for one frame. border-t is stable under
          reordering. */}
      <ul onMouseLeave={() => setHoveredBranchId(null)}>
        {rows.map((r, i) => {
          const activeValue =
            metric === 'net_revenue'
              ? r.net_revenue ?? 0
              : metric === 'conversion_rate'
                ? r.conversion_rate ?? 0
                : r.avg_value ?? 0;
          return (
            <li
              key={r.branch_id}
              className={cn(
                // border-t on every row gives a stable divider that
                // doesn't depend on :first-child position. Combined
                // with the header's absent bottom border, you get one
                // clean line between each row — no flicker on re-sort.
                'group relative grid cursor-default items-baseline gap-1.5 border-t border-hairline/50 py-0.5 text-12 leading-tight hover:bg-surface/70',
                gridCols,
              )}
              onMouseEnter={() => setHoveredBranchId(r.branch_id)}
            >
              <span className="text-fg-subtle tabular-nums">{i + 1}</span>
              <span
                className="truncate font-medium text-fg-muted"
                title={r.branch_name}
              >
                {stripBranchPrefix(r.branch_name)}
              </span>

              <Money value={r.net_revenue} emphasis={metric === 'net_revenue'} />

              <RelativeCell
                activeValue={activeValue}
                activeMax={metricMax}
                metricTotal={metricTotal}
              />

              <span
                className={cn(
                  'text-right tabular-nums',
                  r.conversion_rate === null ? 'text-fg-subtle' : 'text-fg',
                  metric === 'conversion_rate' ? 'font-semibold' : 'font-medium',
                )}
              >
                {mdPercent(r.conversion_rate)}
              </span>

              <Money value={r.avg_value} emphasis={metric === 'avg_value'} />

              {hoveredBranchId === r.branch_id && (
                <BranchDoctorHoverCard
                  branchId={r.branch_id}
                  branchName={r.branch_name}
                  branchRow={r}
                  metric={metric}
                  flipUp={i >= Math.ceil(rows.length / 2)}
                />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * Share cell — shows the branch's contribution to the sum of the active
 * metric as a percentage plus a bar scaled to the top branch's value.
 * Identical visual and semantics across all three pills.
 */
function RelativeCell({
  activeValue,
  activeMax,
  metricTotal,
}: {
  activeValue: number;
  activeMax: number;
  metricTotal: number;
}) {
  const barPct = activeMax > 0 ? Math.max(3, (activeValue / activeMax) * 100) : 0;
  const share = metricTotal > 0 ? (activeValue / metricTotal) * 100 : 0;

  return (
    <div className="flex flex-col items-end gap-[2px]">
      <span className="text-12 tabular-nums text-fg-subtle">{share.toFixed(1)}%</span>
      <span className="block h-[2px] w-full overflow-hidden rounded-full bg-surface">
        <span
          className="block h-full rounded-full bg-sky-400"
          style={{ width: `${barPct.toFixed(2)}%` }}
        />
      </span>
    </div>
  );
}

/**
 * Floating per-doctor breakdown anchored to the hovered branch row.
 * Shows the three metrics (revenue, conversion, avg) with the active
 * pill's column emphasised so the operator sees "who's driving this
 * branch's number" without leaving the panel.
 */
function BranchDoctorHoverCard({
  branchId,
  branchName,
  branchRow,
  metric,
  flipUp,
}: {
  branchId: number;
  branchName: string;
  branchRow: BranchRow;
  metric: MetricKey;
  flipUp: boolean;
}) {
  const { committed } = useManagementFilters();
  const q = useQuery({
    enabled: branchId > 0,
    queryKey: ['md', 'branch-doctor-breakdown', branchId, committed],
    queryFn: () => mdApi.branchDoctorBreakdown(committed, branchId),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

  const rows = q.data?.rows ?? [];
  const totals = q.data?.totals;

  return (
    <div
      className={cn(
        'pointer-events-none absolute right-2 z-30 w-[400px] overflow-hidden rounded-lg border border-hairline bg-elevated text-12 shadow-[0_8px_24px_rgb(15_23_42/0.12)]',
        flipUp ? 'bottom-full mb-1' : 'top-full mt-1',
      )}
      role="tooltip"
    >
      {/* Header — branch + rolled-up value for the active metric */}
      <div className="flex items-baseline justify-between gap-3 border-b border-hairline/60 bg-surface/70 px-2.5 py-1.5">
        <div className="min-w-0">
          <div className="truncate text-12 font-semibold text-fg">
            {stripBranchPrefix(branchName)}
          </div>
          <div className="text-11 uppercase tracking-[0.06em] text-fg-subtle">
            Doctor breakdown · {METRIC_LABEL[metric]}
          </div>
        </div>
        <div className="shrink-0 text-right tabular-nums">
          <span className="text-13 font-semibold text-fg">
            {formatHeadline(metric, totals, branchRow)}
          </span>
        </div>
      </div>

      <div className="px-2.5 py-1.5">
        {q.isLoading ? (
          <div className="space-y-1">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-3.5 w-full" />
            ))}
          </div>
        ) : q.isError ? (
          <div className="py-1.5 text-center text-fg-subtle">Unable to load breakdown</div>
        ) : rows.length === 0 ? (
          <div className="py-2 text-center text-fg-subtle">No doctor activity in range</div>
        ) : (
          <DoctorBreakdownTable rows={rows} metric={metric} maxRows={10} />
        )}
      </div>
    </div>
  );
}

// Two column templates: `compact` for the narrow (400px) hover popup,
// `fluid` for the inline "Sales by Practitioner" view where the Doctor
// column flexes to fill the panel (mirrors the branch table) instead of
// leaving dead space on the right.
const DOCTOR_GRID_COMPACT = 'grid-cols-[0.8rem_minmax(0,7rem)_3rem_3rem_4rem_3rem]';
const DOCTOR_GRID_FLUID = 'grid-cols-[1.25rem_minmax(0,1fr)_5rem_4rem_4.5rem_4.5rem]';

/**
 * Per-doctor breakdown table (header + ranked rows). Shared by the branch
 * hover card (`maxRows` cap, compact widths), the inline single-branch
 * "Sales by Practitioner" view (`fluid`, all rows), and (2026-08-10) the
 * new donut-based CentreWiseSalesPanel's hover-drilldown. Sorts by the
 * active metric so the ranking matches the selected pill.
 */
export function DoctorBreakdownTable({
  rows,
  metric,
  maxRows,
  fluid = false,
}: {
  rows: BranchDoctorPerformanceRow[];
  metric: MetricKey;
  maxRows?: number;
  fluid?: boolean;
}) {
  const sorted = useMemo(() => {
    const key: keyof BranchDoctorPerformanceRow =
      metric === 'net_revenue' ? 'total_sales' : metric === 'conversion_rate' ? 'conversion_rate' : 'avg_value';
    return rows.slice().sort((a, b) => numericDesc(a[key] as number | null, b[key] as number | null));
  }, [rows, metric]);
  const shown = maxRows ? sorted.slice(0, maxRows) : sorted;
  const extra = sorted.length - shown.length;
  const gridCols = fluid ? DOCTOR_GRID_FLUID : DOCTOR_GRID_COMPACT;

  return (
    <>
      <div
        className={cn(
          'grid gap-1.5 pb-0.5 font-semibold uppercase tracking-[0.06em] text-fg-subtle',
          gridCols,
          fluid ? 'text-11' : 'text-11',
        )}
      >
        <span>#</span>
        <span>Doctor</span>
        <span className={cn('text-right', metric === 'net_revenue' && 'text-fg')}>Sales</span>
        <span className="text-right" title="Validated conversion revenue">
          Conv $
        </span>
        <span className={cn('text-right', metric === 'conversion_rate' && 'text-fg')}>Conv %</span>
        <span className={cn('text-right', metric === 'avg_value' && 'text-fg')}>Avg</span>
      </div>
      <ul className="divide-y divide-hairline/40">
        {shown.map((d, i) => (
          <DoctorBreakdownRow key={d.doctor_id} row={d} rank={i + 1} metric={metric} gridCols={gridCols} fluid={fluid} />
        ))}
      </ul>
      {extra > 0 && (
        <div className="mt-1 border-t border-hairline/40 pt-1 text-center text-11 text-fg-subtle">
          +{extra} more
        </div>
      )}
    </>
  );
}

function DoctorBreakdownRow({
  row,
  rank,
  metric,
  gridCols,
  fluid,
}: {
  row: BranchDoctorPerformanceRow;
  rank: number;
  metric: MetricKey;
  gridCols: string;
  fluid: boolean;
}) {
  const isLowSignal = row.appts_arrived < 3;
  return (
    <li
      className={cn('grid items-center gap-1.5 py-0.5 tabular-nums', gridCols, fluid ? 'text-12' : 'text-12')}
    >
      <span className="text-fg-subtle">{rank}</span>
      <span
        className={cn(
          'truncate font-medium text-fg',
          isLowSignal && 'text-fg-subtle',
        )}
        title={isLowSignal ? 'Low signal — < 3 arrived consults' : row.doctor_name}
      >
        {row.doctor_name}
      </span>
      <span
        className={cn(
          'text-right',
          metric === 'net_revenue' ? 'font-semibold text-fg' : 'text-fg-subtle',
        )}
      >
        {formatCompact(row.total_sales)}
      </span>
      <span
        className={cn(
          'text-right',
          row.conversion_sales > 0 ? 'text-fg' : 'text-fg-subtle/60',
        )}
        title="Validated conversion revenue"
      >
        {row.conversion_sales > 0 ? formatCompact(row.conversion_sales) : '—'}
      </span>
      <span
        className={cn(
          'flex items-baseline justify-end gap-1 leading-tight',
          row.conversion_rate === null
            ? 'text-fg-subtle/60'
            : metric === 'conversion_rate'
              ? 'font-semibold text-fg'
              : 'text-fg-subtle',
        )}
        title={
          row.conversion_rate === null
            ? undefined
            : `${row.appts_converted} converted of ${row.appts_arrived} arrived consultations`
        }
      >
        {row.appts_arrived > 0 && (
          <span className="text-11 font-normal text-fg-subtle/80">
            {row.appts_converted}/{row.appts_arrived}
          </span>
        )}
        <span>
          {row.conversion_rate === null ? '—' : `${Math.round(row.conversion_rate)}%`}
        </span>
      </span>
      <span
        className={cn(
          'text-right',
          row.avg_value === null
            ? 'text-fg-subtle/60'
            : metric === 'avg_value'
              ? 'font-semibold text-fg'
              : 'text-fg-subtle',
        )}
      >
        {row.avg_value === null ? '—' : formatCompact(row.avg_value)}
      </span>
    </li>
  );
}

const METRIC_LABEL = {
  net_revenue: 'Sales',
  conversion_rate: 'Conversion',
  avg_value: 'Avg value',
} satisfies Record<MetricKey, string>;

function formatHeadline(
  metric: MetricKey,
  totals: BranchDoctorBreakdownTotals | undefined,
  fallback: BranchRow,
): string {
  if (metric === 'net_revenue') {
    const v = totals?.total_sales ?? fallback.net_revenue ?? null;
    return v === null || v === undefined ? '—' : mdCurrencyFull(v);
  }
  if (metric === 'conversion_rate') {
    const v = totals?.conversion_rate ?? fallback.conversion_rate ?? null;
    return v === null || v === undefined ? '—' : `${v.toFixed(1)}%`;
  }
  const v = totals?.avg_value ?? fallback.avg_value ?? null;
  return v === null || v === undefined ? '—' : mdCurrencyFull(v);
}

type BranchDoctorBreakdownTotals = {
  total_sales: number;
  conversion_sales: number;
  conversion_rate: number | null;
  avg_value: number | null;
};

/**
 * Compact PKR amount rendered with the tiny-prefix convention from the
 * Stats panel: 10px uppercase "PKR" slate-400 next to a semibold slate-
 * 900 number. `emphasis` (active metric) bumps the number's weight; the
 * other metrics render slightly lighter so the active lens reads first.
 */
function Money({
  value,
  emphasis = false,
}: {
  value: number | null | undefined;
  emphasis?: boolean;
}) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return <span className="text-right tabular-nums text-fg-subtle">—</span>;
  }
  return (
    <span className="flex items-baseline justify-end gap-1 tabular-nums">
      <span className="text-11 font-semibold uppercase tracking-[0.08em] text-fg-subtle">
        PKR
      </span>
      <span
        className={cn(
          'tabular-nums',
          emphasis ? 'font-semibold text-fg' : 'font-medium text-fg-muted',
        )}
      >
        {formatCompact(value)}
      </span>
    </span>
  );
}

/**
 * M / K abbreviations, 1 decimal. Matches mdCurrencyCompact output but
 * without the "PKR " prefix so the `Money` component can style the
 * prefix separately (tiny slate-400) from the number (bold slate-900).
 */
function formatCompact(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return Math.round(n).toLocaleString();
}

function numericDesc(a: number | null | undefined, b: number | null | undefined) {
  const an = a === null || a === undefined ? -Infinity : a;
  const bn = b === null || b === undefined ? -Infinity : b;
  return bn - an;
}
