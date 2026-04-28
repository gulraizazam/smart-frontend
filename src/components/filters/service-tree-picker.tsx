import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Search, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { ServiceTreeNode } from '@/lib/lookups';

/**
 * Service tree picker — used by the treatments list's Service filter
 * pill. Renders parents with their child services nested underneath;
 * either is selectable. Selection model:
 *
 *   • Pick a **parent** → `onChange({ kind: 'parent', id })`
 *     → table filters to every treatment booked against any of that
 *       parent's child services (server expands `service_parent_id`
 *       into a `WHERE service_id IN (children)` clause).
 *   • Pick a **child** → `onChange({ kind: 'child', id })`
 *     → exact-match on `service_id`.
 *   • Click the active row again to clear → `onChange(null)`.
 *
 * Why a custom picker rather than the generic ComboPicker: the
 * parent-or-child semantics need a structural marker (the chevron +
 * indent) that a flat list can't show. Search filter narrows both
 * parents and children — a child match keeps its parent visible.
 */

export type ServiceSelection = { kind: 'parent' | 'child'; id: number };

interface Props {
  title: string;
  options: ServiceTreeNode[] | undefined;
  /** Current selection (null when nothing picked). */
  value: ServiceSelection | null;
  onChange: (next: ServiceSelection | null) => void;
}

export function ServiceTreePicker({ title, options, value, onChange }: Props) {
  const [search, setSearch] = useState('');
  /** Parent ids manually expanded by click. Search auto-expands matches. */
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  const q = search.trim().toLowerCase();

  // Filter the tree by search. A parent is visible if its name matches
  // OR any child name matches; matching children stay visible while
  // their non-matching siblings are hidden, so the operator can scan
  // the actual hits without losing tree context.
  const filtered = useMemo(() => {
    const base = options ?? [];
    if (!q) return base;
    const out: ServiceTreeNode[] = [];
    for (const p of base) {
      const parentMatch = p.name.toLowerCase().includes(q);
      const childMatches = p.children.filter((c) => c.name.toLowerCase().includes(q));
      if (parentMatch || childMatches.length > 0) {
        out.push({
          ...p,
          // When the parent's own name matches we keep all its children
          // (familiar tree-pick behaviour). When only children match we
          // narrow to those.
          children: parentMatch ? p.children : childMatches,
        });
      }
    }
    return out;
  }, [options, q]);

  // While searching every visible parent counts as expanded — the
  // operator needs to see the matched children without manual clicking.
  const isExpanded = (id: number) => (q ? true : expanded.has(id));

  const toggleExpanded = (id: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const isSelectedParent = (id: number) => value?.kind === 'parent' && value.id === id;
  const isSelectedChild = (id: number) => value?.kind === 'child' && value.id === id;

  return (
    <div className="w-[280px]">
      <div className="border-b border-hairline px-2.5 py-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <input
            autoFocus
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${title.toLowerCase()}…`}
            className="h-8 w-full rounded-md bg-surface pl-7 pr-7 text-[12.5px] text-fg ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          />
          {value && (
            <button
              type="button"
              aria-label="Clear selection"
              onClick={() => {
                onChange(null);
                setSearch('');
              }}
              className="absolute right-1.5 top-1/2 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded text-fg-subtle hover:bg-elevated hover:text-fg"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
      </div>

      <div className="max-h-[280px] overflow-y-auto py-1">
        {filtered.length === 0 && (
          <div className="px-3 py-6 text-center text-[12px] text-fg-subtle">
            {options === undefined ? 'Loading services…' : 'No services match.'}
          </div>
        )}

        {filtered.map((parent) => {
          const open = isExpanded(parent.id);
          const parentSelected = isSelectedParent(parent.id);
          return (
            <div key={parent.id}>
              <div
                className={cn(
                  'flex items-center gap-1 rounded-md px-1 py-1 text-[13px] transition-colors',
                  parentSelected && 'bg-accent-cyan/10',
                )}
              >
                <button
                  type="button"
                  onClick={() => toggleExpanded(parent.id)}
                  aria-label={open ? 'Collapse' : 'Expand'}
                  disabled={parent.children.length === 0}
                  className="inline-flex size-5 shrink-0 items-center justify-center rounded text-fg-subtle hover:bg-elevated hover:text-fg disabled:opacity-30 disabled:hover:bg-transparent"
                >
                  {parent.children.length === 0 ? (
                    <span className="block size-2 rounded-full bg-hairline" />
                  ) : open ? (
                    <ChevronDown className="size-3.5" />
                  ) : (
                    <ChevronRight className="size-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (parentSelected) onChange(null);
                    else onChange({ kind: 'parent', id: parent.id });
                  }}
                  className={cn(
                    'flex-1 truncate rounded-md px-2 py-1 text-left transition-colors',
                    parentSelected
                      ? 'font-medium text-accent-cyan-hover'
                      : 'text-fg hover:bg-surface',
                  )}
                  title={parent.name}
                >
                  {parent.name}
                  <span className="ml-1.5 text-[10.5px] text-fg-subtle">
                    {parent.children.length} {parent.children.length === 1 ? 'service' : 'services'}
                  </span>
                </button>
              </div>

              {open && parent.children.length > 0 && (
                <ul className="ml-6 border-l border-hairline pl-1">
                  {parent.children.map((child) => {
                    const childSelected = isSelectedChild(child.id);
                    return (
                      <li key={child.id}>
                        <button
                          type="button"
                          onClick={() => {
                            if (childSelected) onChange(null);
                            else onChange({ kind: 'child', id: child.id });
                          }}
                          className={cn(
                            'block w-full truncate rounded-md px-2 py-1 text-left text-[12.5px] transition-colors',
                            childSelected
                              ? 'bg-accent-cyan/10 font-medium text-accent-cyan-hover'
                              : 'text-fg-muted hover:bg-surface hover:text-fg',
                          )}
                          title={child.name}
                        >
                          {child.name}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
