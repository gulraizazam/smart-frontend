import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { mdApi } from '@/lib/management-dashboard/api';
import type { TodayStatusBoardStatus } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { Skeleton } from '@/components/ui/skeleton';
import { MdEmpty, MdPanel } from '../shared/panel';
import { MetricTile, type MetricTone } from '../shared/metric';

/**
 * Today's appointment status board for the FDM dashboard. Counts of
 * today's appointments grouped by status, scoped to the FDM's
 * branch(es) via the inner FilterContext (a single `branches[0]` is
 * forwarded to the backend as `branch_id`; absent = combined view).
 *
 * Replaces TodayActivitiesPanel for FDMs because they care about the
 * roll-up by status — not the activity stream — first thing in the
 * morning. Tiles inherit the shared `MetricTile` styling so the
 * panel reads coherent with Overview's KPI tiles.
 */
export function FdmTodayStatusBoardPanel() {
  const { state } = useManagementFilters();
  const branchId = state.branches.length === 1 ? state.branches[0] : null;

  const q = useQuery({
    queryKey: ['md', 'fdm-today-status-board', branchId ?? 'all'],
    queryFn: () => mdApi.todayStatusBoard(branchId),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
  });

  return (
    <MdPanel
      title="Today's Status Board"
      subtitle={
        q.data
          ? `${q.data.total} appointment${q.data.total === 1 ? '' : 's'} scheduled today`
          : 'Counts by appointment status'
      }
      inlineSubtitle
    >
      {q.isLoading ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-16 rounded-md" />
          ))}
        </div>
      ) : q.isError ? (
        <MdEmpty>Couldn't load today's status board.</MdEmpty>
      ) : !q.data || q.data.statuses.length === 0 ? (
        <MdEmpty>No appointments scheduled for today.</MdEmpty>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {q.data.statuses.map((s) => (
            <MetricTile
              key={s.id}
              label={s.name}
              value={s.count}
              sub={
                q.data!.total > 0
                  ? `${Math.round((s.count / q.data!.total) * 100)}% of today`
                  : null
              }
              tone={pickTone(s)}
            />
          ))}
        </div>
      )}
    </MdPanel>
  );
}

/**
 * Pick a tone by the status's flag combination. Arrival is the
 * positive-direction signal (emerald), cancellation the alert
 * (rose), unscheduled is informational (amber). Default-ish statuses
 * (Booked / Confirmed) take sky as the neutral-positive.
 */
function pickTone(s: TodayStatusBoardStatus): MetricTone {
  if (s.is_cancelled) return 'rose';
  if (s.is_arrived) return 'emerald';
  if (s.is_unscheduled) return 'amber';
  if (s.is_default) return 'sky';
  return 'slate';
}
