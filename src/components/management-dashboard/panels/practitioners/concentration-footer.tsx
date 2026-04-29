import { useMemo } from 'react';
import { cn } from '@/lib/cn';
import type { PeopleRow } from '@/lib/management-dashboard/types';

/**
 * Concentration footer — minimalist horizontal bar showing cumulative
 * revenue share of the top 3, top 5, and top 10 practitioners. No axes,
 * no labels beyond the cuts themselves. Reinforces what the heat-strip
 * showed in a single literal number.
 */
export function ConcentrationFooter({ rows }: { rows: PeopleRow[] }) {
  const segments = useMemo(() => {
    if (rows.length === 0) return null;
    const sorted = rows.slice().sort((a, b) => b.revenue - a.revenue);
    const total = sorted.reduce((s, r) => s + r.revenue, 0);
    if (total <= 0) return null;
    const cumAt = (n: number) =>
      sorted.slice(0, Math.min(n, sorted.length)).reduce((s, r) => s + r.revenue, 0);
    return {
      total,
      sorted_count: sorted.length,
      top3: { rev: cumAt(3), pct: (cumAt(3) / total) * 100 },
      top5: { rev: cumAt(5), pct: (cumAt(5) / total) * 100 },
      top10: { rev: cumAt(10), pct: (cumAt(10) / total) * 100 },
    };
  }, [rows]);

  if (!segments) return null;

  const cuts: { label: string; pct: number; size: number }[] = [
    { label: 'Top 3', pct: segments.top3.pct, size: 3 },
    { label: 'Top 5', pct: segments.top5.pct, size: 5 },
    { label: 'Top 10', pct: segments.top10.pct, size: 10 },
  ].filter((c) => c.size <= segments.sorted_count);

  return (
    <div className="rounded-lg border border-hairline/60 bg-elevated px-4 py-3">
      <div className="mb-2 flex items-baseline justify-between text-[11px] uppercase tracking-wide text-fg-subtle">
        <span>Concentration</span>
        <span className="text-[11px] normal-case tracking-normal text-fg-subtle/80">
          cumulative share of revenue
        </span>
      </div>
      <div className="space-y-1.5">
        {cuts.map((c) => (
          <div key={c.label} className="grid grid-cols-[3rem_minmax(0,1fr)_3rem] items-center gap-3 text-[12px]">
            <span className="text-fg-subtle">{c.label}</span>
            <div className="relative h-2 rounded-full bg-slate-100">
              <div
                className={cn(
                  'absolute left-0 top-0 h-full rounded-full',
                  c.pct >= 80 ? 'bg-rose-400' : c.pct >= 60 ? 'bg-amber-400' : 'bg-emerald-400',
                )}
                style={{ width: `${Math.min(100, c.pct)}%` }}
              />
            </div>
            <span className="text-right font-semibold tabular-nums text-fg">
              {c.pct.toFixed(0)}%
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
