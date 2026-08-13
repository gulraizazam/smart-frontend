import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { mdPercent, periodLabel } from '@/lib/management-dashboard/format';
import { MdPanel, MdEmpty } from '../shared/panel';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';
import type { BranchDoctorPerformanceRow } from '@/lib/management-dashboard/types';

/**
 * Centre-wise Conversion (drill-in). Replaces the flat per-branch view
 * with an in-card centre picker + per-doctor bar chart. Once the user
 * picks a centre (defaults to the first available branch), we fetch the
 * same `branch-doctor-breakdown` endpoint the branch-leaderboard hover
 * card uses and rank doctors by conversion rate.
 *
 * Fixed to `conversion_rate`. The other centre-wise metrics (sales +
 * avg value) still live in the top-of-page CentreWiseSalesPanel and
 * Stats panel.
 *
 * Sits at the bottom of the Overview tab full-width — bars need horizontal
 * room to breathe with typical doctor-count (~5–15 per centre).
 */
export function DoctorConversionByCentrePanel() {
  const { committed, state } = useManagementFilters();

  // Branch list: same query key as SalesByCentreSection so we dedupe on
  // it. `mdApi.branches` returns every branch the caller can see; the
  // page-level filter's own branch scope narrows the list naturally.
  const branchesQ = useQuery({
    queryKey: ['md', 'branches', committed],
    queryFn: () => mdApi.branches(committed),
    placeholderData: keepPreviousData,
  });
  const branches = branchesQ.data?.rows ?? [];

  // User-picked centre. Defaults to the first branch as soon as the list
  // resolves. If the picked branch drops out of the filtered list
  // (e.g. the page-level branch filter changed), fall back to the first
  // still-visible one.
  const [pickedId, setPickedId] = useState<number | null>(null);
  useEffect(() => {
    if (branches.length === 0) { setPickedId(null); return; }
    if (pickedId == null || !branches.some((b) => b.branch_id === pickedId)) {
      setPickedId(branches[0].branch_id);
    }
  }, [branches, pickedId]);

  const doctorsQ = useQuery({
    enabled: pickedId != null,
    queryKey: ['md', 'branch-doctor-breakdown', pickedId, committed],
    queryFn: () => mdApi.branchDoctorBreakdown(committed, pickedId as number),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

  const rows: BranchDoctorPerformanceRow[] = doctorsQ.data?.rows ?? [];

  // Ranked descending by conversion; nulls sink to the bottom (a doctor
  // with zero arrivals has an undefined conversion — showing them as a
  // 0-height bar would be misleading, so drop them).
  const chartRows = useMemo(
    () =>
      rows
        .filter((r) => r.conversion_rate != null && (r.appts_arrived ?? 0) > 0)
        .map((r) => ({
          name: stripPrefix(r.doctor_name),
          fullName: r.doctor_name,
          pct: Math.round((r.conversion_rate as number) * 10) / 10,
          arrived: r.appts_arrived,
          converted: r.appts_converted,
        }))
        .sort((a, b) => b.pct - a.pct),
    [rows],
  );

  return (
    <MdPanel
      title="Centre-wise Conversion"
      subtitle={
        <span className="font-medium">
          Doctors · {periodLabel(state.from, state.to)}
        </span>
      }
      inlineSubtitle
      actions={
        <BranchSelect
          branches={branches}
          value={pickedId}
          onChange={setPickedId}
          loading={branchesQ.isLoading}
        />
      }
    >
      {branchesQ.isLoading ? (
        <Skeleton className="h-72 w-full" />
      ) : branches.length === 0 ? (
        <MdEmpty>No centres in scope</MdEmpty>
      ) : doctorsQ.isLoading ? (
        <Skeleton className="h-72 w-full" />
      ) : chartRows.length === 0 ? (
        <MdEmpty>No doctor activity for this centre in range</MdEmpty>
      ) : (
        <ConversionBars data={chartRows} />
      )}
    </MdPanel>
  );
}

/** Strip a leading "Dr. " / "Dr " so the axis label fits comfortably. */
function stripPrefix(name: string): string {
  return name.replace(/^dr\.?\s+/i, '').trim();
}

function BranchSelect({
  branches,
  value,
  onChange,
  loading,
}: {
  branches: Array<{ branch_id: number; branch_name: string }>;
  value: number | null;
  onChange: (id: number) => void;
  loading: boolean;
}) {
  if (loading) return <Skeleton className="h-8 w-40" />;
  return (
    <>
      <label htmlFor="dcbc-branch" className="sr-only">
        Centre
      </label>
      <select
        id="dcbc-branch"
        value={value ?? ''}
        onChange={(e) => onChange(Number(e.target.value))}
        className={cn(
          'rounded-md border border-hairline bg-elevated px-2 py-1 text-12 font-medium text-fg',
          'focus:outline-none focus:ring-2 focus:ring-accent-cyan/40',
        )}
        aria-label="Select centre"
      >
        {branches.map((b) => (
          <option key={b.branch_id} value={b.branch_id}>
            {b.branch_name}
          </option>
        ))}
      </select>
    </>
  );
}

type Row = { name: string; fullName: string; pct: number; arrived: number; converted: number };

function ConversionBars({ data }: { data: Row[] }) {
  // Horizontal bars keep doctor names left-aligned and readable — vertical
  // labels would rotate awkwardly with 10+ doctors. Height scales with
  // row count (28px per bar + padding) up to a comfortable cap.
  const height = Math.min(560, Math.max(220, data.length * 32 + 40));
  return (
    <div style={{ height }} className="-mx-1">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          layout="vertical"
          margin={{ top: 4, right: 40, bottom: 8, left: 8 }}
        >
          <CartesianGrid
            horizontal={false}
            stroke="var(--color-hairline)"
            strokeDasharray="3 3"
          />
          <XAxis
            type="number"
            domain={[0, 100]}
            tickFormatter={(v) => `${v}%`}
            stroke="var(--color-fg-subtle)"
            tick={{ fill: 'var(--color-fg-subtle)', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            type="category"
            dataKey="name"
            width={140}
            stroke="var(--color-fg-subtle)"
            tick={{ fill: 'var(--color-fg-muted)', fontSize: 12 }}
            axisLine={false}
            tickLine={false}
            interval={0}
          />
          <Tooltip content={<TileTooltip />} cursor={{ fill: 'var(--color-elevated-2)' }} />
          <Bar dataKey="pct" radius={[0, 6, 6, 0]}>
            {data.map((_row, i) => (
              <Cell key={i} fill="var(--color-accent-cyan)" />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

interface TooltipPayload {
  active?: boolean;
  payload?: Array<{ payload: Row }>;
}

function TileTooltip({ active, payload }: TooltipPayload) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload;
  return (
    <div className="rounded-lg border border-hairline bg-elevated px-3 py-2 shadow-md">
      <div className="text-13 font-medium text-fg">{r.fullName}</div>
      <div className="mt-1 flex items-baseline gap-2 text-12">
        <span className="font-semibold tabular-nums text-accent-cyan">
          {mdPercent(r.pct)}
        </span>
        <span className="text-fg-subtle">conversion</span>
      </div>
      <div className="mt-0.5 text-11 text-fg-subtle tabular-nums">
        {r.converted.toLocaleString()} of {r.arrived.toLocaleString()} arrived
      </div>
    </div>
  );
}
