import { useMemo } from 'react';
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
import { mdCurrencyCompact, mdCurrencyFull } from '@/lib/management-dashboard/format';
import { MdEmpty, MdPanel } from '../shared/panel';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * Sales by Service Category — horizontal ranked bar chart. Uses the same
 * `mdApi.serviceCategoryTrend` endpoint the trend panel does (top 15
 * categories + "Other" bucket, backend-scoped by branches from the shared
 * filter), summing each category's trailing-6-month series into one
 * headline number. Replaces the previous UtilizationPanel slot on Overview.
 *
 * Why sum vs a period snapshot: `serviceCategoryTrend` is the only
 * filter-aware category endpoint the SPA already has wired. Using it means
 * this panel honours the top-bar branch filter for free. Trade-off is
 * that the time window is trailing-6-months, not the exact date range
 * on the top bar — surfaced in the subtitle so the reader isn't misled.
 */

interface Row {
  id: string;
  name: string;
  total: number;
}

export function SalesByCategoryPanel() {
  const { committed } = useManagementFilters();
  const q = useQuery({
    queryKey: ['md', 'service-category-trend', committed],
    queryFn: () => mdApi.serviceCategoryTrend(committed, 6),
    placeholderData: keepPreviousData,
  });

  const rows: Row[] = useMemo(() => {
    const d = q.data;
    if (!d) return [];
    // Sum each category's monthly series into a single trailing-6m total.
    // Numeric ids come through as `number` — coerce to string so we can
    // use them as React keys and stringify for series lookup.
    const cats: Row[] = d.categories.map((c) => {
      const key = String(c.id);
      const series = d.series[key] ?? [];
      const total = series.reduce((s, n) => s + (n ?? 0), 0);
      return { id: key, name: c.name, total };
    });
    // Include the aggregated "Other" bucket if the backend surfaced one —
    // sum its members' totals so nothing gets silently dropped.
    const other = d.other_members ?? [];
    if (other.length > 0) {
      const otherTotal = other.reduce((s, m) => s + (m.total ?? 0), 0);
      if (otherTotal > 0) {
        cats.push({ id: '__other__', name: 'Other', total: otherTotal });
      }
    }
    return cats
      .filter((r) => r.total > 0)
      .sort((a, b) => b.total - a.total);
  }, [q.data]);

  const grandTotal = useMemo(
    () => rows.reduce((s, r) => s + r.total, 0),
    [rows],
  );

  return (
    <MdPanel
      title="Sales by Service Category"
      subtitle={
        <span className="whitespace-nowrap text-11">
          Trailing 6 months · Top {q.data?.categories.length ?? 15} + Other
        </span>
      }
      inlineSubtitle
    >
      {q.isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : rows.length === 0 ? (
        <MdEmpty>No category sales in range</MdEmpty>
      ) : (
        <CategoryBars data={rows} grandTotal={grandTotal} />
      )}
    </MdPanel>
  );
}

function CategoryBars({ data, grandTotal }: { data: Row[]; grandTotal: number }) {
  // Row-height ≈ 28px, cap the panel around 15 rows so bigger scopes don't
  // push the card taller than its neighbour (BranchFeedback) on Row 4.
  const height = Math.min(460, Math.max(200, data.length * 28 + 20));
  const max = Math.max(...data.map((r) => r.total), 1);

  return (
    <div style={{ height }} className="-mx-1">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          layout="vertical"
          margin={{ top: 4, right: 60, bottom: 4, left: 4 }}
        >
          <CartesianGrid
            horizontal={false}
            stroke="var(--color-hairline)"
            strokeDasharray="3 3"
          />
          <XAxis
            type="number"
            domain={[0, max]}
            tickFormatter={(v) => mdCurrencyCompact(v)}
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
          <Tooltip
            content={(props) => (
              <CategoryTooltip
                {...(props as unknown as TooltipProps)}
                grandTotal={grandTotal}
              />
            )}
            cursor={{ fill: 'var(--color-elevated-2)' }}
          />
          <Bar dataKey="total" radius={[0, 6, 6, 0]}>
            {data.map((r) => (
              <Cell
                key={r.id}
                fill={r.id === '__other__' ? 'var(--color-hairline-strong)' : 'var(--color-accent-cyan)'}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

interface TooltipProps {
  active?: boolean;
  payload?: Array<{ payload: Row }>;
  grandTotal: number;
}

function CategoryTooltip({ active, payload, grandTotal }: TooltipProps) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload;
  const share = grandTotal > 0 ? (r.total / grandTotal) * 100 : 0;
  return (
    <div className="rounded-lg border border-hairline bg-elevated px-3 py-2 shadow-md">
      <div className="text-13 font-medium text-fg">{r.name}</div>
      <div className="mt-1 flex items-baseline gap-2 text-12">
        <span className="font-semibold tabular-nums text-accent-cyan">
          {mdCurrencyFull(r.total)}
        </span>
        <span className="tabular-nums text-fg-subtle">· {share.toFixed(1)}%</span>
      </div>
    </div>
  );
}
