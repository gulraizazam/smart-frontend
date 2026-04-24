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
import { mdCurrencyCompact, mdCurrencyFull } from '@/lib/management-dashboard/format';
import type {
  DoctorRetentionRow,
  NewReturningRow,
  RetentionTrendPoint,
} from '@/lib/management-dashboard/types';
import { MdEmpty, MdPanel } from '../shared/panel';
import { ViewToggle } from '../shared/view-toggle';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';
import { AtRiskPatientsModal } from './at-risk-patients-modal';

type View = 'list' | 'trend';

/**
 * Client Retention Rate — uses the `follow_up_*` fields from the
 * /new-returning endpoint which already apply a matured trailing 30-60
 * day cohort (see NewReturningMetric::followUpSplit). This panel owns
 * the retention/repeat-visit view exclusively; the New vs Returning
 * panel now focuses only on the acquisition-vs-repeat patient mix.
 *
 * Hover on any branch row surfaces a floating card with the per-doctor
 * retention breakdown at that branch. The Trend tab shows per-branch
 * monthly retention over the last 6 months — each data point is its
 * own matured 30–60 day cohort anchored at that month-end so the
 * series is apples-to-apples, not a sliding window of immature rates.
 */
export function ClientRetentionRatePanel() {
  const { committed } = useManagementFilters();
  const [view, setView] = useState<View>('list');
  const [modalBranch, setModalBranch] = useState<{ id: number; name: string } | null>(null);

  const q = useQuery({
    queryKey: ['md', 'new-returning', committed],
    queryFn: () => mdApi.newReturning(committed),
    placeholderData: keepPreviousData,
  });

  // Recoverable Revenue summary — pool-level tile that translates the
  // retention rate into a PKR liability the leadership can act on.
  // Filter scope is shared with the rest of the panel.
  const summaryQ = useQuery({
    queryKey: ['md', 'at-risk-summary', committed.branches],
    queryFn: () => mdApi.atRiskSummary(committed.branches ?? []),
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  });

  const rows = q.data?.rows ?? [];

  return (
    <>
      <MdPanel
        title="Client Retention Rate"
        subtitle="Of patients treated 30–60 days ago, % who have since returned for another treatment (7+ days later)"
        actions={
          <ViewToggle<View>
            value={view}
            onChange={setView}
            options={[
              { value: 'list', label: 'By Branch' },
              { value: 'trend', label: 'Trend' },
            ]}
            ariaLabel="Retention view"
          />
        }
      >
        <RecoverableRevenueStrip data={summaryQ.data} isLoading={summaryQ.isLoading} />
        <div className="min-h-[420px]">
          {view === 'trend' ? (
            <RetentionTrendView />
          ) : q.isLoading ? (
            <div className="space-y-1.5">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-6 w-full" />
              ))}
            </div>
          ) : rows.length === 0 ? (
            <MdEmpty>No patient activity in cohort window</MdEmpty>
          ) : (
            <RetentionList
              rows={rows}
              onBranchClick={(branch) => setModalBranch(branch)}
            />
          )}
        </div>
      </MdPanel>

      <AtRiskPatientsModal
        open={modalBranch !== null}
        onOpenChange={(open) => {
          if (!open) setModalBranch(null);
        }}
        branchId={modalBranch?.id ?? null}
        branchName={modalBranch?.name ?? null}
      />
    </>
  );
}

/**
 * Headline tile — translates the retention % into PKR. Splits the
 * recoverable line into "prepaid" (refund liability — easy to convert)
 * and "unbilled" (collections-tinged) so the operator immediately sees
 * which CSR script to open with. Sits between the header and the
 * branch list so it's always above the fold.
 */
