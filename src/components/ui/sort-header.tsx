import { cn } from '@/lib/cn';

/**
 * Sortable column-header label — used inside `<TableHead>` on every
 * list-route. Renders the label in the standard caps + `text-fg-subtle`
 * style; appends a small ▲/▼ triangle when this column is the active
 * sort. No always-on indicator on inactive columns — keeps the header
 * row visually quiet.
 *
 * Generic over the field key type so each route can use its own
 * narrowed sort-field union (e.g. `TreatmentSortField`,
 * `ConsultancySortField`) without `as` casts.
 *
 * Click contract:
 *   - First click on a new column → switch to it (caller decides asc/desc).
 *   - Click on the active column → flip direction.
 * The component just calls `onToggle(field)`; the caller's reducer
 * implements the asc/desc logic.
 */
export type SortDir = 'asc' | 'desc';

export interface SortState<F extends string> {
  field: F;
  sort: SortDir;
}

export function SortHeader<F extends string>({
  label,
  field,
  sort,
  onToggle,
  align = 'left',
}: {
  label: string;
  field: F;
  sort: SortState<F>;
  onToggle: (field: F) => void;
  align?: 'left' | 'right';
}) {
  const active = sort.field === field;
  return (
    <button
      type="button"
      onClick={() => onToggle(field)}
      aria-sort={active ? (sort.sort === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={cn(
        'inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle hover:text-fg',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
        align === 'right' && 'flex-row-reverse',
      )}
      title={`Sort by ${label}`}
    >
      <span>{label}</span>
      {active && (
        <span aria-hidden className="text-[11px]">
          {sort.sort === 'asc' ? '▲' : '▼'}
        </span>
      )}
    </button>
  );
}
