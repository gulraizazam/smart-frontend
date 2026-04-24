import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { shortMonth } from '@/lib/management-dashboard/format';
import type { ServiceCategoryTrendResponse } from '@/lib/management-dashboard/types';
import { MdEmpty, MdPanel } from '../shared/panel';
import { ViewToggle } from '../shared/view-toggle';
import { Skeleton } from '@/components/ui/skeleton';

// Tableau-20 derived, tuned for legibility on white. 15 distinct hues so
// the top-N categories (now 15, matched to backend TOP_N) each get a
// unique swatch — beyond 15 colors start to visually collide even with
// lightness variation. Backend's "Other" bucket uses OTHER_COLOR.
const PALETTE = [
  '#1f77b4', '#ff7f0e', '#2ca02c', '#d62728',
  '#9467bd', '#8c564b', '#e377c2', '#17becf',
  '#bcbd22', '#7f7f7f', '#e7ba52', '#a55194',
  '#6b9e2c', '#c5b0d5', '#393b79', '#5254a3',
  '#8ca252', '#bd9e39', '#ad494a', '#a55194',
  '#843c39', '#637939', '#d6616b', '#e7969c',
  '#9c9ede', '#cedb9c', '#e7cb94', '#b5cf6b',
  '#de9ed6', '#e7ba52',
];
const OTHER_COLOR = '#9ca3af';

type TrendLevel = 'category' | 'service';

/**
 * Two-view trend panel. Top-level categories (rolled up) vs individual
 * services (raw). Both render the same table — same columns, same
 * number formatting — so the toggle is a pure "drill-down" toggle.
 */
export function ServiceCategoryTrendPanel() {
  const { committed } = useManagementFilters();
  const [level, setLevel] = useState<TrendLevel>('category');

  const categoryQuery = useQuery({
    queryKey: ['md', 'service-category-trend', committed],
    queryFn: () => mdApi.serviceCategoryTrend(committed, 6),
    enabled: level === 'category',
    placeholderData: keepPreviousData,
  });
  const serviceQuery = useQuery({
    queryKey: ['md', 'service-sales-trend', committed],
    queryFn: () => mdApi.serviceSalesTrend(committed, 6),
    enabled: level === 'service',
    placeholderData: keepPreviousData,
  });

  const q = level === 'category' ? categoryQuery : serviceQuery;
  const title = level === 'service' ? 'Service Collections Trend' : 'Category Collections Trend';
  const subtitle =
    level === 'service'
      ? 'Net cash collected · trailing 6 months · all services'
      : 'Net cash collected · trailing 6 months · all categories';

  return (
    <MdPanel
      title={title}
      subtitle={subtitle}
      actions={
        <ViewToggle
          value={level}
          onChange={setLevel}
          options={[
            { value: 'category', label: 'Categories' },
            { value: 'service', label: 'Services' },
          ]}
          ariaLabel="Trend drill-down level"
        />
      }
    >
      {q.isLoading ? (
        <Skeleton className="h-[360px] w-full" />
      ) : !q.data || !q.data.months.length ? (
        <MdEmpty>No trend data in range</MdEmpty>
      ) : (
        <TableView
          data={q.data}
          itemLabel={level === 'service' ? 'Service' : 'Category'}
          scrollable
        />
      )}
    </MdPanel>
  );
}

function seriesFromResponse(data: ServiceCategoryTrendResponse) {
  return data.categories.map((c, idx) => ({
    id: c.id,
    name: c.name,
    color: c.id === 'other' ? OTHER_COLOR : PALETTE[idx % PALETTE.length],
    values: (data.series[c.id] || []).map((v) => Number(v) || 0),
  }));
}


