import { useQuery, keepPreviousData } from '@tanstack/react-query';

import { Gated } from '../shared/gated';
import { MdPanel, MdEmpty } from '../shared/panel';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { DASHBOARD_PERMS as P } from '@/lib/management-dashboard/permissions';
import { mdPercent } from '@/lib/management-dashboard/format';

// Sequential stages narrow as leads drop through — width scales to the
// max count in the funnel so shape stays readable regardless of scale.
const STAGE_TINTS: Record<string, string> = {
  generated: 'bg-indigo-500/25 ring-indigo-400/40',
  booked: 'bg-amber-500/25 ring-amber-400/40',
  arrived: 'bg-sky-500/25 ring-sky-400/40',
  converted: 'bg-emerald-500/25 ring-emerald-400/40',
};

export function LeadsFunnelPanel() {
  const { committed } = useManagementFilters();
  const q = useQuery({
    queryKey: ['md', 'leads-funnel', committed],
    queryFn: () => mdApi.leadsFunnel(committed),
    placeholderData: keepPreviousData,
  });

  const stages = q.data?.stages ?? [];
  const empty = !q.isLoading && stages.length === 0;
  const maxCount = Math.max(1, ...stages.map((s) => s.count));

  return (
    <Gated gate={P.marketing.leadsFunnel}>
      <MdPanel
        title="Conversion funnel"
        subtitle="Generated → Booked → Arrived → Converted"
      >
        {empty ? (
          <MdEmpty>No leads in this window.</MdEmpty>
        ) : (
          <div className="space-y-2">
            {stages.map((s, i) => {
              const widthPct = Math.round((s.count / maxCount) * 100);
              const tint = STAGE_TINTS[s.key] ?? 'bg-white/10 ring-white/20';
              return (
                <div key={s.key}>
                  <div className="mb-1 flex items-center justify-between text-12 text-fg-muted">
                    <span className="font-medium text-fg">{s.label}</span>
                    <span className="tabular-nums">
                      {s.count.toLocaleString()}
                      {i > 0 && (
                        <span className="ml-2 text-fg-subtle">
                          {mdPercent(s.pct_of_prev / 100)} of prev
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="h-6 w-full rounded-md bg-white/[0.03] ring-1 ring-inset ring-white/[0.06]">
                    <div
                      className={`h-full rounded-md ring-1 ring-inset ${tint}`}
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </MdPanel>
    </Gated>
  );
}
