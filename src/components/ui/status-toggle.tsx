import { cn } from '@/lib/cn';

/**
 * THE activate/deactivate control for the whole Cash Flow module — one
 * iOS-style switch so Categories, Cash pools, Eligible staff, and Vendors
 * all read identically. Green = on/active, grey = off/inactive; one tap
 * flips it (callers own the mutation + any optimism).
 *
 * Records that are referenced by ledger history are never hard-deleted —
 * they are retired by switching this off instead.
 */
export function StatusToggle({
  active,
  onToggle,
  pending = false,
  disabled = false,
  label,
}: {
  active: boolean;
  onToggle: () => void;
  /** Disable while the toggle mutation is in flight. */
  pending?: boolean;
  disabled?: boolean;
  /** Accessible name override (e.g. "Toggle eligibility for Jane"). */
  label?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={active}
      aria-label={label ?? (active ? 'Deactivate' : 'Activate')}
      title={active ? 'Click to deactivate' : 'Click to activate'}
      disabled={pending || disabled}
      onClick={onToggle}
      className={cn(
        'relative inline-flex h-[22px] w-[40px] shrink-0 items-center rounded-full p-0.5 transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-accent-cyan',
        'disabled:cursor-not-allowed disabled:opacity-50',
        active ? 'bg-success' : 'bg-hairline-strong',
      )}
    >
      <span
        className={cn(
          'inline-block size-[18px] rounded-full bg-white shadow-[0_1px_2px_rgb(15_23_42/0.15)] transition-transform',
          active ? 'translate-x-[18px]' : 'translate-x-0',
        )}
      />
    </button>
  );
}