function TableView({
  data,
  itemLabel,
  scrollable = false,
}: {
  data: ServiceCategoryTrendResponse;
  itemLabel: string;
  scrollable?: boolean;
}) {
  const seriesData = useMemo(() => seriesFromResponse(data), [data]);
  const named = seriesData
    .filter((s) => s.id !== 'other')
    .map((s) => ({ ...s, total: s.values.reduce((a, b) => a + b, 0) }))
    .sort((a, b) => b.total - a.total);
  const other = seriesData
    .filter((s) => s.id === 'other')
    .map((s) => ({ ...s, total: s.values.reduce((a, b) => a + b, 0) }));
  const sorted = named.concat(other);
  const monthTotals = data.months.map((_, i) => sorted.reduce((s, row) => s + (row.values[i] || 0), 0));
  const grand = sorted.reduce((s, row) => s + row.total, 0);
  // Cells are too narrow for repeated "PKR" prefixes. Mention the unit
  // once at the top of the table and show bare compact numbers inside.
  const unitNote = 'All values in PKR (millions / thousands)';

  // Abandon table-fixed. Instead the month-value cells get a min-width
  // that guarantees no jumble (number + gutter), and the category cell
  // keeps a fluid min-width with its own truncate. The wrapping
  // `overflow-x-auto` handles narrow containers — user gets a scrollbar
  // rather than mushed-together numbers.
  return (
    <div className="overflow-x-auto">
      <div className="mb-1.5 text-[10.5px] font-medium tracking-[0.04em] text-slate-400">{unitNote}</div>
      <div
        className={
          scrollable
            ? 'max-h-[520px] overflow-y-auto rounded-md ring-1 ring-inset ring-hairline/40'
            : ''
        }
      >
      <table className="w-full min-w-[640px] text-[12px]">
        <thead className={scrollable ? 'sticky top-0 z-10 bg-elevated' : undefined}>
          <tr className="border-b border-hairline/70 text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-400">
            <th className="w-[34%] min-w-[160px] py-1 pr-2 text-left">{itemLabel}</th>
            {data.months.map((m, i) => {
              const isCurrent = i === data.months.length - 1 && isCurrentMonth(m);
              return (
                <th
                  key={m}
                  className="w-[9%] min-w-[54px] whitespace-nowrap py-1 pl-3 pr-2 text-right tabular-nums"
                  title={isCurrent ? 'Month-to-date (partial)' : undefined}
                >
                  {shortMonth(m)}
                  {isCurrent && (
                    <span className="ml-1 text-[9px] font-semibold uppercase tracking-[0.06em] text-amber-600">
                      MTD
                    </span>
                  )}
                </th>
              );
            })}
            <th className="w-[10%] min-w-[64px] py-1 pl-3 pr-2 text-right tabular-nums">Total</th>
            <th className="w-[7%] min-w-[48px] py-1 pl-3 text-right">Share</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-hairline/25">
          {sorted.map((row) => {
            const share = grand > 0 ? (row.total / grand) * 100 : 0;
            return (
              <tr key={String(row.id)} className="leading-tight transition-colors hover:bg-slate-50/70">
                <td className="py-1 pr-2 text-left text-slate-700" title={row.name}>
                  <div className="flex items-center gap-1.5">
                    <span
                      className="size-2 shrink-0 rounded-sm"
                      style={{ background: row.color }}
                    />
                    <span className="min-w-0 flex-1 truncate font-medium">{row.name}</span>
                  </div>
                </td>
                {row.values.map((v, i) => (
                  <td key={i} className="py-1 pl-3 pr-2 text-right tabular-nums text-slate-700 whitespace-nowrap">
                    {v > 0 ? shortNumber(v) : <span className="text-slate-300">—</span>}
                  </td>
                ))}
                <td className="py-1 pl-3 pr-2 text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                  {shortNumber(row.total)}
                </td>
                <td className="py-1 pl-3 text-right tabular-nums text-slate-500 whitespace-nowrap">
                  {share.toFixed(1)}%
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot className={scrollable ? 'sticky bottom-0 z-10 bg-elevated' : undefined}>
          <tr className="border-t border-hairline/70 text-[12px] font-semibold text-slate-900">
            <td className="py-1.5 pr-2 text-left">Total</td>
            {monthTotals.map((v, i) => (
              <td key={i} className="py-1.5 pl-3 pr-2 text-right tabular-nums whitespace-nowrap">
                {shortNumber(v)}
              </td>
            ))}
            <td className="py-1.5 pl-3 pr-2 text-right tabular-nums whitespace-nowrap">
              {shortNumber(grand)}
            </td>
            <td className="py-1.5 pl-3 text-right">100%</td>
          </tr>
        </tfoot>
      </table>
      </div>
    </div>
  );
}

/**
 * Compact number without the PKR prefix — used in the table grid where
 * the unit is named once at the top. Mirrors mdCurrencyCompact's M/K
 * scale but without the "PKR " prefix.
 */
function isCurrentMonth(yyyymm: string): boolean {
  const now = new Date();
  const label = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return yyyymm === label;
}

function shortNumber(n: number): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  // Column widths in the table are tight. Drop the decimal for K-range
  // values (453K not 453.6K) — that alone halves overflow incidents.
  // M-range keeps one decimal since the magnitude actually matters.
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}K`;
  return Math.round(n).toLocaleString();
}
