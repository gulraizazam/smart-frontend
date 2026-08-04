import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { CheckCircle2, TrendingUp, Trash2, Users, Wallet } from 'lucide-react';

import { Gated } from '../shared/gated';
import { MetricTile } from '../shared/metric';
import { mdApi } from '@/lib/management-dashboard/api';
import { mdCurrencyCompact, mdPercent } from '@/lib/management-dashboard/format';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { DASHBOARD_PERMS as P } from '@/lib/management-dashboard/permissions';

/**
 * The KPI row that anchors the top of the Marketing → Leads dashboard.
 * Five tiles: Total / Converted / Conversion % / Junk / Revenue.
 *
 * One API call — the backend's /leads-overview is deliberately cheap so
 * this row loads in a single round-trip even on the busy accounts.
 */
export function LeadsOverviewKpiRow() {
  const { committed } = useManagementFilters();
  const q = useQuery({
    queryKey: ['md', 'leads-overview', committed],
    queryFn: () => mdApi.leadsOverview(committed),
    placeholderData: keepPreviousData,
  });

  const d = q.data;
  const loading = q.isLoading;
  const placeholder = <div className="h-5 w-14 animate-pulse rounded bg-white/[0.05]" />;

  return (
    <Gated gate={P.marketing.leadsOverview}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <MetricTile
          label="Total leads"
          value={loading ? '—' : String(d?.total ?? 0)}
          tone="indigo"
          icon={Users}
          loading={loading}
          loadingPlaceholder={placeholder}
          emphasized
        />
        <MetricTile
          label="Converted"
          value={loading ? '—' : String(d?.converted ?? 0)}
          tone="emerald"
          icon={CheckCircle2}
          loading={loading}
          loadingPlaceholder={placeholder}
        />
        <MetricTile
          label="Conversion rate"
          value={loading ? '—' : mdPercent((d?.converted_pct ?? 0) / 100)}
          tone="sky"
          icon={TrendingUp}
          loading={loading}
          loadingPlaceholder={placeholder}
        />
        <MetricTile
          label="Junk"
          value={loading ? '—' : String(d?.junk ?? 0)}
          sub={loading ? undefined : `${mdPercent((d?.junk_pct ?? 0) / 100)} of total`}
          tone="rose"
          icon={Trash2}
          loading={loading}
          loadingPlaceholder={placeholder}
        />
        <MetricTile
          label="Revenue attributed"
          value={loading ? '—' : mdCurrencyCompact(d?.revenue ?? 0)}
          tone="amber"
          icon={Wallet}
          loading={loading}
          loadingPlaceholder={placeholder}
        />
      </div>
    </Gated>
  );
}
