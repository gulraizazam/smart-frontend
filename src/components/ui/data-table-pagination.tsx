import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/cn';

/**
 * Bottom-of-table pagination strip. Replaces the 15+ near-identical copies
 * across the list routes (bundles, doctors, leads, employees, services,
 * cities, centres, regions, payment-modes, packages, etc.).
 *
 * Layout (matches the existing bundles.tsx / doctors.tsx contract exactly):
 *   [ Rows per page · Select · "X–Y of total" ]   [ Prev · "Page A of B" · Next ]
 *
 * `isFetching` disables the Prev/Next while a refetch is in-flight so the
 * buttons don't get hammered into a stack of pending requests. The whole
 * strip self-hides when there's nothing to paginate (`total === 0`); pass
 * `alwaysShow` to keep it visible (useful while building).
 */
export const DEFAULT_PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

export interface DataTablePaginationProps {
  page: number;
  perPage: number;
  total: number;
  /** Total pages — caller should compute as `Math.max(1, Math.ceil(total / perPage))`. */
  totalPages: number;
  onPageChange: (page: number) => void;
  onPerPageChange: (perPage: number) => void;
  isFetching?: boolean;
  pageSizeOptions?: ReadonlyArray<number>;
  alwaysShow?: boolean;
  className?: string;
}

export function DataTablePagination({
  page,
  perPage,
  total,
  totalPages,
  onPageChange,
  onPerPageChange,
  isFetching,
  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
  alwaysShow,
  className,
}: DataTablePaginationProps) {
  if (!alwaysShow && total === 0) return null;

  const start = (page - 1) * perPage + 1;
  const end = Math.min(page * perPage, total);

  return (
    <div
      className={cn(
        'flex flex-col items-center justify-between gap-3 border-t border-hairline px-4 py-3 sm:flex-row',
        className,
      )}
    >
      <div className="flex items-center gap-2 text-[12.5px] text-fg-muted">
        <span>Rows per page</span>
        <Select
          value={String(perPage)}
          onChange={(e) => onPerPageChange(Number(e.target.value))}
          className="h-8 w-20"
        >
          {pageSizeOptions.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </Select>
        <span className="ml-2">
          {start}–{end} of {total.toLocaleString()}
        </span>
      </div>
      <div className="flex items-center gap-1">
        <Button
          variant="secondary"
          size="sm"
          disabled={page <= 1 || isFetching}
          onClick={() => onPageChange(Math.max(1, page - 1))}
        >
          <ChevronLeft className="size-3.5" /> Prev
        </Button>
        <div className="px-2 text-[12.5px] text-fg-muted">
          Page <span className="font-medium text-fg">{page}</span> of {totalPages}
        </div>
        <Button
          variant="secondary"
          size="sm"
          disabled={page >= totalPages || isFetching}
          onClick={() => onPageChange(page + 1)}
        >
          Next <ChevronRight className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}
