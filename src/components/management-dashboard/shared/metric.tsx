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
  emerald: { accent: 'border-l-emerald-400', icon: 'text-emerald-400', bg: 'bg-emerald-500/[0.07]', value: 'text-fg' },
  indigo: { accent: 'border-l-indigo-400', icon: 'text-indigo-400', bg: 'bg-indigo-500/[0.07]', value: 'text-fg' },
  sky: { accent: 'border-l-sky-400', icon: 'text-sky-400', bg: 'bg-sky-500/[0.07]', value: 'text-fg' },
  violet: { accent: 'border-l-violet-400', icon: 'text-violet-400', bg: 'bg-violet-500/[0.07]', value: 'text-fg' },
  rose: { accent: 'border-l-rose-400', icon: 'text-rose-400', bg: 'bg-rose-500/[0.07]', value: 'text-fg' },
  amber: { accent: 'border-l-amber-400', icon: 'text-amber-400', bg: 'bg-amber-500/[0.07]', value: 'text-fg' },
  cyan: { accent: 'border-l-cyan-400', icon: 'text-cyan-400', bg: 'bg-cyan-500/[0.07]', value: 'text-fg' },
  slate: { accent: 'border-l-slate-400', icon: 'text-fg-subtle', bg: 'bg-white/[0.03]', value: 'text-fg' },
} satisfies Record<MetricTone, { accent: string; icon: string; bg: string; value: string }>;

/**
 * Shared typography class strings for non-tile elements that still need
 * to read coherent with the tiles. Use these directly via `className`.
 */
export const dashboardText = {
  /** Tile / column label — small, slate, medium weight. */
  label: 'text-12 font-medium text-fg-subtle',
  /** Big tile value — 17px semibold tabular. */
  value: 'text-17 font-semibold tracking-tight tabular-nums',
  /** Inline sub-line under a tile (delta hint, "as of …", etc.). */
  meta: 'text-12 text-fg-subtle',
  /** Section heading inside a panel — uppercase tracked label. */
  sectionHeading: 'text-11 font-semibold uppercase tracking-[0.08em] text-fg-subtle',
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
        'rounded-lg border-l-2 px-3 py-2.5 ring-1 ring-inset ring-white/[0.05] transition-colors',
        t.accent,
        t.bg,
        emphasized && 'ring-white/[0.12]',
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
