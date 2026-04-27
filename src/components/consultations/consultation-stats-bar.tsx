import { useQuery } from '@tanstack/react-query';
import { CalendarCheck, CalendarOff, CalendarRange, CalendarX, Layers, Sun } from 'lucide-react';
import { cn } from '@/lib/cn';
import {
  consultationsApi,
  type ConsultancyListFilters,
  type ConsultancyStatistics,
} from '@/lib/consultations-api';

/**
 * Top-of-page counts strip mirroring the legacy Bootstrap "tiles" row
 * above the consultancy table. Six numbers come back from
 * `GET /api/consultancy/statistics/data` keyed by:
 *   total, scheduled, non_scheduled, today, this_week, this_month
 *
 * Counts respect the same filters as the table so the strip and grid
 * stay in sync — pass `filters` from the route file. Server caches the
 * result for 5 minutes per filter hash.
 */

type StatKey = 'total' | 'scheduled' | 'non_scheduled' | 'today' | 'this_week' | 'this_month';

const TILES: Array<{
  key: StatKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Tailwind classes for the icon chip. */
  tone: string;
}> = [
  { key: 'total', label: 'Total', icon: Layers, tone: 'bg-brand-blue/10 text-brand-blue ring-brand-blue/20' },
  { key: 'scheduled', label: 'Scheduled', icon: CalendarCheck, tone: 'bg-success/10 text-success ring-success/20' },
  { key: 'non_scheduled', label: 'Unscheduled', icon: CalendarOff, tone: 'bg-warning/10 text-warning ring-warning/20' },
  { key: 'today', label: 'Today', icon: Sun, tone: 'bg-accent-cyan/10 text-accent-cyan-hover ring-accent-cyan/20' },
  { key: 'this_week', label: 'This week', icon: CalendarRange, tone: 'bg-fg/5 text-fg-muted ring-hairline' },
  { key: 'this_month', label: 'This month', icon: CalendarX, tone: 'bg-fg/5 text-fg-muted ring-hairline' },
];

function readCount(stats: ConsultancyStatistics | undefined, key: StatKey): number | null {
  if (!stats) return null;
  const raw = stats[key];
  if (raw === undefined || raw === null) return null;
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) ? n : null;
}

interface Props {
  filters: Partial<ConsultancyListFilters>;
}

export function ConsultationStatsBar({ filters }: Props) {
  const query = useQuery({
    // Strip pagination keys so the count cache isn't fragmented per
    // page — `total` is the same regardless of which slice the table is
    // currently displaying.
    queryKey: ['consultations', 'statistics', stripPagination(filters)],
    queryFn: () => consultationsApi.statistics(stripPagination(filters)),
    staleTime: 60_000,
  });

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
      {TILES.map(({ key, label, icon: Icon, tone }) => {
        const value = readCount(query.data, key);
        return (
          <div
            key={key}
            className="flex items-center gap-3 rounded-xl bg-elevated px-3 py-2.5 shadow-xs ring-1 ring-inset ring-hairline"
          >
            <span className={cn('inline-flex size-8 items-center justify-center rounded-lg ring-1 ring-inset', tone)}>
              <Icon className="size-4" />
            </span>
            <div className="min-w-0">
              <div className="text-[11px] font-medium uppercase tracking-wide text-fg-subtle">{label}</div>
              <div className="text-[18px] font-semibold leading-tight text-fg nums-tabular">
                {query.isLoading ? (
                  <span className="inline-block h-5 w-10 animate-pulse rounded bg-surface" />
                ) : value === null ? (
                  <span className="text-fg-subtle">—</span>
                ) : (
                  value.toLocaleString()
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function stripPagination<T extends { page?: unknown; per_page?: unknown }>(f: T): Omit<T, 'page' | 'per_page'> {
  const { page: _p, per_page: _pp, ...rest } = f;
  return rest;
}
