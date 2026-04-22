import { forwardRef, useCallback, useImperativeHandle, useRef, useState } from 'react';
import { cn } from '@/lib/cn';

/**
 * Switch — toggle skin over a hidden native `<select>` so existing
 * react-hook-form `{...register('field')}` spreads keep working and zod
 * schemas stay as `z.union([z.literal('1'), z.literal('0')])`.
 *
 * Usage (drop-in replacement for the old `<Select>Active / Inactive` pair):
 *   <Switch {...register('active')} />
 *   <Switch {...register('status')} onLabel="Paid" offLabel="Unpaid" />
 *
 * The component emits "1" when on and "0" when off — same strings the
 * forms already shuttle around. Nothing else in the form needs to change.
 */
export type SwitchProps = Omit<
  React.SelectHTMLAttributes<HTMLSelectElement>,
  'children' | 'multiple' | 'size'
> & {
  onLabel?: string;
  offLabel?: string;
  /** Inline-labelled (default). Set false for a bare toggle with no text. */
  showLabel?: boolean;
};

export const Switch = forwardRef<HTMLSelectElement, SwitchProps>(
  (
    {
      className,
      onLabel = 'Active',
      offLabel = 'Inactive',
      showLabel = true,
      onChange,
      ...props
    },
    forwardedRef,
  ) => {
    const hiddenRef = useRef<HTMLSelectElement | null>(null);
    useImperativeHandle(forwardedRef, () => hiddenRef.current as HTMLSelectElement);

    const [, bump] = useState(0);
    const rerender = useCallback(() => bump((t) => t + 1), []);

    const current =
      props.value !== undefined
        ? String(props.value)
        : hiddenRef.current?.value ?? (props.defaultValue != null ? String(props.defaultValue) : '1');
    const isOn = current === '1';

    const commit = (next: '0' | '1') => {
      const el = hiddenRef.current;
      if (!el || el.value === next || props.disabled) return;
      el.value = next;
      // Fire both so every listener style works; RHF relies on `change`.
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      rerender();
    };

    const toggle = () => commit(isOn ? '0' : '1');

    return (
      <div className={cn('inline-flex items-center gap-2.5', className)}>
        <button
          type="button"
          role="switch"
          aria-checked={isOn}
          aria-label={isOn ? onLabel : offLabel}
          disabled={props.disabled}
          onClick={toggle}
          onKeyDown={(e) => {
            if (e.key === ' ' || e.key === 'Enter') {
              e.preventDefault();
              toggle();
            }
          }}
          className={cn(
            'relative inline-flex h-[22px] w-[40px] shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-accent-cyan',
            'disabled:cursor-not-allowed disabled:opacity-50',
            isOn ? 'bg-success' : 'bg-hairline-strong',
          )}
        >
          <span
            className={cn(
              'inline-block size-[18px] rounded-full bg-white shadow-[0_1px_2px_rgb(15_23_42/0.15)] transition-transform',
              isOn ? 'translate-x-[18px]' : 'translate-x-0',
            )}
          />
        </button>
        {showLabel && (
          <span
            className={cn(
              'text-[12.5px] font-medium',
              isOn ? 'text-success' : 'text-fg-muted',
              props.disabled && 'opacity-50',
            )}
          >
            {isOn ? onLabel : offLabel}
          </span>
        )}

        {/* Hidden select is the source of truth — RHF register binds to
            this, validation reads its value, and form submission picks
            it up as a normal form control. */}
        <select
          ref={hiddenRef}
          {...props}
          onChange={(e) => {
            rerender();
            onChange?.(e);
          }}
          aria-hidden="true"
          tabIndex={-1}
          className="sr-only"
        >
          <option value="1">{onLabel}</option>
          <option value="0">{offLabel}</option>
        </select>
      </div>
    );
  },
);
Switch.displayName = 'Switch';
