import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { mdPercent } from '@/lib/management-dashboard/format';
import { MdEmpty, MdPanel } from '../shared/panel';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';

type SortKey = 'net_revenue' | 'conversion_rate' | 'avg_value';

export function BranchLeaderboardPanel() {
  const { committed } = useManagementFilters();
  const [sort, setSort] = useState<SortKey>('net_revenue');
  const q = useQuery({
    queryKey: ['md', 'branches', committed],
    queryFn: () => mdApi.branches(committed),
    placeholderData: keepPreviousData,
  });

  const rows = q.data?.rows ?? [];
  const sorted = useMemo(() => {
    return rows.slice().sort((a, b) => numericDesc(a[sort], b[sort]));
  }, [rows, sort]);

  return (
    <MdPanel
      title="Branch Leaderboard"
      actions={
        <Select
          value={sort}
          onChange={(e) => setSort(e.target.value as SortKey)}
          className="h-8 text-xs"
        >
          <option value="net_revenue">Revenue</option>
          <option value="conversion_rate">Conversion</option>
          <option value="avg_value">Avg value</option>
        </Select>
      }
    >
      {q.isLoading ? (
        <div className="space-y-1.5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-6 w-full" />
          ))}
        </div>
      ) : sorted.length === 0 ? (
        <MdEmpty>No branches in scope</MdEmpty>
      ) : (
        <div className="overflow-x-auto">
          <div className="grid min-w-full grid-cols-[1.5rem_minmax(0,1fr)_6rem_3.5rem_6rem] gap-2 border-b border-hairline/60 pb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
            <span>#</span>
            <span>Branch</span>
            <span className="text-right">Revenue</span>
            <span className="text-right">Conv.</span>
            <span className="text-right">Avg</span>
          </div>
          <ul className="divide-y divide-hairline/25">
            {sorted.map((r, i) => (
              <li
                key={r.branch_id}
                className="grid grid-cols-[1.5rem_minmax(0,1fr)_6rem_3.5rem_6rem] items-baseline gap-2 py-1.5 text-[12px] leading-[1.4] transition-colors hover:bg-slate-50/70"
              >
                <span className="text-slate-400 tabular-nums">{i + 1}</span>
                <span className="truncate font-medium text-slate-700" title={r.branch_name}>
                  {r.branch_name}
                </span>
                <Money value={r.net_revenue} />
                <span
                  className={cn(
                    'text-right tabular-nums font-semibold',
                    r.conversion_rate === null ? 'text-slate-400' : 'text-slate-900',
                  )}
                >
                  {mdPercent(r.conversion_rate)}
                </span>
                <Money value={r.avg_value} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </MdPanel>
  );
}

/**
 * Compact PKR amount rendered with the tiny-prefix convention from the
 * Stats panel: 10px uppercase "PKR" slate-400 next to a semibold slate-
 * 900 number. Nulls fall back to an em-dash in muted slate.
 */
function Money({ value }: { value: number | null | undefined }) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return <span className="text-right tabular-nums text-slate-400">—</span>;
  }
  return (
    <span className="flex items-baseline justify-end gap-1 tabular-nums">
      <span className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-slate-400">
        PKR
      </span>
      <span className="font-semibold text-slate-900">{formatCompact(value)}</span>
    </span>
  );
}

/**
 * M / K abbreviations, 1 decimal. Matches mdCurrencyCompact output but
 * without the "PKR " prefix so the `Money` component can style the
 * prefix separately (tiny slate-400) from the number (bold slate-900).
 */
function formatCompact(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return Math.round(n).toLocaleString();
}

function numericDesc(a: number | null | undefined, b: number | null | undefined) {
  const an = a === null || a === undefined ? -Infinity : a;
  const bn = b === null || b === undefined ? -Infinity : b;
  return bn - an;
}
