import { useMemo, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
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
import { stripBranchPrefix } from '@/lib/management-dashboard/format';
import { useSingleBranchScope } from '@/lib/management-dashboard/use-single-branch-scope';
import type {
  DoctorRetentionRow,
  NewReturningRow,
  RetentionTrendPoint,
} from '@/lib/management-dashboard/types';
import { MdEmpty, MdPanel } from '../shared/panel';
import { ViewToggle } from '../shared/view-toggle';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';

type View = 'list' | 'trend';

/**
 * Single source of truth for retention bands. Used by every helper in
 * this file (tier classification, fill colour, text colour, legend
 * labels) so the By-Doctor list, the Trend chart, and any caller in
 * the Overview render the exact same thresholds. Tweak these two
 * constants to retune the bands.
 *
 *   ≥ HEALTHY_THRESHOLD     → healthy (green)
 *   ≥ CHECK_THRESHOLD       → check   (amber)
 *   <  CHECK_THRESHOLD      → weak    (red)
 */
const HEALTHY_THRESHOLD = 60;
const CHECK_THRESHOLD = 40;
const HEALTHY_LABEL = `≥ ${HEALTHY_THRESHOLD}%`;
const CHECK_LABEL = `${CHECK_THRESHOLD}–${HEALTHY_THRESHOLD}%`;
const WEAK_LABEL = `< ${CHECK_THRESHOLD}%`;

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
  // When the filter scope is exactly one branch, swap the primary
  // axis from "branches across the company" to "doctors within that
  // branch" — that's the more actionable lens when someone is looking
  // at a single front desk. Multi-branch / company scope keeps the
  // existing branch leaderboard.
  const { committed, singleBranchId } = useSingleBranchScope();
  const [view, setView] = useState<View>('list');

  const branchListQ = useQuery({
    queryKey: ['md', 'new-returning', committed],
    queryFn: () => mdApi.newReturning(committed),
    placeholderData: keepPreviousData,
    enabled: singleBranchId === null,
  });

  const doctorListQ = useQuery({
    queryKey: ['md', 'branch-doctor-retention', singleBranchId],
    queryFn: () => mdApi.branchDoctorRetention(singleBranchId as number),
    placeholderData: keepPreviousData,
    enabled: singleBranchId !== null,
  });

  const rows = branchListQ.data?.rows ?? [];
  const doctorData = doctorListQ.data;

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
              { value: 'list', label: singleBranchId !== null ? 'By Doctor' : 'By Branch' },
              { value: 'trend', label: 'Trend' },
            ]}
            ariaLabel="Retention view"
          />
        }
      >
        {/* Same body sizing pattern as the at-risk panel + Resource
            Utilization: 480px viewport with internal scroll if the list
            overflows. The 480px floor is reserved only in the multi-branch
            (By Branch) view, where it balances the equally-tall At-Risk
            panel on Overview; in the single-branch (By Doctor) view the
            short list hugs its content instead of leaving a tall gap. */}
        <div
          className={cn(
            'max-h-[480px] overflow-y-auto pr-1',
            singleBranchId === null && 'min-h-[480px]',
          )}
        >
          {view === 'trend' ? (
            <RetentionTrendView singleBranchId={singleBranchId} />
          ) : singleBranchId !== null ? (
            doctorListQ.isLoading ? (
              <div className="space-y-1.5">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-6 w-full" />
                ))}
              </div>
            ) : !doctorData || doctorData.rows.filter((r) => r.cohort_count > 0).length === 0 ? (
              <MdEmpty>No doctor cohort in the matured window for this branch</MdEmpty>
            ) : (
              <DoctorRetentionList
                rows={doctorData.rows}
                totals={doctorData.totals}
                branchName={doctorData.branch_name}
              />
            )
          ) : branchListQ.isLoading ? (
            <div className="space-y-1.5">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-6 w-full" />
              ))}
            </div>
          ) : rows.length === 0 ? (
            <MdEmpty>No patient activity in cohort window</MdEmpty>
          ) : (
            <RetentionList rows={rows} />
          )}
        </div>
      </MdPanel>
    </>
  );
}

