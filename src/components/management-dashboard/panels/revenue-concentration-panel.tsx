import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from 'recharts';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { mdCurrencyCompact } from '@/lib/management-dashboard/format';
import { MdEmpty, MdPanel } from '../shared/panel';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * Revenue concentration — Top-20% / Top-10% share headlines + a Lorenz
 * curve (x: patient percentile, y: cumulative revenue share).
 */
export function RevenueConcentrationPanel() {
  const { committed } = useManagementFilters();
  const q = useQuery({
    queryKey: ['md', 'patients', committed, false],
    queryFn: () => mdApi.patients(committed, 12, false),
    placeholderData: keepPreviousData,
  });

  const c = q.data?.concentration;

  return (
    <MdPanel title="Revenue Concentration">
      {q.isLoading ? (
        <Skeleton className="h-[200px] w-full" />
      ) : !c ? (
        <MdEmpty>No concentration data</MdEmpty>
      ) : (
        <div className="flex flex-col gap-3">
          <div>
            <div className="text-base font-semibold tracking-tight text-fg">
              Top 20% = {c.top_20_pct_share ?? 0}% of revenue
            </div>
            <div className="text-[11.5px] text-fg-subtle">
              Top 10% = {c.top_10_pct_share ?? 0}% · {c.total_patients ?? 0} patients · {mdCurrencyCompact(c.total_revenue ?? 0)}
            </div>
          </div>
          <div className="h-[160px] w-full">
            <ResponsiveContainer>
              <LineChart
                data={(c.lorenz ?? []).map((p) => ({ x: p.x, y: p.y }))}
                margin={{ top: 4, right: 4, left: 0, bottom: 0 }}
              >
                <XAxis type="number" dataKey="x" domain={[0, 100]} hide />
                <YAxis type="number" dataKey="y" domain={[0, 100]} hide />
                <ReferenceLine
                  // Line of perfect equality (y = x). Distance between it and
                  // the Lorenz curve visualises inequality at a glance.
                  segment={[{ x: 0, y: 0 }, { x: 100, y: 100 }]}
                  stroke="#d1d5db"
                  strokeDasharray="4 4"
                />
                <Line
                  type="monotone"
                  dataKey="y"
                  stroke="#6366f1"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </MdPanel>
  );
}
