import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { mdApi } from '@/lib/management-dashboard/api';
import { periodLabel, stripBranchPrefix } from '@/lib/management-dashboard/format';
import { useSingleBranchScope } from '@/lib/management-dashboard/use-single-branch-scope';
import type {
  BranchFeedbackResponse,
  BranchFeedbackRow,
  DoctorFeedbackRow,
  FeedbackTrendPoint,
} from '@/lib/management-dashboard/types';
import { MdEmpty, MdPanel } from '../shared/panel';
import { ViewToggle } from '../shared/view-toggle';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';

type View = 'list' | 'trend';

const TREND_MONTHS = 6;

/**
 * Single source of truth for feedback-rating bands. Used by every
 * helper in this file (tier colour, text colour, verdict, legend
 * labels) so the snapshot bars, the trend sparkline, and the hover
 * card all agree on "what's healthy". Tweak these thresholds to
 * retune the bands across both views.
 *
 *   ≥ EXCELLENT_THRESHOLD → green / "excellent"
 *   ≥ STRONG_THRESHOLD    → indigo / "strong"
 *   ≥ MIXED_THRESHOLD     → amber / "mixed"
 *   <  MIXED_THRESHOLD    → red / "weak"
 */
const EXCELLENT_THRESHOLD = 9.5;
const STRONG_THRESHOLD = 9.0;
const MIXED_THRESHOLD = 8.5;
const EXCELLENT_LABEL = `≥ ${EXCELLENT_THRESHOLD}`;
const STRONG_LABEL = `${STRONG_THRESHOLD}–${EXCELLENT_THRESHOLD}`;
const MIXED_LABEL = `${MIXED_THRESHOLD}–${STRONG_THRESHOLD}`;
const WEAK_LABEL = `< ${MIXED_THRESHOLD}`;

/**
 * Branch-wise feedback score — horizontal bars, one per branch, showing
 * average patient feedback (1–10) plus coverage (feedback-on-treatments ÷
 * arrived treatments) over the selected date range. Hover on a bar to see
 * the doctor-level breakdown for that branch.
 *
 * Single-branch scope (e.g. FDM) auto-swaps to the per-doctor variant —
 * same chart styling, doctors as rows, the branch-level number lives in
 * the footer. The drill-down hovercard is unnecessary in that mode (the
 * doctors *are* the rows), so the bar becomes a simpler tooltip.
 *
 * X-axis floor is lowest-score-minus-1 (not zero) so small inter-row
 * differences are legible. Rows with zero feedback are excluded from the
 * floor calc so an empty row doesn't drag the axis back to 0.
 */
