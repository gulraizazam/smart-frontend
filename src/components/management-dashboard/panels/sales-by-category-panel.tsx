import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { mdCurrencyCompact } from '@/lib/management-dashboard/format';
import { MdEmpty, MdPanel } from '../shared/panel';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * Sales by Service Category — donut chart with legend, matches the
 * Centre-wise Sales / Sales by Gender panels' visual language. Reuses
 * `mdApi.serviceCategoryTrend` (top 15 categories + backend "Other"
 * bucket, both branch-filter-aware from the top bar). Each category's
 * trailing-6-month series is summed to a single headline number so the
 * donut reads correctly.
 *
 * Window is trailing 6 months (surfaced in the subtitle) — the trend
 * endpoint is the only category endpoint the SPA already has wired
 * that honours branches; a period-scoped variant would need a new
 * backend endpoint.
 */

interface Row {
  id: string;
  name: string;
  total: number;
  color: string;
}

// Distinct hue palette tuned for a donut on a light card — top categories
// take the strongest colors; muted grey reserved for the aggregate "Other"
// slice so it visually reads as an aggregate.
const PALETTE = [
  '#5145CD', // indigo primary
  '#F472B6', // pink
  '#60A5FA', // sky
  '#34D399', // emerald
  '#FBBF24', // amber
  '#A78BFA', // violet
  '#F87171', // rose
  '#22D3EE', // cyan
  '#8579E0',
  '#FB923C', // orange
  '#4ADE80', // lime-green
  '#E879F9', // fuchsia
  '#38BDF8',
  '#FACC15',
  '#C084FC',
];
const OTHER_COLOR = '#94A3B8'; // slate — reads as an aggregate, not a peer

export function SalesByCategoryPanel() {
  const { committed } = useManagementFilters();
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ['md', 'service-category-trend', committed],
    queryFn: () => mdApi.serviceCategoryTrend(committed, 6),
    placeholderData: keepPreviousData,
  });

  const rows: Row[] = useMemo(() => {
    const d = q.data;
    if (!d) return [];
    const cats: Array<Omit<Row, 'color'>> = d.categories.map((c) => {
      const key = String(c.id);
      const series = d.series[key] ?? [];
      return { id: key, name: c.name, total: series.reduce((s, n) => s + (n ?? 0), 0) };
    });
    // "Other" bucket — sum members so nothing is dropped.
    const other = d.other_members ?? [];
    if (other.length > 0) {
      const otherTotal = other.reduce((s, m) => s + (m.total ?? 0), 0);
      if (otherTotal > 0) cats.push({ id: '__other__', name: 'Other', total: otherTotal });
    }
    return cats
      .filter((r) => r.total > 0)
      .sort((a, b) => b.total - a.total)
      .map((r, i) => ({
        ...r,
        color: r.id === '__other__' ? OTHER_COLOR : PALETTE[i % PALETTE.length],
      }));
  }, [q.data]);

  const total = useMemo(() => rows.reduce((s, r) => s + r.total, 0), [rows]);

  return (
    <MdPanel
      title="Sales by Service Category"
      subtitle={
        <span className="whitespace-nowrap text-11">
          Trailing 6 months
        </span>
      }
      inlineSubtitle
    >
      {q.isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : rows.length === 0 ? (
        <MdEmpty>No category sales in range</MdEmpty>
      ) : (
        <div
          className="flex flex-col items-stretch gap-4 sm:flex-row sm:items-start"
          onMouseLeave={() => setHoveredId(null)}
        >
          {/* LEFT — donut with total in the ring center */}
          <div className="relative mx-auto size-52 shrink-0">
            <ResponsiveContainer>
              <PieChart>
                <Pie
                  data={rows}
                  dataKey="total"
                  nameKey="name"
                  innerRadius={62}
                  outerRadius={94}
                  paddingAngle={1}
                  strokeWidth={0}
                  isAnimationActive={false}
                  onMouseEnter={(_, i) => {
                    const r = rows[i];
                    if (r) setHoveredId(r.id);
                  }}
                >
                  {rows.map((r) => (
                    <Cell
                      key={r.id}
                      fill={r.color}
                      opacity={hoveredId != null && hoveredId !== r.id ? 0.4 : 1}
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
                <div className="text-11 text-fg-subtle">across {rows.length}</div>
              </div>
            </div>
          </div>

          {/* RIGHT — scrollable ranked legend. Categories can go to ~15+ so
              the list scrolls inside the card rather than pushing it taller
              than the neighbouring BranchFeedback panel. */}
          <div className="min-w-0 flex-1">
            <ul className="max-h-[260px] space-y-1 overflow-y-auto pr-1">
              {rows.map((r) => (
                <li
                  key={r.id}
                  onMouseEnter={() => setHoveredId(r.id)}
                  className="grid cursor-default grid-cols-[10px_minmax(0,1fr)_auto] items-center gap-2.5 rounded-md px-2 py-1.5 text-12p5 transition-colors hover:bg-elevated-2"
                >
                  <span
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ background: r.color }}
                    aria-hidden
                  />
                  <span
                    className="truncate font-medium text-fg-muted"
                    title={r.name}
                  >
                    {r.name}
                  </span>
                  <span className="tabular-nums font-semibold text-fg">
                    {mdCurrencyCompact(r.total)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </MdPanel>
  );
}
