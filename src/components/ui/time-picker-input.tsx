import * as React from 'react';
import { Clock } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * `<input type="time">` styled to match the rest of the form inputs, with:
 *   • the entire field surface clickable to open the native picker
 *     (achieved by stretching the hidden `::-webkit-calendar-picker-indicator`
 *     across the full input — see `.no-native-picker-icon` in globals.css), and
 *   • a custom Clock icon rendered on the right side.
 *
 * Forwards refs so it composes cleanly with `react-hook-form`'s `register`.
 */
export const TimePickerInput = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type = 'time', ...props }, ref) => (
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
    <Clock className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
  </div>
));
TimePickerInput.displayName = 'TimePickerInput';
