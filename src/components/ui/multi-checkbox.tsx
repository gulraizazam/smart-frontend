import { cn } from '@/lib/cn';

interface MultiCheckboxProps<T extends number | string> {
  options: Array<{ id: T; name: string }>;
  value: T[];
  onChange: (next: T[]) => void;
  /** Disable every toggle (e.g. while a form is submitting). */
  disabled?: boolean;
  /** Shown when there are no options to choose from. */
  emptyLabel?: string;
}

/**
 * Inline multi-select rendered as wrapping toggle pills.
 *
 * Lives in the form flow (no popover / portal), which is deliberate: a
 * body-portaled dropdown opened inside a Radix Dialog can't wheel-scroll its
 * option list (the dialog's `react-remove-scroll` blocks wheel events outside
 * its subtree) and gets clipped by the dialog's `overflow-hidden`. Rendering
 * the options inline sidesteps both — the list is part of the dialog's own
 * scroll area.
 *
 * Single source for the "Staff roles" / centres pickers across the user,
 * doctor, and discount forms (extracted at the third use).
 */
export function MultiCheckbox<T extends number | string>({
  options,
  value,
  onChange,
  disabled = false,
  emptyLabel = 'No options available.',
}: MultiCheckboxProps<T>) {
  const selected = new Set(value.map(String));
  return (
    <div className="flex flex-wrap gap-1.5 rounded-lg bg-elevated p-2 ring-1 ring-inset ring-hairline">
      {options.length === 0 ? (
        <span className="text-11p5 text-fg-subtle italic">{emptyLabel}</span>
      ) : (
        options.map((opt) => {
          const key = String(opt.id);
          const active = selected.has(key);
          return (
            <button
              key={key}
              type="button"
              disabled={disabled}
              onClick={() => {
                const next = new Set(selected);
                if (active) next.delete(key);
                else next.add(key);
                onChange(
                  Array.from(next).map((id) => {
                    // Preserve the original type: numbers stay numbers.
                    const orig = options.find((o) => String(o.id) === id);
                    return (orig ? orig.id : (id as unknown)) as T;
                  }),
                );
              }}
              className={cn(
                'inline-flex items-center rounded-full px-3 py-1 text-12 font-medium ring-1 ring-inset transition-colors',
                'disabled:cursor-not-allowed disabled:opacity-60',
                active
                  ? 'bg-accent-cyan/10 text-accent-cyan ring-accent-cyan/40'
                  : 'bg-surface text-fg-muted ring-hairline hover:text-fg hover:ring-fg-subtle',
              )}
            >
              {opt.name}
            </button>
          );
        })
      )}
    </div>
  );
}
