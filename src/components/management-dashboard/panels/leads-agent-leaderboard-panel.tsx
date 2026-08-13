import { useMemo, useState } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { ArrowDown, ArrowUp } from 'lucide-react';

import { Gated } from '../shared/gated';
import { MdPanel, MdEmpty } from '../shared/panel';
import { mdApi, type LeadsAgentRow } from '@/lib/management-dashboard/api';
import { mdCurrencyCompact, mdPercent } from '@/lib/management-dashboard/format';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { DASHBOARD_PERMS as P } from '@/lib/management-dashboard/permissions';

type SortKey = 'name' | 'generated' | 'converted' | 'conversion_pct' | 'revenue';
type SortDir = 'asc' | 'desc';

const COLS: { key: SortKey; label: string; align: 'left' | 'right' }[] = [
  { key: 'name', label: 'Agent', align: 'left' },
  { key: 'generated', label: 'Generated', align: 'right' },
  { key: 'converted', label: 'Converted', align: 'right' },
  { key: 'conversion_pct', label: 'Conv %', align: 'right' },
  { key: 'revenue', label: 'Revenue', align: 'right' },
];

/**
 * Per-agent leaderboard — leads owned, conversions, and revenue.
 * Sortable by any numeric column; default sort = Generated desc so the
 * top of the list is who's doing the most volume.
 */
export function LeadsAgentLeaderboardPanel() {
  const { committed } = useManagementFilters();
  const q = useQuery({
    queryKey: ['md', 'leads-agent-leaderboard', committed],
    queryFn: () => mdApi.leadsAgentLeaderboard(committed),
    placeholderData: keepPreviousData,
  });
  const [sortKey, setSortKey] = useState<SortKey>('generated');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  const rows: LeadsAgentRow[] = q.data?.items ?? [];
  const sorted = useMemo(() => {
    const arr = [...rows];
    arr.sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (typeof av === 'string' || typeof bv === 'string') {
        return sortDir === 'asc'
          ? String(av ?? '').localeCompare(String(bv ?? ''))
          : String(bv ?? '').localeCompare(String(av ?? ''));
      }
      const an = Number(av ?? 0);
      const bn = Number(bv ?? 0);
      return sortDir === 'asc' ? an - bn : bn - an;
    });
    return arr;
  }, [rows, sortKey, sortDir]);

  const empty = !q.isLoading && sorted.length === 0;

  function toggle(k: SortKey) {
    if (k === sortKey) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(k);
      setSortDir(k === 'name' ? 'asc' : 'desc');
    }
  }

  return (
    <Gated gate={P.marketing.leadsLeaderboard}>
      <MdPanel
        title="Agent leaderboard"
        subtitle="Who's owning + converting + earning"
      >
        {empty ? (
          <MdEmpty>No agent activity in this window.</MdEmpty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-12">
              <thead>
                <tr className="border-b border-white/[0.06]">
                  {COLS.map((c) => {
                    const active = c.key === sortKey;
                    const dirIcon = active ? (sortDir === 'asc' ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />) : null;
                    return (
                      <th
                        key={c.key}
                        scope="col"
                        className={`whitespace-nowrap px-2 py-1.5 font-medium text-fg-subtle ${c.align === 'right' ? 'text-right' : 'text-left'}`}
                      >
                        <button
                          type="button"
                          onClick={() => toggle(c.key)}
                          className={`inline-flex items-center gap-1 hover:text-fg ${active ? 'text-fg' : ''}`}
                        >
                          {c.label}
                          {dirIcon}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {sorted.map((r) => (
                  <tr key={r.user_id ?? 'system'} className="border-b border-white/[0.03] last:border-0">
                    <td className="px-2 py-1.5 text-fg">{r.name}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-fg">{r.generated}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-fg-muted">{r.converted}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-fg-muted">{mdPercent(r.conversion_pct / 100)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-fg">{mdCurrencyCompact(r.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </MdPanel>
    </Gated>
  );
}
