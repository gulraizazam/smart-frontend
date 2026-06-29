import { cn } from '@/lib/cn';

/**
 * Quick-filter preset chip — toggles a derived filter combo on the
 * server with a single click. Active state is computed by the caller
 * from current filter values, so manually changing the underlying
 * filter (e.g. picking a different date) auto-deactivates the chip.
 *
 * Used in the "Quick filters" row above the data table on Plans,
 * Treatments, and Consultations.
 */
export type PresetChipTone = 'slate' | 'amber' | 'rose' | 'emerald';

export function PresetChip({
  label,
  active,
  onToggle,
  tone = 'slate',
  title,
}: {
  label: string;
  active: boolean;
  onToggle: () => void;
  tone?: PresetChipTone;
  title?: string;
}) {
  const toneActive =
    tone === 'amber'
      ? 'bg-amber-100 text-amber-800 ring-amber-300'
      : tone === 'rose'
        ? 'bg-rose-100 text-rose-800 ring-rose-300'
        : tone === 'emerald'
          ? 'bg-emerald-100 text-emerald-800 ring-emerald-300'
          : 'bg-hairline-strong text-fg ring-hairline-strong';
  return (
    <button
      type="button"
      onClick={onToggle}
      title={title}
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-11 font-medium transition',
        active
          ? cn('ring-1', toneActive)
          : 'bg-elevated text-fg-subtle ring-1 ring-hairline hover:ring-hairline-strong hover:text-fg',
      )}
    >
      {label}
      {active && <span className="text-11 opacity-70">✕</span>}
    </button>
  );
}
