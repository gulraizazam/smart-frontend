import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { Gated } from '../shared/gated';
import { MdPanel, MdEmpty } from '../shared/panel';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { DASHBOARD_PERMS as P } from '@/lib/management-dashboard/permissions';

// Palette matches the KPI-row tones (indigo=generated / amber=booked /
// sky=arrived / emerald=converted / rose=junk) so the two panels read
// as one system rather than five separate coloring choices.
const SERIES = [
  { key: 'generated', label: 'Generated', color: '#818cf8' /* indigo-400 */ },
  { key: 'booked', label: 'Booked', color: '#fbbf24' /* amber-400 */ },
  { key: 'arrived', label: 'Arrived', color: '#38bdf8' /* sky-400 */ },
  { key: 'converted', label: 'Converted', color: '#34d399' /* emerald-400 */ },
  { key: 'junk', label: 'Junk', color: '#fb7185' /* rose-400 */ },
] as const;

/**
 * Line chart of lead-stage counts over time. Backend auto-buckets the
 * range: ≤ 90d = daily; 91-540d = weekly; > 540d = monthly. The bucket
 * label comes back inside the payload so the axis stays in step with
 * whatever aggregation ran.
 */
export function LeadsOverTimePanel() {
  const { committed } = useManagementFilters();
  const q = useQuery({
    queryKey: ['md', 'leads-over-time', committed],
    queryFn: () => mdApi.leadsOverTime(committed),
    placeholderData: keepPreviousData,
  });

  const series = q.data?.series ?? [];
  const empty = !q.isLoading && series.length === 0;

  return (
    <Gated gate={P.marketing.leadsOverview}>
      <MdPanel title="Leads over time" subtitle={`Bucketed by ${q.data?.bucket ?? 'day'}`}>
        {empty ? (
          <MdEmpty>No leads in this window.</MdEmpty>
        ) : (
          <div className="h-[240px] w-full">
            <ResponsiveContainer>
              <LineChart data={series} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
                <CartesianGrid stroke="#ffffff10" strokeDasharray="3 3" />
                <XAxis dataKey="bucket" stroke="#94a3b8" fontSize={11} tickMargin={4} />
                <YAxis allowDecimals={false} stroke="#94a3b8" fontSize={11} width={32} />
                <Tooltip
                  contentStyle={{ background: '#1f2937', border: '1px solid #ffffff20', borderRadius: 8, fontSize: 12 }}
                  labelStyle={{ color: '#e5e7eb' }}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} iconType="line" />
                {SERIES.map((s) => (
                  <Line
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    name={s.label}
                    stroke={s.color}
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={false}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </MdPanel>
    </Gated>
  );
}
