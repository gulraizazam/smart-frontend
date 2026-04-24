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
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { periodLabel } from '@/lib/management-dashboard/format';
import type {
  BranchFeedbackResponse,
  BranchFeedbackRow,
  DoctorFeedbackRow,
} from '@/lib/management-dashboard/types';
import { MdEmpty, MdPanel } from '../shared/panel';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * Branch-wise feedback score — horizontal bars, one per branch, showing
 * average patient feedback (1–10) plus coverage (feedback-on-treatments ÷
 * arrived treatments) over the selected date range. Hover on a bar to see
 * the doctor-level breakdown for that branch.
 *
 * X-axis floor is lowest-score-minus-1 (not zero) so small inter-branch
 * differences are legible. Branches with zero feedback are excluded from
 * the floor calc so an empty branch doesn't drag the axis back to 0.
 */
export function BranchFeedbackPanel() {
  const { committed, state } = useManagementFilters();
  const q = useQuery({
    queryKey: ['md', 'branch-feedback', committed],
    queryFn: () => mdApi.branchFeedback(committed),
    placeholderData: keepPreviousData,
  });

  const rows = q.data?.rows ?? [];
  const coverage = q.data?.coverage;

  const [hoveredBranchId, setHoveredBranchId] = useState<number | null>(null);

  // Doctor breakdown for the currently-hovered branch. React Query caches
  // per (branch, filters) so re-hovering is instant.
  const doctorQ = useQuery({
    enabled: hoveredBranchId !== null,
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
        <span className="text-[12px] font-medium text-fg-subtle">
          {periodLabel(state.from, state.to)}
        </span>
      }
    >
      {q.isLoading ? (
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
                  onMouseEnter={(data) => {
                    const r = data as unknown as ChartRow;
                    if (r?.branch_id) setHoveredBranchId(r.branch_id);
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
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-hairline/60 pt-2 text-[11.5px] text-fg-subtle">
            {totalCount > 0 && (
              <span>
                Overall{' '}
                <span className="font-semibold text-fg">{weightedAvg.toFixed(2)}</span>
                <span> / 10 · {chartRows.length} branch{chartRows.length === 1 ? '' : 'es'}</span>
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
    <div className="min-w-[300px] max-w-[340px] overflow-hidden rounded-lg border border-hairline bg-white text-[11.5px] shadow-[0_8px_24px_rgb(15_23_42/0.12)]">
      <div className="flex items-center justify-between gap-3 border-b border-hairline/60 bg-slate-50/70 px-3 py-2">
        <div className="min-w-0">
          <div className="truncate text-[13px] font-semibold text-fg">{name}</div>
          <div className="text-[10.5px] uppercase tracking-[0.08em] text-fg-subtle">
            Doctor breakdown
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className={`text-[15px] font-semibold leading-none ${branchRated ? scoreTierClass(row.avg_rating) : 'text-slate-400'}`}>
            {branchRated ? row.avg_rating.toFixed(2) : '—'}
            <span className="ml-0.5 text-[10px] font-medium text-fg-subtle">/10</span>
          </div>
          <div className="mt-1 text-[10.5px] text-fg-subtle tabular-nums">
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
            <div className="mb-1 grid grid-cols-[1rem_minmax(0,1fr)_2.75rem_3rem] gap-2 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-fg-subtle">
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
  if (avg >= 9.5) return '#10b981';
  if (avg >= 9) return '#6366f1';
  if (avg >= 8) return '#f59e0b';
  return '#ef4444';
}

function scoreTierClass(avg: number): string {
  if (avg >= 9.5) return 'text-emerald-600';
  if (avg >= 9) return 'text-indigo-600';
  if (avg >= 8) return 'text-amber-600';
  return 'text-red-600';
}
