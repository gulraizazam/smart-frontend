import { useMemo } from 'react';
import { cn } from '@/lib/cn';
import {
  compositeZ,
  zBand,
  type PeopleRowStats,
} from '@/lib/management-dashboard/practitioners/derive';
import { mdCurrencyCompact } from '@/lib/management-dashboard/format';
import type { PeopleRow } from '@/lib/management-dashboard/types';

/**
 * Heat strip — horizontal bars across the page, one per practitioner.
 * Sorted by revenue desc. Width ∝ revenue (relative to the leader),
 * colour = composite z-score band. Replaces a Lorenz curve / Pareto chart
 * with a more visceral concentration-at-a-glance visual.
 *
 * Click a bar to sticky-select that practitioner (opens the drawer).
 */
export function HeatStrip({
  rows,
  stats,
  selectedId,
  onSelect,
}: {
  rows: PeopleRow[];
  stats: PeopleRowStats;
  selectedId: number | null;
  onSelect: (id: number) => void;
}) {
  const ordered = useMemo(() => {
    const top = rows.slice().sort((a, b) => b.revenue - a.revenue);
    const max = top[0]?.revenue ?? 0;
    return top.map((r) => ({
      row: r,
      band: zBand(compositeZ(r, stats)),
      width: max > 0 ? Math.max(2, (r.revenue / max) * 100) : 2,
    }));
  }, [rows, stats]);

  if (ordered.length === 0) return null;

  return (
    <div className="rounded-lg border border-hairline/60 bg-elevated px-4 py-3">
      <div className="mb-1.5 flex items-baseline justify-between">
        <h3 className="text-[12px] font-semibold uppercase tracking-wide text-fg-subtle">
          Revenue concentration
        </h3>
        <span className="text-[12px] text-fg-subtle">
          width = revenue · colour = composite performance
        </span>
      </div>
      <div className="flex w-full flex-col gap-[2px]">
        {ordered.map(({ row, band, width }) => (
          <button
            key={row.resource_id}
            type="button"
            onClick={() => onSelect(row.resource_id)}
            className="group flex h-3 w-full items-stretch focus:outline-none"
            title={`${row.resource_name} · ${mdCurrencyCompact(row.revenue)}`}
            aria-label={`${row.resource_name} revenue ${mdCurrencyCompact(row.revenue)}`}
          >
            <span
              className={cn(
                'h-full transition-opacity',
                band === 'good' && 'bg-emerald-400/85 group-hover:bg-emerald-500',
                band === 'bad' && 'bg-rose-400/85 group-hover:bg-rose-500',
                band === 'muted' && 'bg-slate-300/80 group-hover:bg-slate-400',
                selectedId === row.resource_id && 'ring-1 ring-fg/60 ring-inset',
              )}
              style={{ width: `${width}%` }}
            />
          </button>
        ))}
      </div>
    </div>
  );
}
