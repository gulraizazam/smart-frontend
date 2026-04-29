import { useMemo } from 'react';
import { cn } from '@/lib/cn';
import type { AggregatedUtilization } from '@/lib/management-dashboard/practitioners/derive';

/**
 * Workload balance strip — single horizontal bar segmented by busy minutes
 * per practitioner. Uneven segments = unfair workload distribution. Each
 * segment is clickable (sticky-selects the doctor for the drawer). Hover
 * shows utilization + consult/treatment mix.
 *
 * Segments are sorted by busy minutes desc so the heaviest hitter sits on
 * the left — quick read for "who's carrying the team."
 */
export function WorkloadBalanceStrip({
  rows,
  selectedId,
  onSelect,
}: {
  rows: AggregatedUtilization[];
  selectedId: number | null;
  onSelect: (id: number) => void;
}) {
  const data = useMemo(() => {
    const sorted = rows.slice().sort((a, b) => b.busy_minutes - a.busy_minutes);
    const total = sorted.reduce((s, r) => s + r.busy_minutes, 0);
    return { sorted, total };
  }, [rows]);

  if (data.sorted.length === 0 || data.total === 0) {
    return (
      <div className="rounded-lg border border-hairline/60 bg-elevated px-4 py-3">
        <div className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-fg-subtle">
          Workload balance
        </div>
        <div className="text-[12.5px] text-fg-subtle">No utilisation data in scope.</div>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-hairline/60 bg-elevated px-4 py-3">
      <div className="mb-2 flex items-baseline justify-between">
        <h3 className="text-[12px] font-semibold uppercase tracking-wide text-fg-subtle">
          Workload balance
        </h3>
        <span className="text-[11px] text-fg-subtle">
          width ∝ busy minutes · uneven = unfair load
        </span>
      </div>

      {/* Single segmented bar */}
      <div className="flex h-5 w-full overflow-hidden rounded-md ring-1 ring-inset ring-hairline">
        {data.sorted.map((r) => {
          const widthPct = (r.busy_minutes / data.total) * 100;
          const util = r.util_pct ?? 0;
          const tone =
            util >= 60 ? 'bg-emerald-400/90' : util >= 40 ? 'bg-amber-300/90' : 'bg-rose-300/90';
          return (
            <button
              key={r.resource_id}
              type="button"
              onClick={() => onSelect(r.resource_id)}
              className={cn(
                'h-full border-r border-elevated/80 last:border-r-0 transition-colors',
                tone,
                'hover:brightness-110',
                selectedId === r.resource_id && 'ring-2 ring-inset ring-fg/70 z-10',
              )}
              style={{ width: `${widthPct}%` }}
              title={`${r.resource_name} · ${minutesToHrs(r.busy_minutes)}h busy · util ${util.toFixed(0)}%`}
              aria-label={`${r.resource_name} ${minutesToHrs(r.busy_minutes)} hours busy`}
            />
          );
        })}
      </div>

      {/* Per-practitioner detail rows below — names + util + mix bars */}
      <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
        {data.sorted.slice(0, 9).map((r) => (
          <UtilRow key={r.resource_id} row={r} onSelect={onSelect} selected={selectedId === r.resource_id} />
        ))}
      </div>
    </div>
  );
}

function UtilRow({
  row,
  selected,
  onSelect,
}: {
  row: AggregatedUtilization;
  selected: boolean;
  onSelect: (id: number) => void;
}) {
  const util = row.util_pct ?? 0;
  const consultShare =
    row.busy_minutes > 0 ? (row.consult_minutes / row.busy_minutes) * 100 : 0;
  const treatmentShare =
    row.busy_minutes > 0 ? (row.treatment_minutes / row.busy_minutes) * 100 : 0;

  return (
    <button
      type="button"
      onClick={() => onSelect(row.resource_id)}
      className={cn(
        'flex flex-col gap-1 rounded-md px-2 py-1.5 text-left text-[12px] transition-colors',
        'hover:bg-surface',
        selected && 'bg-surface ring-1 ring-inset ring-hairline',
      )}
    >
      <div className="flex items-baseline justify-between">
        <span className="truncate font-medium text-fg">{row.resource_name}</span>
        <span
          className={cn(
            'shrink-0 text-[11.5px] font-semibold tabular-nums',
            util >= 60 ? 'text-emerald-700' : util >= 40 ? 'text-amber-700' : 'text-rose-700',
          )}
        >
          {util.toFixed(0)}%
        </span>
      </div>
      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
        <span
          className="h-full bg-sky-300/85"
          style={{ width: `${consultShare}%` }}
          title={`Consultations: ${minutesToHrs(row.consult_minutes)}h`}
        />
        <span
          className="h-full bg-violet-300/85"
          style={{ width: `${treatmentShare}%` }}
          title={`Treatments: ${minutesToHrs(row.treatment_minutes)}h`}
        />
      </div>
    </button>
  );
}

function minutesToHrs(min: number): string {
  return (min / 60).toFixed(1);
}
