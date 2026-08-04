import { useState } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { Gated } from '../shared/gated';
import { MdPanel, MdEmpty } from '../shared/panel';
import { ViewToggle } from '../shared/view-toggle';
import { mdApi, type LeadsSplitItem } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { DASHBOARD_PERMS as P } from '@/lib/management-dashboard/permissions';

type Dimension = 'status' | 'source' | 'service' | 'department';

const CALLERS = {
  status: mdApi.leadsStatusSplit,
  source: mdApi.leadsSourceSplit,
  service: mdApi.leadsServiceSplit,
  department: mdApi.leadsDepartmentSplit,
} as const;

// Recharts refuses to render very tall label lists without truncation —
// keep names ≤ 18 chars, ellipsize the rest. Full name goes into the
// tooltip so nothing is actually hidden.
function truncate(s: string, n = 18): string {
  if (s.length <= n) return s;
  return s.slice(0, n - 1) + '…';
}

/**
 * One panel, four datasets. Agent flips between Status / Source /
 * Service / Department; each view runs its own API call keyed on the
 * dimension so the placeholder-data stays cached and switches feel
 * instant on revisit.
 */
export function LeadsSplitByPanel() {
  const [dim, setDim] = useState<Dimension>('status');
  const { committed } = useManagementFilters();
  const q = useQuery({
    queryKey: ['md', 'leads-split', dim, committed],
    queryFn: () => CALLERS[dim](committed),
    placeholderData: keepPreviousData,
  });

  const items: LeadsSplitItem[] = q.data?.items ?? [];
  const rows = items.map((i) => ({ ...i, shortName: truncate(i.name) }));
  const empty = !q.isLoading && rows.length === 0;

  // For the status view we tint junk bars rose, converted emerald;
  // everything else stays neutral (the ViewToggle already tells the
  // agent which dimension they're looking at).
  const barColor = (row: LeadsSplitItem): string => {
    if (dim !== 'status') return '#818cf8';
    if (row.is_junk) return '#fb7185';
    if (row.is_converted) return '#34d399';
    if (row.is_arrived) return '#38bdf8';
    if (row.is_booked) return '#fbbf24';
    return '#818cf8';
  };

  return (
    <Gated gate={P.marketing.leadsOverview}>
      <MdPanel
        title="Leads split"
        subtitle="Compare the mix across dimensions"
        actions={
          <ViewToggle<Dimension>
            value={dim}
            onChange={setDim}
            options={[
              { value: 'status', label: 'Status' },
              { value: 'source', label: 'Source' },
              { value: 'service', label: 'Service' },
              { value: 'department', label: 'Department' },
            ]}
            ariaLabel="Split by"
          />
        }
      >
        {empty ? (
          <MdEmpty>No leads in this window.</MdEmpty>
        ) : (
          <div className="h-[260px] w-full">
            <ResponsiveContainer>
              <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 24, bottom: 4, left: 0 }}>
                <CartesianGrid stroke="#ffffff10" strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" allowDecimals={false} stroke="#94a3b8" fontSize={11} />
                <YAxis type="category" dataKey="shortName" stroke="#94a3b8" fontSize={11} width={130} tickMargin={4} />
                <Tooltip
                  contentStyle={{ background: '#1f2937', border: '1px solid #ffffff20', borderRadius: 8, fontSize: 12 }}
                  labelStyle={{ color: '#e5e7eb' }}
                  formatter={(value: number, _n, item) => [value, (item as any)?.payload?.name ?? '']}
                />
                <Bar dataKey="count" isAnimationActive={false} radius={[0, 4, 4, 0]}>
                  {rows.map((row, i) => (
                    <Cell key={i} fill={barColor(row)} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </MdPanel>
    </Gated>
  );
}
