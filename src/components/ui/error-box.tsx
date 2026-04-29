import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/cn';

/**
 * Inline alert box used to surface mutation errors, validation summaries,
 * or load failures inside a dialog/form. Replaces the hand-rolled
 * `<div role="alert" className="rounded-lg bg-danger-soft …">` pattern
 * that appeared 70+ times across the codebase.
 *
 * Tones mirror the `<Badge>` variants (danger / warning / brand) so the
 * page palette stays coherent.
 *
 * Accessibility:
 *   - Default `role` and `aria-live` are derived from `tone`:
 *     danger → `role="alert"` + `aria-live="assertive"`
 *     warning / brand → `role="status"` + `aria-live="polite"`
 *   - Both can be overridden via props for unusual cases (e.g. the dialog
 *     is closed, no announcement needed: pass `aria-live="off"`).
 */
const errorBoxVariants = cva(
  'rounded-lg px-3 py-2 text-[12.5px] ring-1 ring-inset',
  {
    variants: {
      tone: {
        danger: 'bg-danger-soft text-danger ring-danger/20',
        warning: 'bg-warning-soft text-warning ring-warning/30',
        brand: 'bg-brand-blue-soft text-brand-blue ring-brand-blue/20',
      },
    },
    defaultVariants: { tone: 'danger' },
  },
);

export interface ErrorBoxProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof errorBoxVariants> {}

export function ErrorBox({ className, tone, role, 'aria-live': ariaLive, children, ...props }: ErrorBoxProps) {
  const isAlert = tone === 'danger' || tone === undefined;
  return (
    <div
      role={role ?? (isAlert ? 'alert' : 'status')}
      aria-live={ariaLive ?? (isAlert ? 'assertive' : 'polite')}
      className={cn(errorBoxVariants({ tone, className }))}
      {...props}
    >
      {children}
    </div>
  );
}