/**
 * Per-doctor retention list, used when the panel is scoped to a single
 * branch (FDM dashboard or Overview with one branch selected). Two
 * rate columns:
 *   - Branch  = patient returned for any treatment at this branch,
 *               regardless of which doctor they saw the second time
 *   - Same Dr = patient returned and was seen by the SAME doctor again
 *               (a stickiness signal for that practitioner specifically)
 *
 * Branch average renders as a totals row at the bottom of the list,
 * styled like a table footer so the eye reads "doctors above, branch
 * average below" without parsing the layout twice. Doctors with zero
 * cohort patients are filtered out — they have no signal in the
 * matured 30–60 day window.
 */
function DoctorRetentionList({
  rows,
  totals,
  branchName,
}: {
  rows: DoctorRetentionRow[];
  totals: { cohort_count: number; returned_count: number; retention_rate: number | null };
  branchName: string | null;
}) {
  const sorted = useMemo(
    () =>
      rows
        .filter((r) => r.cohort_count > 0)
        .slice()
        .sort((a, b) => (b.retention_rate ?? -1) - (a.retention_rate ?? -1)),
    [rows],
  );
  const peak = sorted.reduce((m, r) => Math.max(m, r.retention_rate ?? 0), 0);
  const axisMax = Math.max(10, Math.ceil((peak * 1.2) / 5) * 5);

  const totalsTier = rateTier(totals.retention_rate);
  const totalsPct = totals.retention_rate === null
    ? 0
    : (Math.max(0, totals.retention_rate) / axisMax) * 100;

  // Same six-column grid is reused for header / rows / totals so each
  // cell's right edge aligns vertically.
  const grid = 'grid grid-cols-[1.5rem_minmax(0,1fr)_minmax(120px,1fr)_3.5rem_3.5rem_4.5rem] gap-2';

  return (
    <div className="relative">
      <div
        className={cn(
          grid,
          'border-b border-hairline/60 pb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400',
        )}
      >
        <span>#</span>
        <span>Doctor</span>
        <span>Retention</span>
        <span
          className="text-right"
          title="Patient returned to this branch (any doctor)"
        >
          Branch
        </span>
        <span
          className="text-right"
          title="Patient returned and was seen by the SAME doctor again"
        >
          Same Dr
        </span>
        <span className="text-right">Returned</span>
      </div>
      <ul className="divide-y divide-hairline/25">
        {sorted.map((d, i) => {
          const rate = d.retention_rate;
          const sameRate = d.same_doctor_retention_rate;
          const pct = rate === null ? 0 : (Math.max(0, rate) / axisMax) * 100;
          const tier = rateTier(rate);
          return (
            <li
              key={d.doctor_id}
              className={cn(
                grid,
                'group items-center py-1.5 text-[12px] leading-[1.4] transition-colors hover:bg-slate-50/70',
              )}
              title={
                sameRate !== null
                  ? `Branch retention: ${rate?.toFixed(1) ?? '—'}% (${d.returned_count}/${d.cohort_count})\nSame-doctor retention: ${sameRate.toFixed(1)}% (${d.same_doctor_returned_count}/${d.cohort_count})`
                  : `Branch retention: ${rate?.toFixed(1) ?? '—'}% (${d.returned_count}/${d.cohort_count})`
              }
            >
              <span className="tabular-nums text-slate-400">{i + 1}</span>
              <span className="truncate font-medium text-slate-700 group-hover:text-fg">
                {d.doctor_name}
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
              <span
                className={cn(
                  'text-right tabular-nums',
                  sameRate === null ? 'text-slate-400' : 'text-slate-700',
                )}
              >
                {sameRate === null ? '—' : `${sameRate.toFixed(1)}%`}
              </span>
              <span className="text-right tabular-nums text-slate-500">
                {rate === null ? '—' : `${d.returned_count}/${d.cohort_count}`}
              </span>
            </li>
          );
        })}
      </ul>

      {/* Branch totals — table-footer styled so the row reads as a
          summary, not just another doctor. Anchored visually with a
          slightly heavier top border + slate background. */}
      <div
        className={cn(
          grid,
          'mt-1 items-center rounded-sm border-t-2 border-hairline/70 bg-slate-50/70 px-1 py-1.5 text-[12px] leading-[1.4]',
        )}
      >
        <span className="text-[12px] font-semibold tabular-nums text-slate-500">Σ</span>
        <span
          className="truncate text-[12px] font-semibold text-fg"
          title={branchName ?? 'Branch avg'}
        >
          {branchName ? stripBranchPrefix(branchName) : 'Branch avg'}
        </span>
        <div className="h-2 w-full overflow-hidden rounded-full bg-hairline/40">
          {totals.retention_rate !== null && (
            <div
              className="h-full rounded-full"
              style={{ width: `${totalsPct.toFixed(1)}%`, background: tierColor(totalsTier) }}
            />
          )}
        </div>
        <span
          className={cn(
            'text-right tabular-nums font-semibold',
            totals.retention_rate === null ? 'text-slate-400' : 'text-slate-900',
          )}
        >
          {totals.retention_rate === null ? '—' : `${totals.retention_rate.toFixed(1)}%`}
        </span>
        <span className="text-right tabular-nums text-slate-300">—</span>
        <span className="text-right tabular-nums text-slate-500">
          {totals.returned_count}/{totals.cohort_count}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-3 text-[10.5px] text-slate-400">
        <span className="flex items-center gap-1">
          <span className="inline-block size-2 rounded-full bg-emerald-500" /> Healthy {HEALTHY_LABEL}
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block size-2 rounded-full bg-amber-500" /> Check {CHECK_LABEL}
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block size-2 rounded-full bg-rose-500" /> Weak {WEAK_LABEL}
        </span>
      </div>
    </div>
  );
}

