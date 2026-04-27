import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import {
  mdCurrencyCompact,
  periodLabel,
} from '@/lib/management-dashboard/format';
import { MdEmpty, MdPanel } from '../shared/panel';
import { Skeleton } from '@/components/ui/skeleton';

const COLORS = ['#f472b6', '#60a5fa', '#d1d5db'];

/**
 * Revenue-by-gender donut. Headline = dominant share; sub = counterpart +
 * average revenue per patient per gender (controls for one customer paying
 * multiple times — more actionable than raw txn counts).
 */
export function GenderRevenuePanel() {
  const { committed, state } = useManagementFilters();
  const q = useQuery({
    queryKey: ['md', 'gender-revenue', committed],
    queryFn: () => mdApi.genderRevenue(committed),
    placeholderData: keepPreviousData,
  });

  const data = q.data;
  const chartData = useMemo(() => {
    if (!data) return [];
    return [
      { name: 'Female', value: data.female.revenue },
      { name: 'Male', value: data.male.revenue },
      { name: 'Unknown', value: data.unknown.revenue },
    ];
  }, [data]);

  if (q.isLoading) {
    return (
      <MdPanel title="Sales by Gender" subtitle={<span className="whitespace-nowrap text-[10.5px]">{periodLabel(state.from, state.to)}</span>} inlineSubtitle>
        <Skeleton className="h-[130px] w-full" />
      </MdPanel>
    );
  }

  const totalRevenue = data?.total.revenue ?? 0;
  if (!data || totalRevenue === 0) {
    return (
      <MdPanel title="Sales by Gender" subtitle={<span className="whitespace-nowrap text-[10.5px]">{periodLabel(state.from, state.to)}</span>} inlineSubtitle>
        <MdEmpty>No sales in range</MdEmpty>
      </MdPanel>
    );
  }

  const femaleShare = data.female.share ?? 0;
  const maleShare = data.male.share ?? 0;
  const unknownShare = data.unknown.share ?? 0;
  const [domLabel, domShare] = femaleShare >= maleShare ? ['Female', femaleShare] : ['Male', maleShare];
  const otherLabel = domLabel === 'Female' ? 'Male' : 'Female';
  const otherShare = domLabel === 'Female' ? maleShare : femaleShare;

  return (
    <MdPanel title="Sales by Gender" subtitle={<span className="whitespace-nowrap text-[10.5px]">{periodLabel(state.from, state.to)}</span>} inlineSubtitle>
      <div className="flex items-center gap-4">
        <div className="size-28 shrink-0">
          <ResponsiveContainer>
            <PieChart>
              <Pie data={chartData} dataKey="value" innerRadius={34} outerRadius={52} strokeWidth={0}>
                {chartData.map((_, i) => (
                  <Cell key={i} fill={COLORS[i]} />
                ))}
              </Pie>
              <Tooltip
                formatter={(v: number) => mdCurrencyCompact(v)}
                contentStyle={{ fontSize: 12, borderRadius: 6 }}
              />
            </PieChart>
          </ResponsiveContainer>
        </div>
        <div className="min-w-0 flex-1 text-[12.5px]">
          <div className="text-lg font-semibold tracking-tight text-fg">
            {domShare.toFixed(1)}% {domLabel}
          </div>
          <div className="text-fg-muted">
            {otherShare.toFixed(1)}% {otherLabel}
            {unknownShare >= 5 && <span> · {unknownShare.toFixed(1)}% unknown</span>}
          </div>
          <div className="mt-1 text-[11.5px] text-fg-subtle">Avg {mdCurrencyCompact(data.female.avg_per_patient)}/F</div>
          <div className="text-[11.5px] text-fg-subtle">Avg {mdCurrencyCompact(data.male.avg_per_patient)}/M</div>
        </div>
      </div>
    </MdPanel>
  );
}