export function BranchFeedbackPanel() {
  const { committed, state, singleBranchId } = useSingleBranchScope();
  const [view, setView] = useState<View>('list');

  const branchQ = useQuery({
    enabled: singleBranchId === null,
    queryKey: ['md', 'branch-feedback', committed],
    queryFn: () => mdApi.branchFeedback(committed),
    placeholderData: keepPreviousData,
  });

  const doctorScopeQ = useQuery({
    enabled: singleBranchId !== null,
    queryKey: ['md', 'branch-doctor-feedback', singleBranchId, committed],
    queryFn: () => mdApi.branchDoctorFeedback(committed, singleBranchId as number),
    placeholderData: keepPreviousData,
  });

  const isLoading = singleBranchId === null ? branchQ.isLoading : doctorScopeQ.isLoading;

  // Both modes feed the same chart pipeline — shape doctor rows into the
  // BranchFeedbackRow contract (id + name + the same numeric fields) so
  // computeChartData and the bar render don't need to branch on mode.
  const rows: BranchFeedbackRow[] = useMemo(() => {
    if (singleBranchId === null) return branchQ.data?.rows ?? [];
    const doctorRows = doctorScopeQ.data?.rows ?? [];
    return doctorRows.map((d) => ({
      branch_id: d.doctor_id,
      branch_name: d.doctor_name,
      avg_rating: d.avg_rating,
      total_feedback: d.total_feedback,
      treatment_count: d.treatment_count,
      coverage_pct: d.coverage_pct,
    }));
  }, [singleBranchId, branchQ.data?.rows, doctorScopeQ.data?.rows]);

  const coverage = singleBranchId === null ? branchQ.data?.coverage : doctorScopeQ.data?.coverage;

  const [hoveredBranchId, setHoveredBranchId] = useState<number | null>(null);

  // Doctor breakdown for the currently-hovered branch — only relevant in
  // multi-branch mode. The single-branch view already has doctors as the
  // bar rows, so there's nothing to drill into.
  const doctorQ = useQuery({
    enabled: singleBranchId === null && hoveredBranchId !== null,
    queryKey: ['md', 'branch-doctor-feedback', hoveredBranchId, committed],
    queryFn: () => mdApi.branchDoctorFeedback(committed, hoveredBranchId as number),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

  const { chartRows, xMin, weightedAvg, totalCount } = useMemo(
    () => computeChartData(rows),
    [rows],
  );

  const barHeight = 26;
  const chartHeight = Math.max(180, chartRows.length * barHeight + 48);

  return (
    <MdPanel
      title="Branch Feedback Score"
      actions={
        <div className="flex items-center gap-2">
          <span className="text-12 font-medium text-fg-subtle">
            {view === 'trend' ? `Last ${TREND_MONTHS} months` : periodLabel(state.from, state.to)}
          </span>
          <ViewToggle
            value={view}
            onChange={setView}
            options={[
              { value: 'list', label: singleBranchId !== null ? 'By Doctor' : 'By Branch' },
              { value: 'trend', label: 'Trend' },
            ]}
          />
        </div>
      }
    >
      {view === 'trend' ? (
        <FeedbackTrendView singleBranchId={singleBranchId} multiBranchScope={committed.branches} />
      ) : isLoading ? (
        <Skeleton className="h-[220px] w-full" />
      ) : chartRows.length === 0 ? (
        <MdEmpty>No feedback in range</MdEmpty>
      ) : (
        <>
          <div style={{ width: '100%', height: chartHeight }}>
            <ResponsiveContainer>
              <BarChart
                data={chartRows}
                layout="vertical"
                margin={{ top: 4, right: 96, bottom: 4, left: 4 }}
                barCategoryGap={4}
              >
                <CartesianGrid stroke="#f1f5f9" strokeDasharray="2 4" horizontal={false} />
                <XAxis
                  type="number"
                  domain={[xMin, 10]}
                  ticks={buildTicks(xMin)}
                  tick={{ fontSize: 10.5, fill: '#94a3b8' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="short_name"
                  tick={{ fontSize: 11, fill: '#334155' }}
                  axisLine={false}
                  tickLine={false}
                  width={140}
                  interval={0}
                />
                <Tooltip
                  cursor={{ fill: '#f8fafc' }}
                  wrapperStyle={{ outline: 'none', zIndex: 30 }}
                  offset={16}
                  allowEscapeViewBox={{ x: true, y: true }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const row = payload[0]?.payload as ChartRow | undefined;
                    if (!row) return null;
                    if (singleBranchId !== null) {
                      return <SimpleScoreTooltip row={row} label="Doctor" />;
                    }
                    const isCurrent = row.branch_id === hoveredBranchId;
                    return (
                      <DoctorHoverCard
                        row={row}
                        doctors={isCurrent ? doctorQ.data?.rows ?? [] : []}
                        loading={isCurrent && doctorQ.isLoading}
                      />
                    );
                  }}
                />
                <Bar
                  dataKey="avg_rating"
                  radius={[0, 4, 4, 0]}
                  isAnimationActive={false}
                  maxBarSize={18}
                  onMouseEnter={(data: unknown) => {
                    if (singleBranchId !== null) return;
                    if (
                      typeof data === 'object' &&
                      data !== null &&
                      'branch_id' in data &&
                      typeof (data as { branch_id: unknown }).branch_id === 'number'
                    ) {
                      const branchId = (data as { branch_id: number }).branch_id;
                      if (branchId) setHoveredBranchId(branchId);
                    }
                  }}
                >
                  {chartRows.map((r) => (
                    <Cell key={r.branch_id} fill={scoreTierColor(r.avg_rating, r.total_feedback)} />
                  ))}
                  <LabelList
                    dataKey="score_label"
                    position="right"
                    content={(props) => {
                      const { x, y, width, height, value } = props as {
                        x: number;
                        y: number;
                        width: number;
                        height: number;
                        value: string;
                      };
                      if (!value || value === '—') {
                        return (
                          <text
                            x={x + width + 6}
                            y={y + height / 2}
                            dy={4}
                            fontSize={11}
                            fill="#94a3b8"
                            fontWeight={600}
                          >
                            —
                          </text>
                        );
                      }
                      const [score, count] = String(value).split(' · ');
                      return (
                        <text
                          x={x + width + 6}
                          y={y + height / 2}
                          dy={4}
                        >
                          <tspan fontSize={11} fill="#0f172a" fontWeight={600}>
                            {score}
                          </tspan>
                          {count ? (
                            <>
                              <tspan fontSize={11} fill="#cbd5e1" fontWeight={400}>
                                {'   '}
                              </tspan>
                              <tspan fontSize={9.5} fill="#94a3b8" fontWeight={500}>
                                {count}
                              </tspan>
                            </>
                          ) : null}
                        </text>
                      );
                    }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-hairline/60 pt-2 text-12 text-fg-subtle">
            {totalCount > 0 && (
              <span>
                Overall{' '}
                <span className="font-semibold text-fg">{weightedAvg.toFixed(2)}</span>
                <span>
                  {' / 10 · '}
                  {chartRows.length}{' '}
                  {singleBranchId !== null
                    ? `doctor${chartRows.length === 1 ? '' : 's'}`
                    : `branch${chartRows.length === 1 ? '' : 'es'}`}
                </span>
              </span>
            )}
            <span>{coverageSummary(coverage)}</span>
          </div>
        </>
      )}
    </MdPanel>
  );
}

type ChartRow = BranchFeedbackRow & { short_name: string; score_label: string };

/**
 * Compact tooltip used in single-branch mode where each bar is a doctor.
 * The full DoctorHoverCard isn't useful — there's nothing to drill into,
 * the rows themselves *are* the doctors. Just a tidy score + cohort.
 */
function SimpleScoreTooltip({ row, label }: { row: ChartRow; label: string }) {
  const rated = row.total_feedback > 0;
  return (
    <div className="rounded-md border border-hairline bg-elevated px-2.5 py-1.5 text-12 tabular-nums shadow-[0_4px_12px_rgb(15_23_42/0.10)]">
      <div className="text-11 font-semibold uppercase tracking-[0.08em] text-fg-subtle">
        {label}
      </div>
      <div className="mt-0.5 max-w-[220px] truncate text-12p5 font-semibold text-fg">
        {row.branch_name}
      </div>
      <div className="mt-1 flex items-baseline gap-2">
        <span className={`text-14 font-semibold leading-none ${rated ? scoreTierClass(row.avg_rating) : 'text-fg-subtle'}`}>
          {rated ? row.avg_rating.toFixed(2) : '—'}
          <span className="ml-0.5 text-11 font-medium text-fg-subtle">/10</span>
        </span>
        <span className="text-11 text-fg-subtle">
          {row.coverage_pct !== null
            ? `${row.total_feedback}/${row.treatment_count} · ${row.coverage_pct.toFixed(1)}%`
            : 'no procedures'}
        </span>
      </div>
    </div>
  );
}

function DoctorHoverCard({
  row,
  doctors,
  loading,
}: {
  row: ChartRow;
  doctors: DoctorFeedbackRow[];
  loading: boolean;
}) {
  const name = row.branch_name.replace(/^\s*cutera\s+/i, '').trim() || row.branch_name;
  const rated = doctors.filter((d) => d.total_feedback > 0);
  const shown = rated.slice(0, 8);
  const extra = rated.length - shown.length;
  const branchRated = row.total_feedback > 0;

  return (
    <div className="min-w-[300px] max-w-[340px] overflow-hidden rounded-lg border border-hairline bg-elevated text-12 shadow-[0_8px_24px_rgb(15_23_42/0.12)]">
      <div className="flex items-center justify-between gap-3 border-b border-hairline/60 bg-surface/70 px-3 py-2">
        <div className="min-w-0">
          <div className="truncate text-13 font-semibold text-fg">{name}</div>
          <div className="text-11 uppercase tracking-[0.08em] text-fg-subtle">
            Doctor breakdown
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className={`text-15 font-semibold leading-none ${branchRated ? scoreTierClass(row.avg_rating) : 'text-fg-subtle'}`}>
            {branchRated ? row.avg_rating.toFixed(2) : '—'}
            <span className="ml-0.5 text-11 font-medium text-fg-subtle">/10</span>
          </div>
          <div className="mt-1 text-11 text-fg-subtle tabular-nums">
            {row.coverage_pct !== null
              ? `${row.total_feedback}/${row.treatment_count} · ${row.coverage_pct.toFixed(1)}%`
              : 'no procedures'}
          </div>
        </div>
      </div>

      <div className="px-3 py-2">
        {loading ? (
          <div className="space-y-1.5">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-4 w-full" />
            ))}
          </div>
        ) : rated.length === 0 ? (
          <div className="py-3 text-center text-fg-subtle">No doctor feedback in range</div>
        ) : (
          <>
            <div className="mb-1 grid grid-cols-[1rem_minmax(0,1fr)_2.75rem_3rem] gap-2 text-11 font-semibold uppercase tracking-[0.08em] text-fg-subtle">
              <span>#</span>
              <span>Doctor</span>
              <span className="text-right">Score</span>
              <span className="text-right">Coverage</span>
            </div>
            <ul className="divide-y divide-hairline/40">
              {shown.map((d, i) => (
                <li
                  key={d.doctor_id}
                  className="grid grid-cols-[1rem_minmax(0,1fr)_2.75rem_3rem] items-center gap-2 py-1 tabular-nums"
                >
                  <span className="text-fg-subtle">{i + 1}</span>
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span
                      className="size-1.5 shrink-0 rounded-full"
                      style={{ background: scoreTierColor(d.avg_rating, d.total_feedback) }}
                    />
                    <span className="truncate font-medium text-fg" title={d.doctor_name}>
                      {d.doctor_name}
                    </span>
                  </span>
                  <span className={`text-right font-semibold ${scoreTierClass(d.avg_rating)}`}>
                    {d.avg_rating.toFixed(2)}
                  </span>
                  <span className="text-right text-fg">
                    {d.total_feedback}
                    <span className="text-fg-subtle">/{d.treatment_count}</span>
                  </span>
                </li>
              ))}
            </ul>
            {extra > 0 && (
              <div className="mt-1.5 border-t border-hairline/40 pt-1.5 text-center text-fg-subtle">
                +{extra} more doctor{extra === 1 ? '' : 's'}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function computeChartData(rows: BranchFeedbackRow[]): {
  chartRows: ChartRow[];
  xMin: number;
  weightedAvg: number;
  totalCount: number;
} {
  if (rows.length === 0) {
    return { chartRows: [], xMin: 0, weightedAvg: 0, totalCount: 0 };
  }

  const rated = rows.filter((r) => r.total_feedback > 0);
  const lowest = rated.length > 0 ? Math.min(...rated.map((r) => r.avg_rating)) : 0;
  // Baseline = half a point below the lowest score, snapped down to the
  // nearest 0.5 (so the chart emphasises spread rather than absolute 0).
  const xMin = Math.max(0, Math.min(9.5, Math.floor((lowest - 0.5) * 2) / 2));

  const totalCount = rated.reduce((sum, r) => sum + r.total_feedback, 0);
  const weightedAvg =
    totalCount > 0
      ? rated.reduce((sum, r) => sum + r.avg_rating * r.total_feedback, 0) / totalCount
      : 0;

  const chartRows: ChartRow[] = rows.map((r, i) => {
    const stripped = r.branch_name.replace(/^\s*cutera\s+/i, '').trim() || r.branch_name;
    const short = stripped.length > 20 ? `${stripped.slice(0, 19)}…` : stripped;
    const score =
      r.total_feedback > 0
        ? `${r.avg_rating.toFixed(2)} · ${r.total_feedback}/${r.treatment_count}`
        : '—';
    return { ...r, short_name: `#${i + 1}  ${short}`, score_label: score };
  });

  return { chartRows, xMin, weightedAvg, totalCount };
}

function coverageSummary(coverage: BranchFeedbackResponse['coverage'] | undefined): string {
  if (!coverage || coverage.total_treatments === 0) return 'No procedures in range';
  const { total_treatment_feedback, total_treatments, percentage } = coverage;
  const pct = percentage !== null ? `${percentage.toFixed(1)}%` : '—';
  return `${total_treatment_feedback.toLocaleString()} of ${total_treatments.toLocaleString()} procedures · ${pct} coverage`;
}

function buildTicks(min: number): number[] {
  const ticks: number[] = [];
  for (let v = min; v <= 10 + 1e-9; v += 0.5) {
    ticks.push(Math.round(v * 2) / 2);
  }
  return ticks;
}

function scoreTierColor(avg: number, total: number): string {
  if (total === 0) return '#e2e8f0';
  if (avg >= EXCELLENT_THRESHOLD) return '#10b981';
  if (avg >= STRONG_THRESHOLD) return '#6366f1';
  if (avg >= MIXED_THRESHOLD) return '#f59e0b';
  return '#ef4444';
}

function scoreTierClass(avg: number): string {
  if (avg >= EXCELLENT_THRESHOLD) return 'text-emerald-600';
  if (avg >= STRONG_THRESHOLD) return 'text-indigo-600';
  if (avg >= MIXED_THRESHOLD) return 'text-amber-600';
  return 'text-red-600';
}

// =============================================================================
// Trend view — N-month rolling avg-rating sparkline per branch / doctor
// =============================================================================

/**
 * Trend tab — auto-swaps source based on scope:
 *   - multi-branch  → branchFeedbackTrend  (rows are branches, pool is the aggregate)
 *   - single-branch → branchDoctorFeedbackTrend (rows are active doctors,
 *                      pool is the branch-level series so the operator
 *                      can compare each doctor against the branch line)
 *
 * Layout mirrors the retention Trend exactly so the two panels feel
 * like the same surface with a different number on the axis. Same
 * column widths, same row paddings, same legend treatment.
 */
function FeedbackTrendView({
  singleBranchId,
  multiBranchScope,
}: {
  singleBranchId: number | null;
  multiBranchScope: number[] | undefined;
}) {
  if (singleBranchId !== null) {
    return <DoctorFeedbackTrendView branchId={singleBranchId} />;
  }
  return <BranchFeedbackTrendView branches={multiBranchScope ?? []} />;
}

type TrendRow = {
  id: number;
  name: string;
  points: FeedbackTrendPoint[];
};

function BranchFeedbackTrendView({ branches }: { branches: number[] }) {
  const q = useQuery({
    queryKey: ['md', 'branch-feedback-trend', branches, TREND_MONTHS],
    queryFn: () => mdApi.branchFeedbackTrend(TREND_MONTHS, branches),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });

  if (q.isLoading) return <Skeleton className="h-[220px] w-full" />;
  if (!q.data || q.data.rows.length === 0) {
    return <MdEmpty>No feedback in range</MdEmpty>;
  }

  const rows: TrendRow[] = q.data.rows.map((r) => ({
    id: r.branch_id,
    name: stripBranchPrefix(r.branch_name),
    points: r.points,
  }));
  const poolName = 'All branches';

  return (
    <FeedbackTrendGrid
      rows={rows}
      pool={q.data.pool}
      poolName={poolName}
      rowLabel="Branch"
    />
  );
}

function DoctorFeedbackTrendView({ branchId }: { branchId: number }) {
  const q = useQuery({
    queryKey: ['md', 'branch-doctor-feedback-trend', branchId, TREND_MONTHS],
    queryFn: () => mdApi.branchDoctorFeedbackTrend(branchId, TREND_MONTHS),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });

  if (q.isLoading) return <Skeleton className="h-[220px] w-full" />;
  if (!q.data || q.data.rows.length === 0) {
    return <MdEmpty>No feedback in range</MdEmpty>;
  }

  const rows: TrendRow[] = q.data.rows.map((r) => ({
    id: r.doctor_id,
    name: r.doctor_name,
    points: r.points,
  }));
  const poolName = q.data.branch_name ? stripBranchPrefix(q.data.branch_name) : 'Branch avg';

  return (
    <FeedbackTrendGrid
      rows={rows}
      pool={q.data.branch_pool}
      poolName={poolName}
      rowLabel="Doctor"
    />
  );
}

function FeedbackTrendGrid({
  rows,
  pool,
  poolName,
  rowLabel,
}: {
  rows: TrendRow[];
  pool: FeedbackTrendPoint[];
  poolName: string;
  rowLabel: string;
}) {
  // Y-axis floor = half a point below the lowest plotted rating across
  // the whole window so small drifts read at a glance. Ignore null /
  // zero-count points so an empty month doesn't pull the axis to 0.
  const allRatings: number[] = [];
  for (const r of rows) {
    for (const p of r.points) {
      if (p.avg_rating !== null && p.total_feedback > 0) allRatings.push(p.avg_rating);
    }
  }
  for (const p of pool) {
    if (p.avg_rating !== null && p.total_feedback > 0) allRatings.push(p.avg_rating);
  }
  const lowest = allRatings.length > 0 ? Math.min(...allRatings) : 8;
  const yMin = Math.max(0, Math.min(9.5, Math.floor((lowest - 0.5) * 2) / 2));
  const yMax = 10;

  const sortedRows = [...rows].sort((a, b) => {
    const lastA = a.points[a.points.length - 1]?.avg_rating ?? -1;
    const lastB = b.points[b.points.length - 1]?.avg_rating ?? -1;
    return lastB - lastA;
  });

  const poolRow: TrendRow = { id: 0, name: poolName, points: pool };

  return (
    <div className="mt-1 flex flex-col">
      <div className="grid grid-cols-[1.5rem_minmax(0,1fr)_minmax(0,1fr)_3.5rem_4.5rem] items-center gap-2 border-b border-hairline/60 pb-1 text-11 font-semibold uppercase tracking-[0.08em] text-fg-subtle">
        <span>#</span>
        <span>{rowLabel}</span>
        <span>{TREND_MONTHS}-month trend</span>
        <span className="text-right" title="Latest completed month's avg rating">
          Latest
        </span>
        <span className="text-right" title="MoM — latest month vs previous, in points">
          ΔMoM
        </span>
      </div>

      <div className="max-h-[380px] overflow-y-auto pr-1">
        <ul className="divide-y divide-hairline/25">
          {sortedRows.map((r, i) => (
            <FeedbackTrendRow key={r.id} row={r} rank={i + 1} yMin={yMin} yMax={yMax} />
          ))}
        </ul>
      </div>

      {pool.length > 0 && (
        <div className="mt-1 border-t-2 border-hairline/70">
          <FeedbackTrendRow row={poolRow} rank={0} yMin={yMin} yMax={yMax} isPool />
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-3 text-11 text-fg-subtle">
        <span className="flex items-center gap-1">
          <span className="inline-block size-2 rounded-full bg-emerald-500" /> {EXCELLENT_LABEL}
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block size-2 rounded-full bg-indigo-500" /> {STRONG_LABEL}
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block size-2 rounded-full bg-amber-500" /> {MIXED_LABEL}
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block size-2 rounded-full bg-red-500" /> {WEAK_LABEL}
        </span>
      </div>
    </div>
  );
}

function FeedbackTrendRow({
  row,
  rank,
  yMin,
  yMax,
  isPool = false,
}: {
  row: TrendRow;
  rank: number;
  yMin: number;
  yMax: number;
  isPool?: boolean;
}) {
  const latest = row.points.length > 0 ? row.points[row.points.length - 1] : null;
  const previous = row.points.length > 1 ? row.points[row.points.length - 2] : null;
  const latestRate = latest?.avg_rating ?? null;
  const deltaPts =
    latest && previous && latest.avg_rating !== null && previous.avg_rating !== null
      ? latest.avg_rating - previous.avg_rating
      : null;

  // Each bar's pct is rendered against the [yMin, yMax] window. Plain
  // flex bars instead of recharts — one less wrapper, less reflow.
  const span = Math.max(0.0001, yMax - yMin);
  const cells = row.points.map((p) => {
    const rated = p.avg_rating !== null && p.total_feedback > 0;
    const pct = rated
      ? Math.max(0, Math.min(100, ((p.avg_rating! - yMin) / span) * 100))
      : 0;
    return { ...p, pct, rated };
  });

  // Hover state — fixed-positioned tooltip so it escapes the scroll
  // container's overflow clipping. Without this, the first few rows
  // would have their tooltips eaten by `overflow-y-auto` above.
  const [hovered, setHovered] = useState<{
    idx: number;
    x: number;
    y: number;
  } | null>(null);
  const hoveredCell = hovered !== null ? cells[hovered.idx] : null;
  const hoveredPrev =
    hovered !== null && hovered.idx > 0 ? cells[hovered.idx - 1] : null;

  return (
    <li
      className={cn(
        'grid grid-cols-[1.5rem_minmax(0,1fr)_minmax(0,1fr)_3.5rem_4.5rem] items-center gap-2 py-1.5 text-12 leading-[1.4]',
        isPool && 'bg-surface/60 rounded-sm px-1',
      )}
    >
      <span
        className={cn(
          'tabular-nums',
          isPool ? 'font-semibold text-fg-subtle' : 'text-fg-subtle',
        )}
      >
        {isPool ? 'Σ' : rank}
      </span>
      <span
        className={cn(
          'truncate',
          isPool ? 'font-semibold text-fg' : 'font-medium text-fg-muted',
        )}
        title={row.name}
      >
        {row.name}
      </span>
      <div className="flex h-[14px] items-end gap-[2px]">
        {cells.map((c, i) => (
          <span
            key={c.month}
            className="flex-1 rounded-sm transition-opacity"
            style={{
              height: c.rated ? `${c.pct}%` : '8%',
              minHeight: c.rated ? 2 : 1,
              background: c.rated
                ? scoreTierColor(c.avg_rating ?? 0, c.total_feedback)
                : '#e2e8f0',
              opacity:
                hovered !== null && hovered.idx !== i ? 0.45 : c.rated ? 1 : 0.4,
            }}
            onMouseEnter={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              setHovered({
                idx: i,
                x: rect.left + rect.width / 2,
                y: rect.top,
              });
            }}
            onMouseLeave={() => setHovered(null)}
          />
        ))}
      </div>
      {hovered && hoveredCell && (
        <FeedbackBarTooltip
          x={hovered.x}
          y={hovered.y}
          month={hoveredCell.month}
          rated={hoveredCell.rated}
          rating={hoveredCell.avg_rating ?? null}
          count={hoveredCell.total_feedback}
          previousRating={hoveredPrev?.avg_rating ?? null}
          previousMonth={hoveredPrev?.month ?? null}
          rowName={row.name}
        />
      )}
      <span
        className={cn(
          'text-right font-semibold tabular-nums',
          latestRate === null ? 'text-fg-subtle' : scoreTierClass(latestRate),
        )}
        title={
          latest && latestRate !== null
            ? `${formatMonthLabel(latest.month)} · ${latestRate.toFixed(2)} (n=${latest.total_feedback})`
            : 'No feedback in latest month'
        }
      >
        {latestRate === null ? '—' : latestRate.toFixed(2)}
      </span>
      <span
        className={cn(
          'text-right font-semibold tabular-nums',
          deltaPts === null
            ? 'text-fg-subtle'
            : deltaPts > 0
              ? 'text-emerald-600'
              : deltaPts < 0
                ? 'text-rose-600'
                : 'text-fg-subtle',
        )}
        title="MoM — latest month minus previous month, in rating points"
      >
        {deltaPts === null
          ? '—'
          : `${deltaPts > 0 ? '+' : ''}${deltaPts.toFixed(2)}`}
      </span>
    </li>
  );
}

/**
 * Bar hover tooltip — fixed-positioned so it escapes the scroll
 * container's overflow clipping. Tells the story behind a single bar:
 * which month, the rating + sample size, the trend direction vs the
 * prior month, and a one-word verdict (excellent / strong / mixed /
 * weak) so a glance is enough.
 */
function FeedbackBarTooltip({
  x,
  y,
  month,
  rated,
  rating,
  count,
  previousRating,
  previousMonth,
  rowName,
}: {
  x: number;
  y: number;
  month: string;
  rated: boolean;
  rating: number | null;
  count: number;
  previousRating: number | null;
  previousMonth: string | null;
  rowName: string;
}) {
  const delta = rated && rating !== null && previousRating !== null
    ? rating - previousRating
    : null;
  const verdict = rated && rating !== null ? scoreVerdict(rating) : null;
  const cohortNote = rated
    ? count < 5
      ? ` · low signal (${count} feedback${count === 1 ? '' : 's'})`
      : ''
    : '';

  return (
    <div
      className="pointer-events-none fixed z-50 min-w-[180px] max-w-[260px] rounded-md border border-hairline/70 bg-elevated/95 px-2.5 py-1.5 text-12 leading-tight tabular-nums shadow-[0_6px_18px_rgb(15_23_42/0.12)] backdrop-blur"
      style={{
        left: x,
        top: y,
        transform: 'translate(-50%, calc(-100% - 8px))',
      }}
    >
      <div className="flex items-baseline justify-between gap-3 text-11 uppercase tracking-[0.06em] text-fg-subtle">
        <span className="truncate font-semibold text-fg-subtle" title={rowName}>
          {rowName}
        </span>
        <span>{formatMonthLabel(month)}</span>
      </div>
      {rated && rating !== null ? (
        <>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className={cn('text-15 font-semibold leading-none', scoreTierClass(rating))}>
              {rating.toFixed(2)}
              <span className="ml-0.5 text-11 font-medium text-fg-subtle">/10</span>
            </span>
            {verdict && (
              <span className="text-11 font-medium text-fg-subtle">{verdict}</span>
            )}
          </div>
          <div className="mt-1 text-11 text-fg-subtle">
            {count} feedback{count === 1 ? '' : 's'}
            {cohortNote}
          </div>
          {delta !== null && previousMonth && (
            <div className="mt-1 text-11">
              <span className="text-fg-subtle">vs {formatMonthLabel(previousMonth)}: </span>
              <span
                className={cn(
                  'font-semibold',
                  delta > 0 ? 'text-emerald-600' : delta < 0 ? 'text-rose-600' : 'text-fg-subtle',
                )}
              >
                {delta > 0 ? '+' : ''}
                {delta.toFixed(2)}
              </span>
            </div>
          )}
        </>
      ) : (
        <div className="mt-1 text-12 text-fg-subtle">No feedback this month</div>
      )}
    </div>
  );
}

function scoreVerdict(avg: number): string {
  if (avg >= EXCELLENT_THRESHOLD) return 'excellent';
  if (avg >= STRONG_THRESHOLD) return 'strong';
  if (avg >= MIXED_THRESHOLD) return 'mixed';
  return 'weak';
}

/** 'YYYY-MM' → "Feb '26". Defensive against bad keys. */
function formatMonthLabel(ym: string): string {
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return ym;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[m - 1]} '${String(y).slice(2)}`;
}