function RecoverableRevenueStrip({
  data,
  isLoading,
}: {
  data:
    | {
        total_recoverable: number;
        prepaid_unused: number;
        unbilled_commitment: number;
        abandoned_patient_count: number;
        abandoned_package_count: number;
      }
    | undefined;
  isLoading: boolean;
}) {
  if (isLoading && !data) {
    return (
      <div className="mb-2 rounded-md border border-hairline/60 bg-slate-50/50 px-3 py-2">
        <Skeleton className="h-3 w-1/3" />
        <Skeleton className="mt-2 h-4 w-1/2" />
      </div>
    );
  }
  if (!data || data.total_recoverable <= 0) {
    return null;
  }

  return (
    <div
      className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-md border border-emerald-100 bg-gradient-to-r from-emerald-50/80 to-emerald-50/30 px-3 py-2"
      title={`Total: ${mdCurrencyFull(data.total_recoverable)}\nPrepaid (already paid): ${mdCurrencyFull(data.prepaid_unused)}\nUnbilled (still owed): ${mdCurrencyFull(data.unbilled_commitment)}\n${data.abandoned_patient_count} patients · ${data.abandoned_package_count} packages`}
    >
      <div className="flex items-baseline gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-emerald-700/80">
          Recoverable Revenue
        </span>
        <span className="text-[16px] font-bold tabular-nums text-emerald-800">
          {mdCurrencyCompact(data.total_recoverable)}
        </span>
      </div>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[10.5px] text-fg-subtle tabular-nums">
        <span>
          <span className="font-semibold text-fg">{mdCurrencyCompact(data.prepaid_unused)}</span> prepaid
        </span>
        <span className="text-fg-subtle/50">·</span>
        <span>
          <span className="font-semibold text-fg">{mdCurrencyCompact(data.unbilled_commitment)}</span> unbilled
        </span>
        <span className="text-fg-subtle/50">·</span>
        <span>
          <span className="font-semibold text-fg">{data.abandoned_patient_count.toLocaleString()}</span> patients
        </span>
      </div>
    </div>
  );
}

