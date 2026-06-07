import * as React from 'react';
import { Calendar } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * `<input type="date">` styled to match the rest of the form inputs, with:
 *   • the entire field surface clickable to open the native picker
 *     (achieved by stretching the hidden `::-webkit-calendar-picker-indicator`
 *     across the full input — see `.no-native-picker-icon` in globals.css), and
 *   • a custom Calendar icon rendered on the right side.
 *
 * Accepts a ref (as a plain prop, per the React 19 idiom) so it composes
 * cleanly with `react-hook-form`'s `register`.
 */
export function DatePickerInput({
  className,
  type = 'date',
  ref,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & {
  ref?: React.Ref<HTMLInputElement>;
}) {
  return (
    <div className="relative">
      <input
        ref={ref}
        type={type}
        {...props}
        className={cn(
          'no-native-picker-icon flex h-10 w-full cursor-pointer rounded-lg bg-elevated pl-3 pr-9 py-2 text-sm text-fg ring-1 ring-inset ring-hairline placeholder:text-fg-subtle transition-colors',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-0',
          'disabled:cursor-not-allowed disabled:opacity-50',
          className,
        )}
      />
      <Calendar className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
    </div>
  );
}
