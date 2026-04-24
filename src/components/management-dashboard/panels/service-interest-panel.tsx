import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { periodLabel } from '@/lib/management-dashboard/format';
import { MdEmpty, MdPanel } from '../shared/panel';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * Top-5 services leads enquire about, each split into Female / Male /
 * Unknown stacked segments. Rendered in the compact KPI-tile style so
 * it sits cleanly alongside Revenue by Gender / Sales Momentum / Avg
 * Values in the Overview KPI strip.
 */
export function ServiceInterestPanel() {
  const { committed, state } = useManagementFilters();
  const q = useQuery({
    queryKey: ['md', 'service-interest', committed],
    queryFn: () => mdApi.leadServiceInterest(committed),
    placeholderData: keepPreviousData,
  });

  const rows = q.data?.rows ?? [];
  const max = rows.reduce((m, r) => Math.max(m, r.total), 0) || 1;

  return (
    <MdPanel
      title="Service Interest"
      subtitle={<span className="font-medium">{periodLabel(state.from, state.to)}</span>}
      inlineSubtitle
    >
      {q.isLoading ? (
        <div className="space-y-1.5">
          {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-5 w-full" />)}
        </div>
      ) : rows.length === 0 ? (
        <MdEmpty>No service interest data</MdEmpty>
      ) : (
        <ul className="space-y-1.5">
          {rows.map((r) => {
            const outerPct = Math.max(6, (r.total / max) * 100);
            const fPct = r.total > 0 ? (r.female / r.total) * 100 : 0;
            const mPct = r.total > 0 ? (r.male / r.total) * 100 : 0;
            const uPct = r.total > 0 ? (r.unknown / r.total) * 100 : 0;
            return (
              <li
                key={r.service_id}
                className="grid grid-cols-[minmax(0,5rem)_minmax(0,1fr)_auto] items-center gap-2 text-[11.5px] leading-tight"
              >
                <span className="truncate font-medium text-slate-700" title={r.service_name}>
                  {r.service_name}
                </span>
                <div
                  className="h-2 rounded-full bg-hairline/40"
                  title={`${r.service_name}: ${r.total} (F ${r.female} · M ${r.male}${r.unknown ? ` · U ${r.unknown}` : ''})`}
                >
                  <div
                    className="flex h-full overflow-hidden rounded-full"
                    style={{ width: `${outerPct.toFixed(2)}%` }}
                  >
                    <div className="h-full bg-pink-400" style={{ width: `${fPct.toFixed(2)}%` }} />
                    <div className="h-full bg-blue-400" style={{ width: `${mPct.toFixed(2)}%` }} />
                    {uPct > 0 && <div className="h-full bg-gray-300" style={{ width: `${uPct.toFixed(2)}%` }} />}
                  </div>
                </div>
                <span className="shrink-0 tabular-nums font-semibold text-slate-900">
                  {r.total.toLocaleString()}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </MdPanel>
  );
}
