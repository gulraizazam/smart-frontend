import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * Animated loader. Replaces the inline `<Loader2 className="size-4 animate-spin" />`
 * pattern that was duplicated 100+ times. Inherits `currentColor`, so it picks
 * up the parent's text color (white inside primary buttons, fg inside secondary,
 * danger inside ErrorBox, etc.) without any extra props.
 *
 * The default size matches the `[&_svg]:size-4` rule on `<Button size="md">`,
 * so dropping a `<Spinner />` into a button "just works".
 *
 * Accessibility:
 *   - Standalone (e.g. centered on a loading screen): default props announce
 *     "Loading" via `role="status"` + `aria-label`.
 *   - Decorative (e.g. inside a button whose text already says "Saving…"):
 *     pass `decorative` so AT skips the spinner and only reads the button text.
 */
export interface SpinnerProps extends React.ComponentProps<typeof Loader2> {
  /** Suppress AT announcement when the surrounding element already labels the loading state. */
  decorative?: boolean;
  /** Override the default `aria-label` ("Loading"). */
  label?: string;
}

export function Spinner({
  className,
  decorative,
  label = 'Loading',
  ...props
}: SpinnerProps) {
  const a11y = decorative
    ? ({ 'aria-hidden': true } as const)
    : ({ role: 'status', 'aria-label': label } as const);
  return <Loader2 className={cn('size-4 animate-spin', className)} {...a11y} {...props} />;
}
