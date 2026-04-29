import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { mdApi } from '@/lib/management-dashboard/api';
import type { NoShowTrendWeek } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';
import { MdEmpty, MdPanel } from '../shared/panel';
import { dashboardText } from '../shared/metric';

/**
 * No-show / cancellation trend — week-over-week percentages of
 * appointments that didn't land. A rose stacked bar per week
 * (cancellation share + no-show share) makes the recent-vs-historical
 * comparison legible at a glance. The most recent bar is highlighted
 * to anchor "this week so far".
 *
 * Definitions match the backend: cancellation = status flagged
 * `is_cancelled`. No-show = scheduled date passed, not cancelled,
 * `arrived_at` was never set. This week's bar is naturally lower
 * because no-shows can only be counted retrospectively (today's
 * future hours aren't yet "missed").
 */
export function FdmNoShowTrendPanel() {
  const { state } = useManagementFilters();
  const branchId = state.branches.length === 1 ? state.branches[0] : null;

  const q = useQuery({
    queryKey: ['md', 'fdm-no-show-trend', branchId ?? 'all'],
    queryFn: () => mdApi.noShowTrend(branchId, 8),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
  });

  const weeks = q.data?.weeks ?? [];
  const max = Math.max(1, ...weeks.map((w) => w.combined_pct));

  return (
    <MdPanel
      title="No-show / Cancellation Trend"
      subtitle="Week-over-week % of bookings that didn't land"
    >
      {q.isLoading ? (
        <Skeleton className="h-[140px] w-full" />
      ) : q.isError ? (
        <MdEmpty>Couldn't load trend.</MdEmpty>
      ) : weeks.length === 0 ? (
        <MdEmpty>No appointment history in scope.</MdEmpty>
      ) : (
        <div>
          <Chart weeks={weeks} max={max} />
          <Legend />
          <RecentTable weeks={weeks} />
        </div>
      )}
    </MdPanel>
  );
}

function Chart({ weeks, max }: { weeks: NoShowTrendWeek[]; max: number }) {
  return (
    <div className="flex h-32 items-end gap-1">
      {weeks.map((w, i) => {
        const total = max > 0 ? (w.combined_pct / max) * 100 : 0;
        // Split the combined bar between cancelled (top, rose-300) and
        // no-show (bottom, rose-500). Both within the same total height.
        const cancelledShare = w.combined_pct > 0 ? (w.cancelled_pct / w.combined_pct) * total : 0;
        const noShowShare = total - cancelledShare;
        const isLast = i === weeks.length - 1;
        return (
          <div
            key={`${w.start}-${w.end}`}
            className="group flex flex-1 flex-col items-center justify-end gap-1"
            title={`Week of ${formatRange(w.start, w.end)}\nScheduled: ${w.total_scheduled}\nArrived: ${w.arrived}\nCancelled: ${w.cancelled} (${w.cancelled_pct}%)\nNo-show: ${w.no_show} (${w.no_show_pct}%)\nCombined: ${w.combined_pct}%`}
          >
            <div className="relative w-full max-w-[28px]">
              <div
                className={cn('rounded-t-sm bg-rose-300', isLast && 'bg-rose-400')}
                style={{ height: `${cancelledShare}%`, minHeight: cancelledShare > 0 ? 1 : 0 }}
              />
              <div
                className={cn('bg-rose-500', isLast && 'bg-rose-600')}
                style={{ height: `${noShowShare}%`, minHeight: noShowShare > 0 ? 1 : 0 }}
              />
            </div>
            <div className={cn('tabular-nums', dashboardText.meta)}>{shortLabel(w.start)}</div>
          </div>
        );
      })}
    </div>
  );
}

function Legend() {
  return (
    <div className={cn('mt-3 flex items-center gap-3 border-t border-hairline/60 pt-2', dashboardText.meta)}>
      <span className="flex items-center gap-1">
        <span className="size-2.5 rounded-sm bg-rose-300" />
        Cancelled
      </span>
      <span className="flex items-center gap-1">
        <span className="size-2.5 rounded-sm bg-rose-500" />
        No-show
      </span>
      <span className="ml-auto">Hover a bar for the breakdown</span>
    </div>
  );
}

function RecentTable({ weeks }: { weeks: NoShowTrendWeek[] }) {
  // Show last 4 weeks numerically below the chart so the eye gets the
  // exact percentages without a tooltip dance.
  const recent = weeks.slice(-4);
  return (
    <div className="mt-3">
      <div className="grid grid-cols-4 gap-2">
        {recent.map((w, i) => {
          const isLast = i === recent.length - 1;
          return (
            <div
              key={`${w.start}-${w.end}`}
              className={cn(
                'rounded-sm bg-slate-50/70 px-2 py-1.5',
                isLast && 'ring-1 ring-inset ring-slate-200/80',
              )}
            >
              <div className={dashboardText.label}>{shortLabel(w.start)}</div>
              <div className="mt-0.5 text-[14px] font-semibold tabular-nums text-slate-900">
                {w.combined_pct}%
              </div>
              <div className={cn('tabular-nums', dashboardText.meta)}>
                {w.cancelled_pct}% / {w.no_show_pct}%
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function formatRange(from: string, to: string): string {
  return `${shortLabel(from)} → ${shortLabel(to)}`;
}

function shortLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getDate()} ${d.toLocaleString('en-US', { month: 'short' })}`;
}
