import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { Clock, Zap, TimerReset } from 'lucide-react';

import { Gated } from '../shared/gated';
import { MdPanel } from '../shared/panel';
import { MetricTile } from '../shared/metric';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { DASHBOARD_PERMS as P } from '@/lib/management-dashboard/permissions';

/**
 * "How fast do we move?" panel — pair of KPIs:
 *   • Median time-to-conversion (days, lead created → status=converted)
 *   • Median response time (hours, lead created → first agent comment)
 *
 * A "still waiting" sub-tile surfaces leads that have no first-touch
 * comment yet, so agents can see the backlog they're accumulating.
 */
export function LeadsTimeMetricsPanel() {
  const { committed } = useManagementFilters();
  const ttc = useQuery({
    queryKey: ['md', 'leads-ttc', committed],
    queryFn: () => mdApi.leadsTimeToConversion(committed),
    placeholderData: keepPreviousData,
  });
  const rt = useQuery({
    queryKey: ['md', 'leads-response-time', committed],
    queryFn: () => mdApi.leadsResponseTime(committed),
    placeholderData: keepPreviousData,
  });

  const placeholder = <div className="h-5 w-14 animate-pulse rounded bg-white/[0.05]" />;

  return (
    <Gated gate={P.marketing.leadsFunnel}>
      <MdPanel title="Sales cycle" subtitle="Median times through the pipeline">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <MetricTile
            label="Time to convert (median)"
            value={ttc.isLoading ? '—' : `${Math.round(ttc.data?.median_days ?? 0)}d`}
            sub={ttc.isLoading || !ttc.data ? undefined : `p90: ${Math.round(ttc.data.p90_days)}d · n=${ttc.data.sample_size}`}
            tone="emerald"
            icon={Clock}
            loading={ttc.isLoading}
            loadingPlaceholder={placeholder}
            emphasized
          />
          <MetricTile
            label="First response (median)"
            value={rt.isLoading ? '—' : `${Math.round(rt.data?.median_hours ?? 0)}h`}
            sub={rt.isLoading || !rt.data ? undefined : `p90: ${Math.round(rt.data.p90_hours)}h · n=${rt.data.sample_size}`}
            tone="sky"
            icon={Zap}
            loading={rt.isLoading}
            loadingPlaceholder={placeholder}
          />
          <MetricTile
            label="Awaiting first touch"
            value={rt.isLoading ? '—' : String(rt.data?.pending_first_touch ?? 0)}
            sub="Leads with no agent comment yet"
            tone="rose"
            icon={TimerReset}
            loading={rt.isLoading}
            loadingPlaceholder={placeholder}
          />
        </div>
      </MdPanel>
    </Gated>
  );
}
