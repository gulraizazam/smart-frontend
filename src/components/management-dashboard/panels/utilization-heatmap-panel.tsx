import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { mdPercent } from '@/lib/management-dashboard/format';
import type { UtilizationHeatmapCell } from '@/lib/management-dashboard/types';
import { MdEmpty, MdPanel } from '../shared/panel';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';

const DOW_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * Utilization heatmap — 7 rows (Mon–Sun, ISO order) × 24 columns (hours).
 * Each cell's colour intensity is its util %; cells with zero available
 * minutes render as empty to show the pool isn't rostered there.
 *
 * Purpose: complement the per-doctor list by revealing *when* capacity
 * is hot vs dead, across all rostered doctors combined. Fridays at 8pm
 * hot, Tuesday mornings dead — this is the view that drives rota
 * redesign.
 *
 * The backend aggregates minute-accurate overlaps; we trim the render
 * to only the hour columns that contain real data (removing dead early-
 * morning hours) so the grid stays compact on Overview.
 */
export function UtilizationHeatmapPanel() {
  const { committed } = useManagementFilters();
  const q = useQuery({
    queryKey: ['md', 'utilization-heatmap', committed],
    queryFn: () => mdApi.utilizationHeatmap(committed),
    placeholderData: keepPreviousData,
  });

  const cells = q.data?.cells ?? [];
  const totals = q.data?.totals;

  const { byDowHour, visibleHours, peak } = useMemo(
    () => buildGrid(cells),
    [cells],
  );

  return (
    <MdPanel
      title="Capacity Heatmap"
      subtitle={
        totals && totals.util_pct !== null
          ? `Pool avg ${mdPercent(totals.util_pct)} — busier cells = higher delivered share of rostered time`
          : 'Delivered service time vs rostered time, by day-of-week × hour'
      }
    >
      {q.isLoading ? (
        <Skeleton className="h-[220px] w-full" />
      ) : q.isError ? (
        <MdEmpty>Heatmap unavailable</MdEmpty>
      ) : visibleHours.length === 0 ? (
        <MdEmpty>No rota data in this window</MdEmpty>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-11 tabular-nums">
              <thead>
                <tr>
                  <th className="w-12 pr-2 text-left text-11 font-semibold uppercase tracking-[0.06em] text-fg-subtle">
                    Day
                  </th>
                  {visibleHours.map((h) => (
                    <th
                      key={h}
                      className="pb-1 text-center font-medium text-fg-subtle"
                      style={{ width: `${100 / visibleHours.length}%` }}
                    >
                      {formatHourLabel(h)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {DOW_LABELS.map((label, dow) => (
                  <tr key={label}>
                    <td className="pr-2 text-12 font-medium text-fg-subtle">
                      {label}
                    </td>
                    {visibleHours.map((h) => (
                      <HeatCell
                        key={h}
                        cell={byDowHour[dow]?.[h]}
                        isPeak={peak?.dow === dow && peak?.hour === h}
                      />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Legend peak={peak} />
        </>
      )}
    </MdPanel>
  );
}

type GridShape = {
  byDowHour: Record<number, Record<number, UtilizationHeatmapCell>>;
  visibleHours: number[];
  peak: { dow: number; hour: number; util_pct: number } | null;
};

function buildGrid(cells: UtilizationHeatmapCell[]): GridShape {
  if (cells.length === 0) {
    return { byDowHour: {}, visibleHours: [], peak: null };
  }

  const byDowHour: Record<number, Record<number, UtilizationHeatmapCell>> = {};
  const activeHours = new Set<number>();
  let peak: GridShape['peak'] = null;

  for (const cell of cells) {
    byDowHour[cell.dow] = byDowHour[cell.dow] ?? {};
    byDowHour[cell.dow][cell.hour] = cell;
    if (cell.available_minutes > 0) {
      activeHours.add(cell.hour);
    }
    if (
      cell.util_pct !== null
      && (peak === null || cell.util_pct > peak.util_pct)
    ) {
      peak = { dow: cell.dow, hour: cell.hour, util_pct: cell.util_pct };
    }
  }

  // Pad one hour on each side for breathing room, then sort.
  const hoursSorted = Array.from(activeHours).sort((a, b) => a - b);
  const first = hoursSorted[0];
  const last = hoursSorted[hoursSorted.length - 1];
  const visibleHours: number[] = [];
  for (let h = Math.max(0, first - 1); h <= Math.min(23, last + 1); h++) {
    visibleHours.push(h);
  }

  return { byDowHour, visibleHours, peak };
}

function HeatCell({
  cell,
  isPeak,
}: {
  cell: UtilizationHeatmapCell | undefined;
  isPeak: boolean;
}) {
  if (!cell || cell.available_minutes === 0) {
    return (
      <td className="h-6 border border-white/10 bg-black/20" title="Not rostered" />
    );
  }

  const pct = cell.util_pct ?? 0;
  const { bg, fg } = heatColor(pct);
  const title = `${DOW_LABELS[cell.dow]} ${formatHourLabel(cell.hour)} — ${pct.toFixed(0)}% · busy ${formatHoursCompact(cell.busy_minutes)} / avail ${formatHoursCompact(cell.available_minutes)}`;

  return (
    <td
      title={title}
      className={cn(
        'h-6 border border-white/10 text-center',
        bg,
        fg,
        isPeak && 'ring-2 ring-offset-[-1px] ring-emerald-400',
      )}
    >
      {pct >= 25 ? (
        <span className="text-11 font-semibold">
          {Math.round(pct)}
        </span>
      ) : null}
    </td>
  );
}

/**
 * Heat colour by util %. Red→amber→green ramp matching the per-doctor
 * list, rendered as translucent fills over the dark panel so low cells
 * read as faint tints (not bright light-theme pinks) and intensity grows
 * with utilisation. Text stays light at every band for contrast on dark.
 */
function heatColor(pct: number): { bg: string; fg: string } {
  if (pct < 15) return { bg: 'bg-rose-500/15', fg: 'text-rose-200' };
  if (pct < 30) return { bg: 'bg-rose-500/25', fg: 'text-rose-100' };
  if (pct < 45) return { bg: 'bg-amber-500/25', fg: 'text-amber-100' };
  if (pct < 60) return { bg: 'bg-amber-500/40', fg: 'text-amber-50' };
  if (pct < 80) return { bg: 'bg-emerald-500/45', fg: 'text-emerald-50' };
  return { bg: 'bg-emerald-500/80', fg: 'text-white' };
}

function Legend({ peak }: { peak: GridShape['peak'] }) {
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-hairline/60 pt-2 text-11 text-fg-subtle">
      <div className="flex items-center gap-1.5">
        <span>Low</span>
        <span className="h-2 w-4 rounded-sm bg-rose-400" />
        <span className="h-2 w-4 rounded-sm bg-amber-400" />
        <span className="h-2 w-4 rounded-sm bg-emerald-400" />
        <span className="h-2 w-4 rounded-sm bg-emerald-600" />
        <span>High</span>
      </div>
      {peak && (
        <span>
          Peak{' '}
          <span className="font-semibold text-fg-muted">
            {DOW_LABELS[peak.dow]} {formatHourLabel(peak.hour)}
          </span>
          {' · '}
          <span className="font-semibold text-success">
            {peak.util_pct.toFixed(0)}%
          </span>
        </span>
      )}
    </div>
  );
}

function formatHourLabel(h: number): string {
  if (h === 0) return '12a';
  if (h === 12) return '12p';
  return h < 12 ? `${h}a` : `${h - 12}p`;
}

function formatHoursCompact(mins: number): string {
  if (!mins || mins <= 0) return '0h';
  if (mins < 60) return `${Math.round(mins)}m`;
  const h = mins / 60;
  if (h >= 10) return `${Math.round(h)}h`;
  return `${h.toFixed(1).replace(/\.0$/, '')}h`;
}