export function RetentionList({
  rows,
}: {
  rows: NewReturningRow[];
}) {
  // Track the hovered row's DOM element (not just the id) so the floating
  // card can anchor itself with viewport coordinates. The card is rendered
  // through a portal (see BranchRetentionHoverCard) instead of as a child of
  // the row — otherwise the panel's `overflow-y-auto` scroll box clips the
  // card for branches low in the list, hiding the doctors that don't fit
  // above the box's bottom edge.
  const [hovered, setHovered] = useState<{ id: number; anchor: HTMLElement } | null>(null);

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
        onMouseLeave={() => setHovered(null)}
      >
        {sorted.map((r, i) => {
          const rate = r.follow_up_rate;
          const pct = rate === null ? 0 : Math.max(0, rate) / axisMax * 100;
          const tier = rateTier(rate);
          return (
            <li
              key={r.branch_id}
              className="group grid grid-cols-[1.5rem_minmax(0,1fr)_minmax(120px,1fr)_3.5rem_4.5rem] items-center gap-2 py-1.5 text-[12px] leading-[1.4] transition-colors hover:bg-slate-50/70"
              onMouseEnter={(e) => setHovered({ id: r.branch_id, anchor: e.currentTarget })}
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
            </li>
          );
        })}
      </ul>

      {hovered && (
        <BranchRetentionHoverCard
          branchId={hovered.id}
          branchRow={sorted.find((r) => r.branch_id === hovered.id) ?? sorted[0]}
          anchor={hovered.anchor}
        />
      )}

      <div className="mt-2 flex flex-wrap items-center gap-3 text-[10.5px] text-slate-400">
        <span className="flex items-center gap-1">
          <span className="inline-block size-2 rounded-full bg-emerald-500" /> Healthy {HEALTHY_LABEL}
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block size-2 rounded-full bg-amber-500" /> Check {CHECK_LABEL}
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block size-2 rounded-full bg-rose-500" /> Weak {WEAK_LABEL}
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
  anchor,
}: {
  branchId: number;
  branchRow: NewReturningRow;
  anchor: HTMLElement;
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

  // Anchor to the hovered row's viewport rect. Open downward when there's
  // room, otherwise upward; cap the height to the available space so the
  // body scrolls internally rather than spilling off-screen. This is what
  // lets every doctor show even when the row sits near the bottom of the
  // panel's scroll box.
  const CARD_W = 300;
  const MARGIN = 6;
  const rect = anchor.getBoundingClientRect();
  const spaceBelow = window.innerHeight - rect.bottom;
  const spaceAbove = rect.top;
  const openDown = spaceBelow >= spaceAbove;
  const left = Math.max(
    8,
    Math.min(rect.right - CARD_W, window.innerWidth - CARD_W - 8),
  );
  const maxHeight = Math.max(160, (openDown ? spaceBelow : spaceAbove) - MARGIN - 8);
  const style: CSSProperties = {
    position: 'fixed',
    left,
    width: CARD_W,
    maxHeight,
    ...(openDown
      ? { top: rect.bottom + MARGIN }
      : { bottom: window.innerHeight - rect.top + MARGIN }),
  };

  return createPortal(
    <div
      className="pointer-events-none z-50 flex flex-col overflow-hidden rounded-lg border border-hairline bg-white text-[11px] shadow-[0_8px_24px_rgb(15_23_42/0.12)]"
      style={style}
      role="tooltip"
    >
      <div className="flex shrink-0 items-baseline justify-between gap-3 border-b border-hairline/60 bg-slate-50/70 px-2.5 py-1.5">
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

      <div className="flex-1 overflow-y-auto px-2.5 py-1.5">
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
    </div>,
    document.body,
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
  if (rate >= HEALTHY_THRESHOLD) return 'healthy';
  if (rate >= CHECK_THRESHOLD) return 'check';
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

function RetentionTrendView({ singleBranchId }: { singleBranchId: number | null }) {
  // Single-branch scope swaps to the per-doctor variant — same grid
  // styling, doctors as rows, the branch-level trend renders as the
  // pool/totals row at the bottom for comparison.
  if (singleBranchId !== null) {
    return <DoctorRetentionTrendView branchId={singleBranchId} />;
  }
  return <CompanyRetentionTrendView />;
}

function CompanyRetentionTrendView() {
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

/**
 * Per-doctor monthly retention trend for a single branch. Reuses the
 * same `BranchRetentionTrendGrid` component but adapts the doctor
 * rows to its row shape — the visual rhythm is identical to the
 * company view, just with doctors instead of branches and a
 * branch-average pool row instead of "Pool (all branches)".
 */
function DoctorRetentionTrendView({ branchId }: { branchId: number }) {
  const q = useQuery({
    queryKey: ['md', 'branch-doctor-retention-trend', branchId, TREND_MONTHS],
    queryFn: () => mdApi.branchDoctorRetentionTrend(branchId, TREND_MONTHS),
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
    return <MdEmpty>Doctor retention trend unavailable</MdEmpty>;
  }

  const data = q.data;
  if (!data || data.rows.length === 0) {
    return <MdEmpty>No doctor cohort history for this branch</MdEmpty>;
  }

  // Adapt doctor rows to BranchTrendRow shape so we can reuse the
  // existing grid. doctor_id stands in for branch_id (just used as a
  // stable list key) and doctor_name stands in for the row label.
  const adapted = data.rows.map((r) => ({
    branch_id: r.doctor_id,
    branch_name: r.doctor_name,
    points: r.points,
  }));

  const poolLabel = data.branch_name ? stripBranchPrefix(data.branch_name) : 'Branch avg';

  return (
    <div className="-mt-1 flex flex-col">
      <BranchRetentionTrendGrid
        months={TREND_MONTHS}
        branches={adapted}
        pool={data.branch_pool}
        rowLabel="Doctor"
        poolLabel={poolLabel}
      />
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
  rowLabel = 'Branch',
  poolLabel = 'Pool (all branches)',
}: {
  months: number;
  branches: BranchTrendRow[];
  pool: RetentionTrendPoint[];
  /** Column header for the row name — overridable so the same grid
   *  serves "Branch" for company view and "Doctor" for branch view. */
  rowLabel?: string;
  /** Label used on the pool/totals row at the bottom. */
  poolLabel?: string;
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
    branch_name: poolLabel,
    points: pool,
  };

  return (
    <div className="mt-1 flex flex-col">
      <div className="grid grid-cols-[1.5rem_minmax(0,1fr)_minmax(0,1fr)_3.5rem_4.5rem] items-center gap-2 border-b border-hairline/60 pb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
        <span>#</span>
        <span>{rowLabel}</span>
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

      <div className="mt-2 flex flex-wrap items-center gap-3 text-[10.5px] text-slate-400">
        <span className="flex items-center gap-1">
          <span className="inline-block size-2 rounded-full bg-emerald-500" /> Healthy {HEALTHY_LABEL}
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block size-2 rounded-full bg-amber-500" /> Check {CHECK_LABEL}
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block size-2 rounded-full bg-rose-500" /> Weak {WEAK_LABEL}
        </span>
      </div>
    </div>
  );
}

type ChartRow = RetentionTrendPoint & {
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
  // Every point is fully matured by construction — the cohort is
  // patients treated 30–60 days before the month-end anchor, so every
  // member has had ≥30 days to rebook. There's no "in progress" point;
  // the latest bar reads the same way as every other bar.
  const latest = branch.points.length > 0 ? branch.points[branch.points.length - 1] : null;
  const previous = branch.points.length > 1 ? branch.points[branch.points.length - 2] : null;
  const peakMonth = branch.points.reduce<RetentionTrendPoint | null>((max, p) => {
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

  const shortName = stripBranchPrefix(branch.branch_name);

  return (
    <li
      className={cn(
        'grid grid-cols-[1.5rem_minmax(0,1fr)_minmax(0,1fr)_3.5rem_4.5rem] items-center gap-2 py-1.5 text-[12px] leading-[1.4]',
        isPool && 'bg-slate-50/60 rounded-sm px-1',
      )}
    >
      <span
        className={cn(
          'tabular-nums',
          isPool ? 'font-semibold text-slate-500' : 'text-slate-400',
        )}
      >
        {isPool ? 'Σ' : rank}
      </span>
      <span
        className={cn(
          'truncate',
          isPool ? 'font-semibold text-fg' : 'font-medium text-slate-700',
        )}
        title={branch.branch_name}
      >
        {shortName}
      </span>
      <div style={{ width: '100%', height: 14 }}>
        <ResponsiveContainer>
          <BarChart data={rows} margin={{ top: 1, right: 2, bottom: 0, left: 0 }} barCategoryGap="22%">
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
            <Bar dataKey="pct_display" radius={[2, 2, 0, 0]} maxBarSize={10} isAnimationActive={false}>
              {rows.map((r) => (
                <Cell key={r.month} fill={bandFill(r.rate)} />
              ))}
            </Bar>
            <Bar
              dataKey="placeholder_display"
              radius={[1, 1, 0, 0]}
              maxBarSize={10}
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
          latestRate === null ? 'text-slate-400' : bandTextClass(latestRate),
        )}
        title={latest ? `${formatMonthLabel(latest.month)} — ${latest.returned}/${latest.cohort} returned` : 'No completed month yet'}
      >
        {latestRate === null ? '—' : `${latestRate.toFixed(1)}%`}
      </span>
      <span
        className={cn(
          'text-right font-semibold tabular-nums',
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
        {row.rate === null ? '—' : `${row.rate.toFixed(1)}%`}
      </span>
      <span className="mx-1 text-slate-300">·</span>
      <span className="text-slate-500">
        {row.returned}/{row.cohort}
      </span>
      {row.is_peak && (
        <>
          <span className="mx-1 text-slate-300">·</span>
          <span className="text-indigo-700">peak</span>
        </>
      )}
    </div>
  );
}

function bandTextClass(rate: number): string {
  if (rate >= HEALTHY_THRESHOLD) return 'text-emerald-600';
  if (rate >= CHECK_THRESHOLD) return 'text-amber-600';
  return 'text-rose-600';
}

/**
 * Retention bands — same thresholds as the By-Branch tier helper so
 * the two views agree on "healthy". Edit `HEALTHY_THRESHOLD` /
 * `CHECK_THRESHOLD` at the top of the file to retune.
 */
function bandFill(rate: number | null): string {
  if (rate === null) return '#e2e8f0';
  if (rate >= HEALTHY_THRESHOLD) return '#10b981';
  if (rate >= CHECK_THRESHOLD) return '#f59e0b';
  return '#fb7185';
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
