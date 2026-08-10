import { useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import {
  mdCurrencyCompact,
  periodLabel,
  stripBranchPrefix,
} from '@/lib/management-dashboard/format';
import { MdEmpty, MdPanel } from '../shared/panel';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';
import type { BranchRow } from '@/lib/management-dashboard/types';
import { DoctorBreakdownTable } from './branch-leaderboard-panel';

/**
 * Centre-wise Sales — donut chart with in-card hover drill-down.
 *
 * Replaces the earlier ranked-list wrapper around SalesByCentreSection.
 * Layout:
 *   - Left: donut where each slice = one branch, sized by net_revenue.
 *     Total revenue rendered in the ring's centre.
 *   - Right: swappable panel — default is a compact per-branch legend
 *     (colored dot · branch name · revenue, deliberately NO share %);
 *     hovering a slice OR a legend row swaps it to the per-doctor
 *     breakdown for that branch (same DoctorBreakdownTable the earlier
 *     hover popover used, so behaviour matches the old ranked-list flow).
 *
 * The whole card carries a shared onMouseLeave, so moving the cursor
 * between a slice and a legend row keeps the hover state without a flicker.
 */

/** Slice palette — indigo scale + a few friendly accents. Sorted branches
 *  cycle through this in rank order (top branch takes the primary indigo). */
const PALETTE = [
  '#5145CD', // indigo primary
  '#8579E0',
  '#F472B6', // pink
  '#60A5FA', // sky
  '#34D399', // emerald
  '#FBBF24', // amber
  '#A78BFA', // violet
  '#F87171', // rose
  '#22D3EE', // cyan
  '#94A3B8', // slate
];

type ChartRow = BranchRow & { color: string };

export function CentreWiseSalesPanel() {
  const { committed, state } = useManagementFilters();
  const [hoveredBranchId, setHoveredBranchId] = useState<number | null>(null);

  // Small hover-leave grace so moving the cursor between a slice and the
  // legend row for the same branch doesn't cause a flash-to-legend-then-
  // back-to-breakdown flicker.
  const clearTimer = useRef<number | null>(null);
  const enterBranch = (id: number) => {
    if (clearTimer.current != null) {
      window.clearTimeout(clearTimer.current);
      clearTimer.current = null;
    }
    setHoveredBranchId(id);
  };
  const leaveBranch = () => {
    if (clearTimer.current != null) window.clearTimeout(clearTimer.current);
    clearTimer.current = window.setTimeout(() => setHoveredBranchId(null), 80);
  };

  const branchesQ = useQuery({
    queryKey: ['md', 'branches', committed],
    queryFn: () => mdApi.branches(committed),
    placeholderData: keepPreviousData,
  });

  // Order branches revenue-desc so the top branch always gets the
  // strongest palette color (indigo primary) and the slice ring starts
  // at 12 o'clock with the leader.
  const chartRows: ChartRow[] = useMemo(() => {
    const rows = branchesQ.data?.rows ?? [];
    return rows
      .filter((r) => (r.net_revenue ?? 0) > 0)
      .sort((a, b) => (b.net_revenue ?? 0) - (a.net_revenue ?? 0))
      .map((r, i) => ({ ...r, color: PALETTE[i % PALETTE.length] }));
  }, [branchesQ.data]);

  const total = useMemo(
    () => chartRows.reduce((s, r) => s + (r.net_revenue ?? 0), 0),
    [chartRows],
  );

  const hoveredRow = chartRows.find((r) => r.branch_id === hoveredBranchId) ?? null;

  return (
    <MdPanel
      title="Centre-wise Sales"
      subtitle={<span className="font-medium">{periodLabel(state.from, state.to)}</span>}
      inlineSubtitle
    >
      {branchesQ.isLoading ? (
        <Skeleton className="h-56 w-full" />
      ) : chartRows.length === 0 ? (
        <MdEmpty>No sales in range</MdEmpty>
      ) : (
        <div
          className="flex flex-col items-stretch gap-4 sm:flex-row sm:items-start"
          onMouseLeave={leaveBranch}
        >
          {/* LEFT — donut with total in the ring center */}
          <div className="relative mx-auto size-52 shrink-0">
            <ResponsiveContainer>
              <PieChart>
                <Pie
                  data={chartRows}
                  dataKey="net_revenue"
                  nameKey="branch_name"
                  innerRadius={62}
                  outerRadius={94}
                  paddingAngle={1}
                  strokeWidth={0}
                  isAnimationActive={false}
                  onMouseEnter={(_, i) => {
                    const row = chartRows[i];
                    if (row) enterBranch(row.branch_id);
                  }}
                >
                  {chartRows.map((r) => (
                    <Cell
                      key={r.branch_id}
                      fill={r.color}
                      opacity={hoveredBranchId != null && hoveredBranchId !== r.branch_id ? 0.4 : 1}
                    />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
              <div>
                <div className="text-11 uppercase tracking-wider text-fg-subtle">Total</div>
                <div className="mt-0.5 text-15 font-semibold tabular-nums text-fg">
                  {mdCurrencyCompact(total)}
                </div>
                <div className="text-11 text-fg-subtle">across {chartRows.length}</div>
              </div>
            </div>
          </div>

          {/* RIGHT — swaps between legend (default) and doctor breakdown (on hover) */}
          <div className="min-w-0 flex-1">
            {hoveredRow ? (
              <DoctorBreakdownForBranch row={hoveredRow} />
            ) : (
              <BranchLegend rows={chartRows} onEnter={enterBranch} />
            )}
          </div>
        </div>
      )}
    </MdPanel>
  );
}

function BranchLegend({
  rows,
  onEnter,
}: {
  rows: ChartRow[];
  onEnter: (id: number) => void;
}) {
  return (
    <ul className="space-y-1">
      {rows.map((r) => (
        <li
          key={r.branch_id}
          onMouseEnter={() => onEnter(r.branch_id)}
          className="grid cursor-default grid-cols-[10px_minmax(0,1fr)_auto] items-center gap-2.5 rounded-md px-2 py-1.5 text-12p5 transition-colors hover:bg-elevated-2"
        >
          <span
            className="size-2.5 shrink-0 rounded-full"
            style={{ background: r.color }}
            aria-hidden
          />
          <span
            className="truncate font-medium text-fg-muted"
            title={r.branch_name}
          >
            {stripBranchPrefix(r.branch_name)}
          </span>
          <span className="tabular-nums font-semibold text-fg">
            {mdCurrencyCompact(r.net_revenue)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The hover-target panel: shows the doctor breakdown for one branch,
 * matching the columns of the old branch-row hover popover (Doctor +
 * Sales/Conv/Avg) so operators see the same information here that they'd
 * previously see when hovering a row in the ranked list. Metric is
 * fixed to `net_revenue` since this panel's whole surface is Sales.
 */
function DoctorBreakdownForBranch({ row }: { row: ChartRow }) {
  const { committed } = useManagementFilters();
  const q = useQuery({
    enabled: row.branch_id > 0,
    queryKey: ['md', 'branch-doctor-breakdown', row.branch_id, committed],
    queryFn: () => mdApi.branchDoctorBreakdown(committed, row.branch_id),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

  const rows = q.data?.rows ?? [];

  return (
    <div className="rounded-lg border border-hairline bg-elevated-2/40 p-2.5">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              className="size-2.5 shrink-0 rounded-full"
              style={{ background: row.color }}
              aria-hidden
            />
            <span className="truncate text-13 font-semibold text-fg">
              {stripBranchPrefix(row.branch_name)}
            </span>
          </div>
          <div className="text-11 uppercase tracking-wider text-fg-subtle">
            Doctor breakdown · Sales
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="text-13 font-semibold tabular-nums text-fg">
            {mdCurrencyCompact(row.net_revenue)}
          </div>
        </div>
      </div>

      {q.isLoading ? (
        <div className="space-y-1.5">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-3.5 w-full" />
          ))}
        </div>
      ) : q.isError ? (
        <div className={cn('py-1.5 text-center text-12 text-fg-subtle')}>
          Unable to load breakdown
        </div>
      ) : rows.length === 0 ? (
        <div className="py-1.5 text-center text-12 text-fg-subtle">
          No doctor activity in range
        </div>
      ) : (
        <DoctorBreakdownTable rows={rows} metric="net_revenue" maxRows={10} />
      )}
    </div>
  );
}
