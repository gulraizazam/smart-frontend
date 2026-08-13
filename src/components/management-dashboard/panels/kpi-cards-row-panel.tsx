import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Activity,
  Stethoscope,
  TrendingUp,
  Wallet,
  ArrowUp,
  ArrowDown,
  type LucideIcon,
} from 'lucide-react';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { mdCurrencyFull, periodLabel } from '@/lib/management-dashboard/format';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';

/**
 * Dashboard row-1: four big KPI cards (Sales · Revenue · Consultations ·
 * Treatments) built on the same `md/overview` query the old StatsPanel /
 * SalesMomentum / RevenueHero used, so they all dedupe to one request.
 *
 * These four cards replace three earlier surfaces (the compact StatsPanel
 * tiles, the RevenueHero card, and the SalesMomentum/AvgValues KPI strip)
 * with one prominent row — the "at-a-glance" surface of the dashboard.
 *
 * Each card is a self-contained div (not a MdPanel) so the row reads as
 * four discrete cards on the canvas, matching the reference mockup.
 *
 * Deltas come from `stats.deltas.*_pct`. `null` = no meaningful baseline
 * (previous period was 0), rendered as an em-dash chip.
 */
export function KpiCardsRowPanel() {
  const { committed, state } = useManagementFilters();
  const q = useQuery({
    queryKey: ['md', 'overview', committed],
    queryFn: () => mdApi.overview(committed),
    placeholderData: keepPreviousData,
  });

  const s = q.data?.stats;
  const d = s?.deltas;
  const period = periodLabel(state.from, state.to);

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <KpiCard
        label="Sales"
        period={period}
        value={s ? mdCurrencyFull(s.sales) : null}
        deltaPct={d?.sales_pct ?? null}
        loading={q.isLoading}
        icon={Wallet}
        tint="emerald"
      />
      <KpiCard
        label="Revenue"
        period={period}
        value={s ? mdCurrencyFull(s.revenue) : null}
        deltaPct={d?.revenue_pct ?? null}
        loading={q.isLoading}
        icon={TrendingUp}
        tint="indigo"
      />
      <KpiCard
        label="Consultations"
        period={period}
        value={s ? formatCount(s.consultations_arrived, s.consultations_total) : null}
        deltaPct={d?.consultations_arrived_pct ?? null}
        loading={q.isLoading}
        icon={Stethoscope}
        tint="sky"
      />
      <KpiCard
        label="Treatments"
        period={period}
        value={s ? formatCount(s.treatments_arrived, s.treatments_total) : null}
        deltaPct={d?.treatments_arrived_pct ?? null}
        loading={q.isLoading}
        icon={Activity}
        tint="violet"
      />
    </div>
  );
}

/**
 * Format a "N of M arrived" pair as "N / M". If total is missing (or
 * equal to arrived), collapse to just the arrived count so the card
 * doesn't render "N / N" clutter.
 */
function formatCount(arrived: number | null | undefined, total: number | null | undefined): string {
  if (arrived == null) return '—';
  const a = Math.round(arrived).toLocaleString();
  if (total == null || total === arrived) return a;
  return `${a} / ${Math.round(total).toLocaleString()}`;
}

type Tint = 'emerald' | 'indigo' | 'sky' | 'violet';

const TINT_CLASSES: Record<Tint, { badgeBg: string; badgeFg: string }> = {
  emerald: { badgeBg: 'bg-emerald-100 dark:bg-emerald-500/15', badgeFg: 'text-emerald-600 dark:text-emerald-400' },
  indigo:  { badgeBg: 'bg-accent-cyan-soft', badgeFg: 'text-accent-cyan' },
  sky:     { badgeBg: 'bg-sky-100 dark:bg-sky-500/15', badgeFg: 'text-sky-600 dark:text-sky-400' },
  violet:  { badgeBg: 'bg-violet-100 dark:bg-violet-500/15', badgeFg: 'text-violet-600 dark:text-violet-400' },
};

function KpiCard({
  label,
  period,
  value,
  deltaPct,
  loading,
  icon: Icon,
  tint,
}: {
  label: string;
  period: string;
  value: string | null;
  deltaPct: number | null;
  loading: boolean;
  icon: LucideIcon;
  tint: Tint;
}) {
  const t = TINT_CLASSES[tint];
  return (
    <div className="relative flex min-h-[140px] flex-col justify-between overflow-hidden rounded-2xl border border-hairline bg-elevated p-5 shadow-sm">
      {/* Top row: icon badge + trend chip */}
      <div className="flex items-start justify-between">
        <div className={cn('grid size-10 place-items-center rounded-xl', t.badgeBg, t.badgeFg)}>
          <Icon className="size-5" strokeWidth={2} />
        </div>
        {loading ? (
          <Skeleton className="h-6 w-14 rounded-full" />
        ) : (
          <TrendChip pct={deltaPct} />
        )}
      </div>

      {/* Bottom row: value + label */}
      <div className="mt-4 flex flex-col gap-1">
        {loading ? (
          <Skeleton className="h-8 w-32" />
        ) : (
          <div className="text-[26px] font-semibold leading-none tracking-tight text-fg tabular-nums">
            {value ?? '—'}
          </div>
        )}
        <div className="text-12 text-fg-subtle">
          {label} · {period}
        </div>
      </div>
    </div>
  );
}

function TrendChip({ pct }: { pct: number | null }) {
  if (pct === null || Number.isNaN(pct)) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full bg-elevated-2 px-2.5 py-1 text-11 font-semibold text-fg-subtle"
        title="No prior-period baseline to compare"
      >
        —
      </span>
    );
  }
  const isUp = pct >= 0;
  const tone = isUp
    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
    : 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300';
  const Icon = isUp ? ArrowUp : ArrowDown;
  return (
    <span
      className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-11 font-semibold tabular-nums', tone)}
      title="vs prior period"
    >
      <Icon className="size-3" strokeWidth={2.5} />
      {isUp ? '+' : ''}{pct.toFixed(1)}%
    </span>
  );
}
