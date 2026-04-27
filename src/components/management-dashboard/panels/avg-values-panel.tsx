import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Line, LineChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { mdCurrencyFull, shortMonth } from '@/lib/management-dashboard/format';
import type { AvgValueResponse } from '@/lib/management-dashboard/types';
import { MdPanel } from '../shared/panel';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';

/**
 * ATV (txn-level average) and ACV (converted-patient average) share this
 * tile. Both are trailing-12-month; only the field and accent colour differ.
 */
export function AvgValuesPanel() {
  const { state } = useManagementFilters();
  const atv = useQuery({
    queryKey: ['md', 'atv', state.branches],
    queryFn: () => mdApi.avgTransactionValue(state.branches),
    placeholderData: keepPreviousData,
  });
  const acv = useQuery({
    queryKey: ['md', 'acv', state.branches],
    queryFn: () => mdApi.avgConversionValue(state.branches),
    placeholderData: keepPreviousData,
  });

  return (
    <MdPanel
      title="Avg Transaction Value"
      subtitle={<span className="whitespace-nowrap text-[10.5px]">Trailing 12 mo</span>}
      inlineSubtitle
    >
      <div className="flex flex-col gap-3">
        <AvgHalf
          data={atv.data}
          loading={atv.isLoading}
          valueField="atv"
          color="#6366f1"
          deltaSuffix="vs 3mo"
        />
        <div className="text-[14px] font-semibold tracking-tight text-fg">
          Avg Conversion Value
        </div>
        <AvgHalf
          data={acv.data}
          loading={acv.isLoading}
          valueField="acv"
          color="#10b981"
          deltaSuffix="vs 3mo"
        />
      </div>
    </MdPanel>
  );
}

function AvgHalf({
  data,
  loading,
  valueField,
  color,
  deltaSuffix,
}: {
  data: AvgValueResponse | undefined;
  loading: boolean;
  valueField: 'atv' | 'acv';
  color: string;
  deltaSuffix: string;
}) {
  const latestValue = data?.latest?.[valueField] ?? 0;
  const series = (data?.series ?? []).map((p) => ({ month: p.month, value: p[valueField] ?? 0 }));
  const pct = data?.prior3_delta_pct ?? null;
  const latestMonth = series.length > 0 ? series[series.length - 1].month : null;

  if (loading) return <Skeleton className="h-8 w-full" />;

  return (
    <div className="flex items-center gap-3">
      <div className="h-8 flex-1 min-w-0">
        {series.length > 0 && (
          <ResponsiveContainer>
            <LineChart data={series} margin={{ top: 2, right: 2, bottom: 2, left: 2 }}>
              {/* YAxis is hidden but needed to override Recharts' default */}
              {/* [0, max] domain — that baseline makes clustered series */}
              {/* (e.g. 12k–13k over 12 months) render as a near-flat line. */}
              {/* Pinning domain to [dataMin, dataMax] with 5% padding lets */}
              {/* month-over-month variation use the full vertical space. */}
              <YAxis
                hide
                domain={[
                  (dataMin: number) => dataMin * 0.95,
                  (dataMax: number) => dataMax * 1.05,
                ]}
              />
              <Line
                type="monotone"
                dataKey="value"
                stroke={color}
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
              <Tooltip
                formatter={(v: number) => mdCurrencyFull(v)}
                labelFormatter={(_, p) => p?.[0]?.payload?.month ?? ''}
                contentStyle={{ fontSize: 11, borderRadius: 6 }}
              />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
      <div className="flex items-center gap-2 whitespace-nowrap leading-tight">
        <div className="flex flex-col items-end">
          <div className="flex items-baseline gap-1 text-fg">
            {latestValue ? (
              <>
                <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-subtle">
                  PKR
                </span>
                <span className="text-[14px] font-semibold tracking-tight tabular-nums">
                  {Math.round(latestValue).toLocaleString()}
                </span>
              </>
            ) : (
              <span className="text-[14px] font-semibold text-fg">—</span>
            )}
          </div>
          {latestMonth && (
            <div className="text-[10px] uppercase tracking-wide text-fg-subtle">
              {shortMonth(latestMonth)}
            </div>
          )}
        </div>
        {pct !== null && pct !== undefined && (
          <div
            className={cn(
              'text-[11px] tabular-nums',
              pct > 0 ? 'text-success' : pct < 0 ? 'text-danger' : 'text-fg-subtle',
            )}
          >
            {pct > 0 ? '+' : ''}
            {pct.toFixed(1)}% {deltaSuffix}
          </div>
        )}
      </div>
    </div>
  );
}
