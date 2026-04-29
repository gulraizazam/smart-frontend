import { Search, X } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * Above-the-table toolbar: search input on the left, filter-pill slot in
 * the middle, "Clear filters" button on the right when any filters are
 * active. Replaces the 12+ near-identical copies across list routes.
 *
 * The actual filter pills are still feature-specific — pass them as
 * `children` so the toolbar stays presentation-only.
 */
export interface DataTableToolbarProps {
  searchValue: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder?: string;
  /** Accessible label for the search input. */
  searchAriaLabel?: string;
  /** When true, the "Clear filters" link button shows. */
  hasFilters?: boolean;
  onClearFilters?: () => void;
  /** Slot for FilterPill components and other inline filter controls. */
  children?: React.ReactNode;
  className?: string;
}

export function DataTableToolbar({
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Search…',
  searchAriaLabel = 'Search',
  hasFilters,
  onClearFilters,
  children,
  className,
}: DataTableToolbarProps) {
  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      <div className="relative min-w-[220px] flex-1 basis-[260px]">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle"
          aria-hidden
        />
        <input
          type="search"
          value={searchValue}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={searchPlaceholder}
          aria-label={searchAriaLabel}
          className="h-9 w-full rounded-lg bg-elevated pl-9 pr-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
        />
      </div>
      {children}
      {hasFilters && onClearFilters && (
        <button
          type="button"
          onClick={onClearFilters}
          className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[12.5px] font-medium text-fg-muted transition-colors hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
        >
          <X className="size-3.5" /> Clear
        </button>
      )}
    </div>
  );
}
