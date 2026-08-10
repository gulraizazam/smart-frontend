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
 * bucket, both branch-filter-aware from the top bar).
 *
 * Respects the top-bar date filter by client-side aggregation:
 *   - Request N months sized to the user's [from, to] range (clamped
 *     3..24 — the backend's own limits). Sizing the request to the
 *     user's window is critical: the backend picks its top-15 by total
 *     within the requested window, so a fixed 24-month request skews
 *     top-15 toward high-lump-sum categories (memberships) and buries
 *     smaller categories that DO have activity in the user's window
 *     inside the "Other" bucket.
 *   - Filter the returned monthly buckets to those whose "YYYY-MM"
 *     overlaps the user's range (still needed because the backend's
 *     minimum window is 3 months even when the user picked 1).
 *   - Sum each category's filtered months into a single headline number.
 *
 * Granularity is MONTHLY (backend returns per-month buckets), so a
 * partial-month range gets counted as its whole containing month. Honest
 * label in the subtitle. A day-precise endpoint would fix this without
 * approximation, but adds a backend change + deploy — deferred.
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

  // Size the backend request to the user's date range so top-15 reflects
  // categories active WITHIN that window (not a 24-month rolling cumulative).
  // Backend enforces 3..24; a 1-month user range still gets a 3-month
  // window from the backend, then the client filter narrows to the user's
  // month(s).
  const requestMonths = useMemo(() => {
    const fromMonth = (committed.from ?? '').slice(0, 7);
    const toMonth = (committed.to ?? '').slice(0, 7);
    if (!fromMonth || !toMonth) return 3;
    const [fy, fm] = fromMonth.split('-').map(Number);
    const [ty, tm] = toMonth.split('-').map(Number);
    const span = (ty - fy) * 12 + (tm - fm) + 1;
    return Math.max(3, Math.min(24, span));
  }, [committed.from, committed.to]);

  const q = useQuery({
    queryKey: [
      'md', 'service-category-trend',
      committed.branches ?? [],
      committed.from, committed.to,
      `m=${requestMonths}`,
    ],
    queryFn: () => mdApi.serviceCategoryTrend(committed, requestMonths),
    placeholderData: keepPreviousData,
  });

  const rows: Row[] = useMemo(() => {
    const d = q.data;
    if (!d) return [];

    // Which month indices in d.months overlap the user's [from, to] range.
    // d.months entries are "YYYY-MM"; compare against the same slice of
    // committed.from / committed.to.
    const fromMonth = committed.from?.slice(0, 7) ?? '0000-00';
    const toMonth = committed.to?.slice(0, 7) ?? '9999-99';
    const activeIdx: number[] = [];
    d.months.forEach((m, i) => {
      if (m >= fromMonth && m <= toMonth) activeIdx.push(i);
    });

    const cats: Array<Omit<Row, 'color'>> = d.categories.map((c) => {
      const key = String(c.id);
      const series = d.series[key] ?? [];
      const total = activeIdx.reduce((s, i) => s + (series[i] ?? 0), 0);
      return { id: key, name: c.name, total };
    });

    // "Other" bucket — the backend surfaces member totals over the whole
    // requested window (no monthly split), so we can only add it in when
    // the user's range covers the full window. When the range is
    // narrower, dropping "Other" is the honest choice.
    const usesFullWindow = activeIdx.length === d.months.length && d.months.length > 0;
    const other = d.other_members ?? [];
    if (usesFullWindow && other.length > 0) {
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
  }, [q.data, committed.from, committed.to]);

  const total = useMemo(() => rows.reduce((s, r) => s + r.total, 0), [rows]);

  return (
    <MdPanel
      title="Sales by Service Category"
      subtitle={
        <span className="whitespace-nowrap text-11" title="Aggregated from monthly buckets — a partial-month range is counted as its whole month.">
          Selected period · month-level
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
