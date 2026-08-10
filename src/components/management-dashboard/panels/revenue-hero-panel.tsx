import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Wallet, TrendingUp, TrendingDown } from 'lucide-react';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import {
  formatRangeLabel,
  mdCurrencyFull,
  periodLabel,
} from '@/lib/management-dashboard/format';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';

/**
 * Revenue "hero" KPI — the flagship visual on the Overview tab. Shows the
 * period's total revenue as a headline number on a solid indigo fill, with
 * a MoM trend chip. Deliberately NOT wrapped in `MdPanel`: the hero card
 * is stylistically distinct (indigo fill + white text) so it stands apart
 * from the white sibling cards next to it.
 *
 * Data source shared with `SalesMomentumPanel` (same `md/overview` query key
 * so React Query dedupes the request), permission gate mirrored — a user
 * without `dashboard.overview.sales_momentum.view` never sees either card.
 */
export function RevenueHeroPanel() {
  const { committed, state } = useManagementFilters();
  const q = useQuery({
    queryKey: ['md', 'overview', committed],
    queryFn: () => mdApi.overview(committed),
    placeholderData: keepPreviousData,
  });

  const d = q.data?.sales_deltas;
  const current = d?.current ?? null;
  const mom = d?.mom;

  return (
    <section
      className={cn(
        'relative flex min-h-[140px] flex-col justify-between overflow-hidden rounded-2xl p-5',
        'bg-gradient-to-br from-accent-cyan to-accent-cyan-hover text-white',
        'shadow-lg shadow-accent-cyan/25',
      )}
    >
      {/* Top row — icon badge (left) + trend chip (right) */}
      <div className="flex items-start justify-between">
        <div className="grid size-10 place-items-center rounded-xl bg-white/15 backdrop-blur-sm">
          <Wallet className="size-5" strokeWidth={2} />
        </div>
        {q.isLoading ? (
          <Skeleton className="h-6 w-16 rounded-full bg-white/20" />
        ) : mom && mom.delta_pct !== null && mom.delta_pct !== undefined ? (
          <TrendChip pct={mom.delta_pct} previous={mom.previous} range={formatRangeLabel(mom.from, mom.to)} />
        ) : null}
      </div>

      {/* Bottom row — value + label */}
      <div className="mt-4 flex flex-col gap-1">
        <div className="flex items-baseline gap-2 leading-none">
          {q.isLoading ? (
            <Skeleton className="h-8 w-40 bg-white/20" />
          ) : current === null ? (
            <span className="text-22 font-semibold tracking-tight">—</span>
          ) : (
            <span className="text-[28px] font-semibold tracking-tight tabular-nums">
              {mdCurrencyFull(current)}
            </span>
          )}
        </div>
        <div className="text-12 text-white/75">
          Revenue · {periodLabel(state.from, state.to)}
        </div>
      </div>
    </section>
  );
}

function TrendChip({ pct, previous, range }: { pct: number; previous: number; range: string }) {
  // On the indigo hero card, both positive and negative deltas need to
  // stay legible on a saturated background — use lightened success/danger
  // washes rather than the app's default soft variants (which are tuned
  // for a light canvas card).
  const isUp = pct >= 0;
  const tint = isUp ? 'bg-emerald-400/25 text-emerald-100' : 'bg-rose-400/25 text-rose-100';
  const Icon = isUp ? TrendingUp : TrendingDown;
  return (
    <span
      className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-11 font-semibold tabular-nums', tint)}
      title={`vs ${range}: ${mdCurrencyFull(previous)}`}
    >
      <Icon className="size-3" strokeWidth={2.5} />
      {isUp ? '+' : ''}{pct.toFixed(1)}%
    </span>
  );
}
