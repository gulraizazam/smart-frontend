import { useState } from 'react';
import { ChevronDown, Filter, Lock } from 'lucide-react';
import { cn } from '@/lib/cn';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';

export type CentreOption = { id: number; name: string };

/**
 * Shared centre multi-select pill — the single implementation behind every
 * report/list centre filter (previously copy-pasted ~18×).
 *
 * `locked` (driven by `useCentreFilterState` / `useAssignedCentres`) renders
 * a disabled, non-interactive pill pinned to the user's one assigned centre:
 * single-branch users (e.g. FDM) never see "All centres" and can't change it,
 * and dependent dropdowns load against that centre automatically.
 *
 * Empty `value` (when not locked) means "All centres".
 */
export function CentresPill({
  options,
  value,
  onChange,
  loading,
  locked = false,
}: {
  options: CentreOption[];
  value: number[];
  onChange: (next: number[]) => void;
  loading: boolean;
  locked?: boolean;
}) {
  const [open, setOpen] = useState(false);

  if (locked) {
    const name =
      options.find((o) => o.id === value[0])?.name ?? 'Your centre';
    return (
      <span
        title="Your account is assigned to a single centre"
        className="inline-flex h-8 cursor-default items-center gap-1.5 rounded-lg bg-accent-cyan/10 px-2.5 text-[12.5px] text-fg ring-1 ring-inset ring-accent-cyan/30"
      >
        <Lock className="size-3 text-fg-subtle" />
        <span className="font-medium text-fg-subtle text-[11px]">Centre</span>
        <span className="text-fg">{name}</span>
      </span>
    );
  }

  const allSelected = value.length === 0;
  const triggerLabel = allSelected
    ? 'All centres'
    : value.length === 1
      ? options.find((o) => o.id === value[0])?.name ?? `${value.length} centre`
      : `${value.length} centres`;
  const toggle = (id: number) => {
    if (value.includes(id)) onChange(value.filter((v) => v !== id));
    else onChange([...value, id]);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={loading}
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] shadow-xs ring-1 ring-inset transition-colors',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
            !allSelected
              ? 'bg-accent-cyan/10 ring-accent-cyan/30 text-fg'
              : 'bg-elevated ring-hairline text-fg-muted hover:text-fg',
            'disabled:opacity-50',
          )}
        >
          <Filter className="size-3.5" />
          <span className="font-medium text-fg-subtle text-[11px]">Centres</span>
          <span className="text-fg">{triggerLabel}</span>
          <ChevronDown className="size-3 text-fg-subtle" />
        </button>
      </PopoverTrigger>
      <PopoverContent inline className="w-[260px] p-0">
        <div className="border-b border-hairline px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
          Centres
        </div>
        <div className="max-h-[280px] overflow-y-auto py-1">
          <button
            type="button"
            onClick={() => onChange([])}
            className={cn(
              'flex w-full items-center gap-2 px-3 py-1.5 text-[12.5px] hover:bg-surface',
              allSelected && 'font-medium text-accent-cyan',
            )}
          >
            <input type="checkbox" readOnly checked={allSelected} className="size-3.5" />
            All centres
          </button>
          {options.map((o) => {
            const checked = value.includes(o.id);
            return (
              <button
                key={o.id}
                type="button"
                onClick={() => toggle(o.id)}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-[12.5px] hover:bg-surface"
              >
                <input type="checkbox" readOnly checked={checked} className="size-3.5" />
                <span className="truncate text-fg">{o.name}</span>
              </button>
            );
          })}
          {options.length === 0 && (
            <p className="px-3 py-3 text-center text-[12px] text-fg-subtle">No centres available.</p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
