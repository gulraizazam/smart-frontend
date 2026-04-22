import { Plus } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

/**
 * Generic "+ Add filter" trigger + dropdown. Consumers pass the full
 * catalogue of secondary filters they support and the set that's already
 * revealed; this component takes care of hiding keys that are visible
 * and dispatching `onAdd` for the one the user picks.
 *
 * When every catalogue key is already revealed the button hides itself —
 * no dead affordance.
 */
export interface AddFilterItem<K extends string> {
  key: K;
  label: string;
  icon: LucideIcon;
}

interface AddFilterMenuProps<K extends string> {
  items: AddFilterItem<K>[];
  revealed: readonly K[];
  onAdd: (key: K) => void;
}

export function AddFilterMenu<K extends string>({
  items,
  revealed,
  onAdd,
}: AddFilterMenuProps<K>) {
  const revealedSet = new Set(revealed);
  const available = items.filter((it) => !revealedSet.has(it.key));
  if (available.length === 0) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-dashed border-hairline px-2.5 text-[12.5px] font-medium text-fg-subtle transition-colors hover:border-fg-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
        >
          <Plus className="size-3.5" /> Add filter
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-[180px]">
        {available.map(({ key, label, icon: Icon }) => (
          <DropdownMenuItem key={key} onSelect={() => onAdd(key)}>
            <Icon className="size-3.5 text-fg-subtle" /> {label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
