import { cn } from '@/lib/cn';

/**
 * Pill-toggle that switches between multiple named views inside one panel.
 * Replaces legacy shell.js wireViewToggle — controlled by React state here.
 */
export function ViewToggle<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
}: {
  value: T;
  onChange: (next: T) => void;
  options: { value: T; label: string }[];
  ariaLabel?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="inline-flex items-center gap-0.5 rounded-md bg-surface p-0.5 ring-1 ring-inset ring-hairline"
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              'whitespace-nowrap rounded-[5px] px-2.5 py-1 text-[11.5px] font-medium transition-colors',
              active
                ? 'bg-elevated text-fg shadow-xs'
                : 'text-fg-muted hover:text-fg',
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
