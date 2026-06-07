import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Target } from 'lucide-react';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { formatCompact } from '@/lib/format';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';
import { MdEmpty, MdPanel } from '../shared/panel';
import { dashboardText } from '../shared/metric';

/**
 * Monthly target pacing — MTD revenue vs configured branch target,
 * with a linear-pace projection. Branch-scoped via the FDM filter
 * context (single branch in scope = drill-down; multi/empty = sum
 * across the FDM's assigned branches).
 *
 * Shows two figures the FDM watches daily:
 *   - "where we are" (mtd_actual + % of target)
 *   - "where we'll land" (projected + projected_pct)
 *
 * If the projected_pct is ≥100%, the badge is emerald (on pace);
 * 80–99 amber; below 80 rose. Uses the same operational tone scheme
 * as the rest of the FDM tab.
 *
 * If targets aren't configured for the current month/scope, renders
 * an "unconfigured" empty state with guidance instead of a misleading
 * 0% bar.
 */
export function FdmTargetPacingPanel() {
  const { state } = useManagementFilters();
  const branchId = state.branches.length === 1 ? state.branches[0] : null;

  const q = useQuery({
    queryKey: ['md', 'fdm-target-pacing', branchId ?? 'all'],
    queryFn: () => mdApi.targetPacing(branchId),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
  });

  return (
    <MdPanel
      title="Monthly Target Pacing"
      subtitle={q.data?.month ? `Month ${q.data.month}` : 'MTD vs configured target'}
      inlineSubtitle
    >
      {q.isLoading ? (
        <Skeleton className="h-32 w-full" />
      ) : q.isError ? (
        <MdEmpty>Couldn't load target pacing.</MdEmpty>
      ) : !q.data || !q.data.configured ? (
        <Unconfigured />
      ) : (
        <Configured data={q.data} />
      )}
    </MdPanel>
  );
}

function Configured({
  data,
}: {
  data: {
    month: string;
    target: number;
    mtd_actual: number;
    mtd_pct: number | null;
    projected: number;
    projected_pct: number | null;
    days_elapsed: number;
    days_in_month: number;
  };
}) {
  const projectedPct = data.projected_pct ?? 0;
  const tone =
    projectedPct >= 100
      ? { accent: 'border-l-emerald-500', text: 'text-emerald-700', bar: 'bg-emerald-500', subtle: 'bg-emerald-50/60' }
      : projectedPct >= 80
        ? { accent: 'border-l-amber-500', text: 'text-amber-700', bar: 'bg-amber-500', subtle: 'bg-amber-50/60' }
        : { accent: 'border-l-rose-500', text: 'text-rose-700', bar: 'bg-rose-500', subtle: 'bg-rose-50/60' };

  const Trend = projectedPct >= 100 ? ArrowUp : ArrowDown;
  const mtdBarPct = Math.max(0, Math.min(100, data.mtd_pct ?? 0));
  const projectedBarPct = Math.max(0, Math.min(100, projectedPct));
  // Linear-pace expected MTD = days_elapsed / days_in_month * target.
  const onPaceMarker =
    data.target > 0 && data.days_in_month > 0
      ? Math.max(0, Math.min(100, (data.days_elapsed / data.days_in_month) * 100))
      : null;

  return (
    <div className={cn('rounded-md border-l-2 px-4 py-3', tone.accent, tone.subtle)}>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <div className={dashboardText.label}>MTD vs Target</div>
          <div className="mt-0.5 flex items-baseline gap-2 leading-tight">
            <span className={cn(dashboardText.value, 'text-slate-900')}>
              {pkrCompact(data.mtd_actual)}
            </span>
            <span className={dashboardText.meta}>
              of {pkrCompact(data.target)} target
            </span>
          </div>
        </div>
        <div className="text-right">
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[12px] font-semibold tabular-nums shadow-xs ring-1 ring-inset ring-slate-200',
              tone.text,
            )}
          >
            <Trend aria-hidden className="size-3" strokeWidth={2.5} />
            {`${Math.round(projectedPct)}% projected`}
          </span>
          <div className={cn('mt-1 tabular-nums', dashboardText.meta)}>
            day {data.days_elapsed} of {data.days_in_month}
          </div>
        </div>
      </div>

      {/* Two-layer progress bar: a solid filled portion for actual MTD%,
          a translucent extension to projected%. The "on pace" tick
          marks where MTD should be if the month were running linearly. */}
      <div className="relative mt-3 h-2.5 w-full overflow-hidden rounded-full bg-slate-200/70">
        <div
          aria-hidden
          className={cn('absolute left-0 top-0 h-full rounded-full opacity-30', tone.bar)}
          style={{ width: `${projectedBarPct}%` }}
        />
        <div
          aria-hidden
          className={cn('absolute left-0 top-0 h-full rounded-full', tone.bar)}
          style={{ width: `${mtdBarPct}%` }}
        />
        {onPaceMarker != null && (
          <span
            aria-hidden
            className="absolute top-[-2px] h-[14px] w-px bg-slate-500/70"
            style={{ left: `${onPaceMarker}%` }}
            title="On-pace marker (linear projection)"
          />
        )}
      </div>

      <div className={cn('mt-2 flex items-center justify-between tabular-nums', dashboardText.meta)}>
        <span>Actual {Math.round(data.mtd_pct ?? 0)}%</span>
        <span className="flex items-center gap-1">
          <Target aria-hidden className="size-3" strokeWidth={2} />
          Projected {pkrCompact(data.projected)}
        </span>
      </div>
    </div>
  );
}

function Unconfigured() {
  return (
    <div className="rounded-md border border-dashed border-hairline bg-surface/60 px-4 py-5 text-center">
      <Target aria-hidden className="mx-auto size-4 text-slate-400" strokeWidth={2} />
      <div className="mt-1 text-[12px] font-medium text-slate-600">Target not configured</div>
      <div className={cn('mt-0.5', dashboardText.meta)}>
        Set this branch's monthly target via Targets → Centre Targets.
      </div>
    </div>
  );
}

function pkrCompact(n: number): string {
  if (Number.isNaN(n)) return '—';
  const sign = n < 0 ? '-' : '';
  return `${sign}PKR ${formatCompact(Math.abs(n))}`;
}