function RetentionList({
  rows,
  onBranchClick,
}: {
  rows: NewReturningRow[];
  onBranchClick: (branch: { id: number; name: string }) => void;
}) {
  const [hoveredBranchId, setHoveredBranchId] = useState<number | null>(null);

  const sorted = useMemo(
    () => rows.slice().sort((a, b) => (b.follow_up_rate ?? -1) - (a.follow_up_rate ?? -1)),
    [rows],
  );
  // Auto-scale the bar axis so short windows (early month, low rates)
  // stay readable instead of collapsing into invisible stubs.
  const peak = sorted.reduce((m, r) => Math.max(m, r.follow_up_rate ?? 0), 0);
  const axisMax = Math.max(10, Math.ceil((peak * 1.2) / 5) * 5);

  return (
    <div className="relative">
      <div className="grid min-w-full grid-cols-[1.5rem_minmax(0,1fr)_minmax(120px,1fr)_3.5rem_4.5rem] gap-2 border-b border-hairline/60 pb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
        <span>#</span>
        <span>Branch</span>
        <span>Retention</span>
        <span className="text-right">Rate</span>
        <span className="text-right">Returned</span>
      </div>
      <ul
        className="divide-y divide-hairline/25"
        onMouseLeave={() => setHoveredBranchId(null)}
      >
        {sorted.map((r, i) => {
          const rate = r.follow_up_rate;
          const pct = rate === null ? 0 : Math.max(0, rate) / axisMax * 100;
          const tier = rateTier(rate);
          return (
            <li
              key={r.branch_id}
              className="group relative grid cursor-pointer grid-cols-[1.5rem_minmax(0,1fr)_minmax(120px,1fr)_3.5rem_4.5rem] items-center gap-2 py-1.5 text-[12px] leading-[1.4] transition-colors hover:bg-slate-50/70"
              onMouseEnter={() => setHoveredBranchId(r.branch_id)}
              onClick={() => onBranchClick({ id: r.branch_id, name: r.branch_name })}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onBranchClick({ id: r.branch_id, name: r.branch_name });
                }
              }}
              title="Click to see at-risk patients at this branch"
            >
              <span className="tabular-nums text-slate-400">{i + 1}</span>
              <span className="truncate font-medium text-slate-700 group-hover:text-fg">
                {r.branch_name}
              </span>
              <div className="h-2 w-full overflow-hidden rounded-full bg-hairline/40">
                {rate !== null && (
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${pct.toFixed(1)}%`, background: tierColor(tier) }}
                  />
                )}
              </div>
              <span
                className={cn(
                  'text-right tabular-nums font-semibold',
                  rate === null ? 'text-slate-400' : 'text-slate-900',
                )}
              >
                {rate === null ? '—' : `${rate.toFixed(1)}%`}
              </span>
              <span className="text-right tabular-nums text-slate-500">
                {rate === null ? '—' : `${r.follow_up_returned}/${r.follow_up_treated}`}
              </span>

              {hoveredBranchId === r.branch_id && (
                <BranchRetentionHoverCard branchId={r.branch_id} branchRow={r} />
              )}
            </li>
          );
        })}
      </ul>

      <div className="mt-2 flex flex-wrap items-center gap-3 text-[10.5px] text-slate-400">
        <span className="flex items-center gap-1">
          <span className="inline-block size-2 rounded-full bg-emerald-500" /> Healthy ≥ 50%
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block size-2 rounded-full bg-amber-500" /> Check 30–50%
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block size-2 rounded-full bg-rose-500" /> Weak &lt; 30%
        </span>
      </div>
    </div>
  );
}

/**
 * Floating per-doctor retention card anchored to the hovered row.
 *
 * Absolute positioning over the list's right edge keeps the card from
 * blocking the branch name. React Query caches by branch_id with a
 * 60s staleTime so re-hovering a branch feels instant.
 */
function BranchRetentionHoverCard({
  branchId,
  branchRow,
}: {
  branchId: number;
  branchRow: NewReturningRow;
}) {
  const q = useQuery({
    enabled: branchId > 0,
    queryKey: ['md', 'branch-doctor-retention', branchId],
    queryFn: () => mdApi.branchDoctorRetention(branchId),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

  const rows = q.data?.rows ?? [];
  const totals = q.data?.totals;
  const rated = rows.filter((r) => r.cohort_count > 0);
  const shown = rated.slice(0, 10);
  const extra = rated.length - shown.length;

  return (
    <div
      className="pointer-events-none absolute right-2 top-full z-30 mt-1 w-[300px] overflow-hidden rounded-lg border border-hairline bg-white text-[11px] shadow-[0_8px_24px_rgb(15_23_42/0.12)]"
      role="tooltip"
    >
      <div className="flex items-baseline justify-between gap-3 border-b border-hairline/60 bg-slate-50/70 px-2.5 py-1.5">
        <div className="min-w-0">
          <div className="truncate text-[12px] font-semibold text-fg">
            {branchRow.branch_name}
          </div>
          <div className="text-[9.5px] uppercase tracking-[0.06em] text-fg-subtle">
            Doctor retention
          </div>
        </div>
        <div className="shrink-0 text-right tabular-nums">
          <span
            className={cn(
              'text-[13px] font-semibold',
              rateTierClass(totals?.retention_rate ?? branchRow.follow_up_rate),
            )}
          >
            {totals && totals.retention_rate !== null
              ? `${totals.retention_rate.toFixed(1)}%`
              : branchRow.follow_up_rate !== null
                ? `${branchRow.follow_up_rate.toFixed(1)}%`
                : '—'}
          </span>
          <span className="ml-1.5 text-[10px] text-fg-subtle">
            {totals
              ? `${totals.returned_count}/${totals.cohort_count}`
              : `${branchRow.follow_up_returned}/${branchRow.follow_up_treated}`}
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
        ) : rated.length === 0 ? (
          <div className="py-2 text-center text-fg-subtle">
            No doctor cohort in the matured window
          </div>
        ) : (
          <>
            <div
              className="grid grid-cols-[0.9rem_minmax(0,1fr)_3.25rem_3.25rem] gap-2 pb-0.5 text-[9px] font-semibold uppercase tracking-[0.06em] text-fg-subtle"
              title={'Branch = returned to this branch (any doctor)\nSame Dr = returned to the SAME doctor'}
            >
              <span>#</span>
              <span>Doctor</span>
              <span className="text-right">Branch</span>
              <span className="text-right">Same Dr</span>
            </div>
            <ul className="divide-y divide-hairline/40">
              {shown.map((d, i) => (
                <DoctorRow key={d.doctor_id} row={d} rank={i + 1} />
              ))}
            </ul>
            {extra > 0 && (
              <div className="mt-1 border-t border-hairline/40 pt-1 text-center text-[10px] text-fg-subtle">
                +{extra} more
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function DoctorRow({
  row,
  rank,
}: {
  row: DoctorRetentionRow;
  rank: number;
}) {
  const isLowSignal = row.cohort_count < 5;
  return (
    <li className="grid grid-cols-[0.9rem_minmax(0,1fr)_3.25rem_3.25rem] items-center gap-2 py-0.5 text-[11px] tabular-nums">
      <span className="text-fg-subtle">{rank}</span>
      <span className="flex min-w-0 items-center gap-1.5">
        <span
          className="size-1.5 shrink-0 rounded-full"
          style={{ background: tierColor(rateTier(row.retention_rate)) }}
        />
        <span
          className={cn(
            'truncate font-medium text-fg',
            isLowSignal && 'text-fg-subtle',
          )}
          title={row.doctor_name}
        >
          {row.doctor_name}
        </span>
      </span>
      <RateCell
        rate={row.retention_rate}
        returned={row.returned_count}
        cohort={row.cohort_count}
        isLowSignal={isLowSignal}
        titleText={
          isLowSignal
            ? 'Low sample size — cohort < 5 patients'
            : 'Patient returned to this branch (any doctor)'
        }
      />
      <RateCell
        rate={row.same_doctor_retention_rate}
        returned={row.same_doctor_returned_count}
        cohort={row.cohort_count}
        isLowSignal={isLowSignal}
        titleText="Patient returned and was seen by this same doctor again"
      />
    </li>
  );
}

function RateCell({
  rate,
  returned,
  cohort,
  isLowSignal,
  titleText,
}: {
  rate: number | null;
  returned: number;
  cohort: number;
  isLowSignal: boolean;
  titleText: string;
}) {
  return (
    <span
      className={cn('text-right', isLowSignal && 'opacity-70')}
      title={titleText}
    >
      <span className={cn('font-semibold', rateTierClass(rate))}>
        {rate === null ? '—' : `${rate.toFixed(0)}%`}
      </span>
      <span className="ml-1 text-[10px] text-fg-subtle">
        {returned}/{cohort}
      </span>
    </span>
  );
}

type RateTier = 'healthy' | 'check' | 'weak' | 'none';

function rateTier(rate: number | null): RateTier {
  if (rate === null) return 'none';
  if (rate >= 50) return 'healthy';
  if (rate >= 30) return 'check';
  return 'weak';
}

function tierColor(t: RateTier): string {
  return t === 'healthy'
    ? '#10b981'
    : t === 'check'
    ? '#f59e0b'
    : t === 'weak'
    ? '#f43f5e'
    : '#cbd5e1';
}

function rateTierClass(rate: number | null): string {
  const t = rateTier(rate);
  return t === 'healthy'
    ? 'text-emerald-600'
    : t === 'check'
      ? 'text-amber-600'
      : t === 'weak'
        ? 'text-rose-600'
        : 'text-slate-400';
}

/* ================================================================
 *  Trend view — 6-month retention rate trend per branch, with a
 *  pool row pinned at the bottom. Mirrors the Resource Utilization
 *  trend layout so the two panels feel like the same system.
 *
 *  Each monthly data point is its own matured 30–60 day cohort
 *  anchored at that month's end (clamped to today for the current
 *  month), computed server-side. The series is apples-to-apples —
 *  every point has had ≥30 days to rebook — so a dip in the latest
 *  bar is real, not a half-measured window.
 * ================================================================ */

const TREND_MONTHS = 6;
const TREND_PARTIAL_FILL = '#c7d2fe'; // indigo-200 — partial-month tint

function RetentionTrendView() {
  const q = useQuery({
    queryKey: ['md', 'retention-trend', TREND_MONTHS],
    queryFn: () => mdApi.retentionTrend(TREND_MONTHS),
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  });

  if (q.isLoading) {
    return (
      <div className="mt-1 space-y-1.5">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-9 w-full" />
        ))}
      </div>
    );
  }
  if (q.isError) {
    return <MdEmpty>Retention trend unavailable</MdEmpty>;
  }

  const branches = q.data?.rows ?? [];
  const pool = q.data?.pool ?? [];

  if (branches.length === 0) {
    return <MdEmpty>No branches in this window</MdEmpty>;
  }

  return (
    <div className="-mt-1 flex flex-col">
      <BranchRetentionTrendGrid months={TREND_MONTHS} branches={branches} pool={pool} />
    </div>
  );
}

type BranchTrendRow = {
  branch_id: number;
  branch_name: string;
  points: RetentionTrendPoint[];
};

function BranchRetentionTrendGrid({
  months,
  branches,
  pool,
}: {
  months: number;
  branches: BranchTrendRow[];
  pool: RetentionTrendPoint[];
}) {
  // Shared Y-axis so branch sparklines are directly comparable. Cap
  // at 100 and give a little headroom above the peak so bars don't
  // reach the ceiling.
  const globalYMax = useMemo(() => {
    let maxVal = 0;
    for (const b of branches) {
      for (const p of b.points) {
        if (p.rate !== null && p.rate > maxVal) maxVal = p.rate;
      }
    }
    for (const p of pool) {
      if (p.rate !== null && p.rate > maxVal) maxVal = p.rate;
    }
    return Math.min(100, Math.max(40, Math.ceil((maxVal + 8) / 10) * 10));
  }, [branches, pool]);

  // Sort by latest-month rate desc (nulls last). The backend already
  // sorts this way but resorting here keeps behaviour stable if the
  // payload order drifts.
  const sortedBranches = useMemo(() => {
    return branches.slice().sort((a, b) => {
      const ar = a.points[a.points.length - 1]?.rate ?? -1;
      const br = b.points[b.points.length - 1]?.rate ?? -1;
      return br - ar;
    });
  }, [branches]);

  const poolRow: BranchTrendRow = {
    branch_id: 0,
    branch_name: 'Pool (all branches)',
    points: pool,
  };

  return (
    <div className="mt-1 flex flex-col">
      <div className="flex items-center gap-2 pb-1 text-[10px] text-slate-500">
        <span className="uppercase tracking-[0.06em] text-slate-400">Legend</span>
        <BandSwatch color="bg-emerald-500" label="≥50%" />
        <BandSwatch color="bg-amber-500" label="30–50%" />
        <BandSwatch color="bg-rose-400" label="<30%" />
        <BandSwatch color="bg-indigo-200" label="in progress" />
      </div>

      <div className="grid grid-cols-[1.25rem_minmax(0,1fr)_minmax(0,1fr)_3rem_3.5rem] items-center gap-3 border-b border-hairline/50 pb-0.5 pt-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-400">
        <span>#</span>
        <span>Branch</span>
        <span>{months}-month trend</span>
        <span
          className="text-right"
          title="Most recent completed month's retention rate"
        >
          Latest
        </span>
        <span
          className="text-right"
          title="MoM — most recent completed month vs previous (percentage points)"
        >
          ΔMoM
        </span>
      </div>

      <div className="max-h-[380px] overflow-y-auto pr-1">
        <ul className="divide-y divide-hairline/25">
          {sortedBranches.map((b, i) => (
            <BranchTrendRow
              key={b.branch_id}
              branch={b}
              rank={i + 1}
              yMax={globalYMax}
            />
          ))}
        </ul>
      </div>

      {pool.length > 0 && (
        <div className="mt-1 border-t-2 border-hairline/70">
          <BranchTrendRow branch={poolRow} rank={0} yMax={globalYMax} isPool />
        </div>
      )}
    </div>
  );
}

type ChartRow = RetentionTrendPoint & {
  is_current: boolean;
  is_peak: boolean;
  month_label: string;
  pct_display: number;
  placeholder_display: number;
};

function BranchTrendRow({
  branch,
  rank,
  yMax,
  isPool = false,
}: {
  branch: BranchTrendRow;
  rank: number;
  yMax: number;
  isPool?: boolean;
}) {
  const todayMonth = new Date().toISOString().slice(0, 7);
  const completed = branch.points.filter((p) => p.month !== todayMonth);
  const latest = completed.length > 0 ? completed[completed.length - 1] : null;
  const previous = completed.length > 1 ? completed[completed.length - 2] : null;
  const peakMonth = completed.reduce<RetentionTrendPoint | null>((max, p) => {
    if (p.rate === null) return max;
    if (max === null || max.rate === null) return p;
    return p.rate > max.rate ? p : max;
  }, null);

  const rows: ChartRow[] = branch.points.map((p) => {
    // Placeholder when rate is null but the cohort is non-empty — an
    // odd case, but future-proof. Mainly null happens for empty cohorts.
    const shouldPlaceholder = p.rate === null && p.cohort > 0;
    return {
      ...p,
      month_label: formatMonthLabel(p.month),
      is_current: p.month === todayMonth,
      is_peak: peakMonth !== null && p.month === peakMonth.month,
      pct_display: p.rate === null ? 0 : Math.min(yMax, Math.max(0, p.rate)),
      placeholder_display: shouldPlaceholder ? Math.round(yMax * 0.1) : 0,
    };
  });

  const latestRate = latest?.rate ?? null;
  const deltaPct
    = latest && previous && latest.rate !== null && previous.rate !== null
      ? latest.rate - previous.rate
      : null;

  const shortName = branch.branch_name.replace(/^\s*CUTERA\s+/i, '').trim() || branch.branch_name;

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
                id={`ret-partial-hash-${branch.branch_id}`}
                patternUnits="userSpaceOnUse"
                width="6"
                height="6"
                patternTransform="rotate(45)"
              >
                <rect width="6" height="6" fill={TREND_PARTIAL_FILL} />
                <line x1="0" y1="0" x2="0" y2="6" stroke="#a5b4fc" strokeWidth="2" />
              </pattern>
            </defs>
            <XAxis dataKey="month_label" hide />
            <YAxis type="number" domain={[0, yMax]} hide />
            <Tooltip
              cursor={{ fill: 'transparent' }}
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
                      ? `url(#ret-partial-hash-${branch.branch_id})`
                      : bandFill(r.rate)
                  }
                />
              ))}
            </Bar>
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
          latestRate === null ? 'text-slate-400' : bandTextClass(latestRate),
        )}
        title={latest ? `${formatMonthLabel(latest.month)} — ${latest.returned}/${latest.cohort} returned` : 'No completed month yet'}
      >
        {latestRate === null ? '—' : `${latestRate.toFixed(0)}%`}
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

