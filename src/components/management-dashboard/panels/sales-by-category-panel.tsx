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
 * Centre-wise Sales / Sales by Gender panels' visual language.
 *
 * Backed by the new `mdApi.salesByServiceCategory` endpoint (SPA-side
 * new 2026-08-11). Server-side it reads `invoices` + `invoice_details`
 * so every paid service in the period counts — one-off treatments,
 * package deliveries, memberships — not just payments tied to a
 * `package_advance`. That fixed the "Memberships only in Last Month"
 * bug the earlier `serviceCategoryTrend`-backed panel had (that source
 * only sees package-tied payments, which for demo data biased hard
 * toward Memberships).
 *
 * Filter contract:
 *   - date range: honoured DAY-precise (backend `whereBetween`)
 *   - branches: honoured (default: user's assigned centres; top-bar
 *     pill narrows further)
 */

interface Row {
  id: number;
  name: string;
  total: number;
  color: string;
}

// Distinct hue palette tuned for a donut on a light card — top categories
// take the strongest colors; muted grey reserved for anything we ever
// choose to aggregate as "Other" (currently we surface every category
// with non-zero total, so the aggregate isn't in use).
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

export function SalesByCategoryPanel() {
  const { committed } = useManagementFilters();
  const [hoveredId, setHoveredId] = useState<number | null>(null);

  const q = useQuery({
    queryKey: ['md', 'sales-by-service-category', committed],
    queryFn: () => mdApi.salesByServiceCategory(committed),
    placeholderData: keepPreviousData,
  });

  const rows: Row[] = useMemo(() => {
    const list = q.data?.categories ?? [];
    return list.map((c, i) => ({
      id: c.id,
      name: c.name,
      total: c.total,
      color: PALETTE[i % PALETTE.length],
    }));
  }, [q.data]);

  const total = q.data?.total ?? 0;

  return (
    <MdPanel
      title="Sales by Service Category"
      subtitle={
        <span className="whitespace-nowrap text-11">Selected period</span>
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

          {/* RIGHT — scrollable ranked legend. Categories can go into the
              teens+ so the list scrolls inside the card rather than pushing
              it taller than the neighbouring BranchFeedback panel. */}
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
