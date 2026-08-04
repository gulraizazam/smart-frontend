import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { Gated } from '../shared/gated';
import { MdPanel, MdEmpty } from '../shared/panel';
import { mdApi } from '@/lib/management-dashboard/api';
import { mdCurrencyCompact, mdCurrencyFull, shortMonth } from '@/lib/management-dashboard/format';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { DASHBOARD_PERMS as P } from '@/lib/management-dashboard/permissions';

/**
 * Lead-attributed revenue: total headline + monthly trend + top-10
 * leads by revenue. See LeadRevenueMetric on the backend for the join
 * chain (leads → appointments → packages → package_advances).
 */
export function LeadsRevenuePanel() {
  const { committed } = useManagementFilters();
  const q = useQuery({
    queryKey: ['md', 'leads-revenue', committed],
    queryFn: () => mdApi.leadsRevenue(committed),
    placeholderData: keepPreviousData,
  });

  const total = q.data?.total ?? 0;
  const series = (q.data?.series ?? []).map((p) => ({ ...p, label: shortMonth(p.bucket) }));
  const topLeads = q.data?.top_leads ?? [];
  const empty = !q.isLoading && series.length === 0 && topLeads.length === 0;

  return (
    <Gated gate={P.marketing.leadsRevenue}>
      <MdPanel
        title="Lead-attributed revenue"
        subtitle="Cash from patients who arrived as leads in this window"
      >
        {empty ? (
          <MdEmpty>No revenue attributed to leads in this window.</MdEmpty>
        ) : (
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <div className="mb-3">
                <div className="text-11 font-medium uppercase tracking-wider text-fg-subtle">
                  Total
                </div>
                <div className="mt-0.5 text-24 font-semibold tabular-nums text-fg">
                  {mdCurrencyFull(total)}
                </div>
              </div>
              <div className="h-[180px] w-full">
                <ResponsiveContainer>
                  <BarChart data={series} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke="#ffffff10" strokeDasharray="3 3" />
                    <XAxis dataKey="label" stroke="#94a3b8" fontSize={11} />
                    <YAxis
                      stroke="#94a3b8"
                      fontSize={11}
                      width={54}
                      tickFormatter={(v) => mdCurrencyCompact(Number(v))}
                    />
                    <Tooltip
                      contentStyle={{ background: '#1f2937', border: '1px solid #ffffff20', borderRadius: 8, fontSize: 12 }}
                      formatter={(v: number) => mdCurrencyFull(v)}
                    />
                    <Bar dataKey="revenue" fill="#fbbf24" isAnimationActive={false} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="lg:col-span-1">
              <div className="mb-2 text-11 font-semibold uppercase tracking-wider text-fg-subtle">
                Top leads
              </div>
              <ul className="space-y-1.5">
                {topLeads.map((l) => (
                  <li key={l.lead_id} className="flex items-center justify-between gap-2 text-12">
                    <span className="truncate text-fg">{l.name || `Lead #${l.lead_id}`}</span>
                    <span className="tabular-nums text-fg-muted">{mdCurrencyCompact(l.revenue)}</span>
                  </li>
                ))}
                {topLeads.length === 0 && (
                  <li className="text-12 text-fg-subtle">—</li>
                )}
              </ul>
            </div>
          </div>
        )}
      </MdPanel>
    </Gated>
  );
}
