import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * Icon-only action button used in table row tails (Edit / Delete /
 * Activate). Replaces the local `RowIconAction` component duplicated in
 * 19 route files. The hover styling differs subtly between destructive
 * and non-destructive — the `destructive` flag picks the right tone.
 */
export interface RowIconActionProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label'> {
  icon: LucideIcon;
  /** Accessible label + visual tooltip. */
  label: string;
  destructive?: boolean;
  /**
   * Mark the action as in-flight: spins the icon (`animate-spin`),
   * disables the button, and swaps the cursor to `progress`. Pair with
   * an `icon={busy ? Loader2 : Default}` swap so the visual is unambiguous.
   */
  spinning?: boolean;
}

export function RowIconAction({
  icon: Icon,
  label,
  destructive,
  spinning,
  disabled,
  className,
  ...props
}: RowIconActionProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled || spinning}
      className={cn(
        'inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-fg-subtle transition-colors',
        'hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
        'disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent',
        destructive ? 'hover:text-danger' : 'hover:text-fg',
        spinning && 'cursor-progress text-fg disabled:opacity-100',
        className,
      )}
      {...props}
    >
      <Icon className={cn('size-3.5', spinning && 'animate-spin')} />
    </button>
  );
}