/**
 * Compact single-line tooltip for sparkline bars — month · rate ·
 * returned/cohort. Designed to fit next to the cursor without
 * covering adjacent bars.
 */
function TrendTooltip({ row }: { row: ChartRow }) {
  return (
    <div className="pointer-events-none whitespace-nowrap rounded border border-hairline/70 bg-elevated/95 px-1.5 py-1 text-[10.5px] leading-tight tabular-nums shadow-[0_2px_6px_rgb(15_23_42/0.08)] backdrop-blur">
      <span className="font-semibold text-slate-700">{row.month_label}</span>
      <span className="mx-1 text-slate-300">·</span>
      <span
        className={cn(
          'font-semibold',
          row.rate === null ? 'text-slate-400' : bandTextClass(row.rate),
        )}
      >
        {row.rate === null ? '—' : `${row.rate.toFixed(0)}%`}
      </span>
      <span className="mx-1 text-slate-300">·</span>
      <span className="text-slate-500">
        {row.returned}/{row.cohort}
      </span>
      {(row.is_current || row.is_peak) && (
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

function bandTextClass(rate: number): string {
  if (rate >= 50) return 'text-emerald-600';
  if (rate >= 30) return 'text-amber-600';
  return 'text-rose-600';
}

/**
 * Retention bands — green ≥50%, amber 30–50%, red <30%. Same thresholds
 * as the By-Branch tier helper so the two views agree on "healthy".
 */
function bandFill(rate: number | null): string {
  if (rate === null) return '#e2e8f0';
  if (rate >= 50) return '#10b981';
  if (rate >= 30) return '#f59e0b';
  return '#fb7185';
}

function BandSwatch({
  color,
  label,
}: {
  color: string;
  label: string;
}) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className={cn('inline-block h-2 w-3 rounded-sm', color)} />
      <span>{label}</span>
    </span>
  );
}

/** 'YYYY-MM' → "Feb '26". Defensive against bad keys. */
function formatMonthLabel(ym: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym);
  if (!m) return ym;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const d = new Date(year, month - 1, 1);
  const mon = d.toLocaleDateString('en-US', { month: 'short' });
  return `${mon} '${String(year).slice(-2)}`;
}
