import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { MdEmpty, MdPanel } from '../shared/panel';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';

/**
 * Retention cohorts grid. Each row = month of first visit. Each column =
 * "% of that cohort who returned within N days of first visit". Cells are
 * rendered as a single-hue heatmap (indigo) with the cell background
 * opacity proportional to the retention % — fastest visual read across
 * 12+ rows and 4 windows. Cohorts whose N-day window hasn't fully
 * elapsed yet are tagged "maturing" so zeros / near-zeros don't look
 * like actual retention drops.
 */
export function RetentionCohortsPanel() {
  const { committed } = useManagementFilters();
  const [extended, setExtended] = useState(false);
  const q = useQuery({
    queryKey: ['md', 'patients', committed, extended],
    queryFn: () => mdApi.patients(committed, extended ? 24 : 12, extended),
    placeholderData: keepPreviousData,
  });

  const r = q.data?.retention;

  return (
    <MdPanel
      title="Retention cohorts"
      subtitle="% of each monthly cohort returning within N days of first visit"
      actions={
        <label className="flex cursor-pointer items-center gap-1.5 text-12 text-fg-subtle">
          <input
            type="checkbox"
            checked={extended}
            onChange={(e) => setExtended(e.target.checked)}
            className="accent-indigo-600"
          />
          <span>Show 24 months</span>
        </label>
      }
    >
      {q.isLoading ? (
        <Skeleton className="h-[220px] w-full" />
      ) : !r || r.months.length === 0 ? (
        <MdEmpty>No cohort data</MdEmpty>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-12">
            <thead>
              <tr className="border-b border-hairline/70 text-12 uppercase tracking-wide text-fg-subtle">
                <th className="py-1.5 pr-4 text-left font-semibold">Cohort</th>
                <th className="py-1.5 pr-4 text-right font-semibold">Size</th>
                {r.windows.map((w) => (
                  <th
                    key={w}
                    className="py-1.5 pr-4 text-right font-semibold"
                    title={`% of cohort returning within ${w} days`}
                  >
                    {w}d
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline/30">
              {r.months.map((m) => {
                const cell = r.cohorts[m] ?? { size: 0, retention: {} };
                const immature = isMaturing(m, r.windows);
                return (
                  <tr key={m}>
                    <td className="py-1.5 pr-4 text-left tabular-nums text-fg-muted">
                      <span className="font-medium">{formatCohortLabel(m)}</span>
                      {immature && (
                        <span
                          className="ml-1.5 rounded bg-surface px-1 py-0.5 text-11 font-semibold uppercase tracking-wide text-fg-subtle"
                          title="Windows haven't fully elapsed — values will climb as the cohort matures."
                        >
                          maturing
                        </span>
                      )}
                    </td>
                    <td className="py-1.5 pr-4 text-right tabular-nums text-fg-subtle">
                      {cell.size.toLocaleString()}
                    </td>
                    {r.windows.map((w) => {
                      const v = cell.retention[String(w)];
                      return (
                        <td
                          key={w}
                          className={cn(
                            'py-0.5 pr-1 text-right',
                            immature && 'text-fg-subtle',
                          )}
                        >
                          <HeatCell value={v} muted={immature} />
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </MdPanel>
  );
}

/**
 * Indigo heatmap cell. Opacity scales from 0.04 (1% retention) up to ~0.8
 * (80% retention), clamped so even very low retention stays visible but
 * doesn't read as "red alert" territory.
 */
function HeatCell({ value, muted }: { value: number | null | undefined; muted?: boolean }) {
  if (value === null || value === undefined) {
    return <span className="inline-block w-full rounded px-2 py-0.5 text-fg-subtle">—</span>;
  }
  // Cap the scale at 80% so the brightest cells don't saturate on the
  // occasional outlier cohort.
  const norm = Math.min(1, Math.max(0, value) / 80);
  // Floor the tile a touch higher so even 0% cells read as a tile on the
  // dark panel rather than vanishing into it.
  const bgAlpha = Math.max(0.08, norm * 0.75);
  const textAlpha = muted ? 0.7 : 1;
  return (
    <span
      className="inline-block min-w-[52px] rounded px-2 py-0.5 text-right tabular-nums font-semibold"
      style={{
        background: `rgba(99, 102, 241, ${bgAlpha})`, // indigo-500
        color: `rgba(199, 210, 254, ${textAlpha})`, // indigo-200 — light text, readable on the dark heatmap
      }}
    >
      {value.toFixed(1)}%
    </span>
  );
}

function formatCohortLabel(m: string): string {
  // "2025-08" → "Aug '25". Falls back to the raw string if the shape is
  // unexpected (e.g. the backend ever changes the cohort key).
  const parts = m.split('-');
  if (parts.length !== 2) return m;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const idx = Math.max(0, Math.min(11, parseInt(parts[1], 10) - 1));
  return `${months[idx]} '${parts[0].slice(2)}`;
}

/**
 * A cohort is "maturing" when at least one of its retention windows
 * hasn't fully elapsed since the end of the cohort month yet. Without
 * this flag the most recent row reads as catastrophic retention when
 * really it just hasn't had time to accrue.
 */
function isMaturing(m: string, windows: number[]): boolean {
  const [y, mo] = m.split('-').map(Number);
  if (!y || !mo) return false;
  // End of cohort month = first day of next month minus one day.
  const cohortEnd = new Date(y, mo, 0);
  const now = new Date();
  const daysSince = Math.floor((now.getTime() - cohortEnd.getTime()) / (1000 * 60 * 60 * 24));
  const maxWindow = Math.max(...windows);
  return daysSince < maxWindow;
}
