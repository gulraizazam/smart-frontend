import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * Shared dashboard styling primitives. Lifted from the
 * Overview StatsPanel's Tile pattern so every panel — Overview, FDM,
 * Marketing — speaks the same visual language.
 *
 * Two pieces:
 *   - `MetricTile`     KPI tile (label + big value + optional sub-line +
 *                      colored left accent + optional icon).
 *   - `dashboardText`  shared typography class strings (label / value /
 *                      meta / sectionHeading) so non-tile pieces stay
 *                      coherent with the tiles.
 *
 * Tone palette is intentionally narrow (emerald / indigo / sky / violet
 * / rose / amber / slate / cyan) so the dashboard reads as a system,
 * not a coloring book.
 */

export type MetricTone =
  | 'emerald'
  | 'indigo'
  | 'sky'
  | 'violet'
  | 'rose'
  | 'amber'
  | 'cyan'
  | 'slate';

const TONES = {
  emerald: { accent: 'border-l-emerald-500', icon: 'text-emerald-600', value: 'text-slate-900' },
  indigo: { accent: 'border-l-indigo-500', icon: 'text-indigo-600', value: 'text-slate-900' },
  sky: { accent: 'border-l-sky-500', icon: 'text-sky-600', value: 'text-slate-900' },
  violet: { accent: 'border-l-violet-500', icon: 'text-violet-600', value: 'text-slate-900' },
  rose: { accent: 'border-l-rose-500', icon: 'text-rose-600', value: 'text-slate-900' },
  amber: { accent: 'border-l-amber-500', icon: 'text-amber-600', value: 'text-slate-900' },
  cyan: { accent: 'border-l-cyan-500', icon: 'text-cyan-600', value: 'text-slate-900' },
  slate: { accent: 'border-l-slate-400', icon: 'text-slate-500', value: 'text-slate-900' },
} satisfies Record<MetricTone, { accent: string; icon: string; value: string }>;

/**
 * Shared typography class strings for non-tile elements that still need
 * to read coherent with the tiles. Use these directly via `className`.
 */
export const dashboardText = {
  /** Tile / column label — small, slate, medium weight. */
  label: 'text-[11px] font-medium text-slate-500',
  /** Big tile value — 17px semibold tabular. */
  value: 'text-[17px] font-semibold tracking-tight tabular-nums',
  /** Inline sub-line under a tile (delta hint, "as of …", etc.). */
  meta: 'text-[10.5px] text-slate-400',
  /** Section heading inside a panel — uppercase tracked label. */
  sectionHeading: 'text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-subtle',
} as const;

/**
 * Standard KPI tile. Mirrors the Overview StatsPanel's tile shape so
 * every panel that wants to show "label + big number + delta hint"
 * gets the same look without redeclaring the spacing / type / accent
 * classes.
 *
 *   <MetricTile label="Sales" value="PKR 1.2M" tone="emerald" icon={Wallet} />
 *
 * `value` accepts a string or React node — a node lets you embed a
 * direction glyph + signed amount inline (e.g. for a Net tile).
 */
export function MetricTile({
  label,
  value,
  sub,
  tone,
  icon: Icon,
  emphasized,
  loading,
  loadingPlaceholder,
  className,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  tone: MetricTone;
  icon?: LucideIcon;
  /** Slightly heavier background + ring; use for the "headline" tile of a row. */
  emphasized?: boolean;
  loading?: boolean;
  loadingPlaceholder?: React.ReactNode;
  className?: string;
}) {
  const t = TONES[tone];
  return (
    <div
      className={cn(
        'rounded-md border-l-2 bg-slate-50/80 px-3 py-2.5 transition-colors',
        t.accent,
        emphasized && 'bg-slate-100/90 ring-1 ring-inset ring-slate-200',
        className,
      )}
    >
      <div className={cn('flex items-center gap-1.5', dashboardText.label)}>
        {Icon && <Icon aria-hidden className={cn('size-3.5', t.icon)} strokeWidth={2} />}
        <span>{label}</span>
      </div>
      {loading ? (
        <div className="mt-1">{loadingPlaceholder}</div>
      ) : (
        <div className={cn('mt-0.5 leading-tight', dashboardText.value, t.value)}>{value}</div>
      )}
      {sub != null && !loading && <div className={cn('mt-0.5', dashboardText.meta)}>{sub}</div>}
    </div>
  );
}
