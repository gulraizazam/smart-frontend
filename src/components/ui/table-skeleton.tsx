import { TableCell, TableRow } from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';

/**
 * Loading rows for a `<Table>`. Renders `rows` placeholder rows, each with
 * one Skeleton per column. Pass `columnWidths` (Tailwind width classes) to
 * vary the bar widths across columns — when omitted, every column gets the
 * same skeleton width.
 *
 * Replaces the 15+ inline copies of:
 *   {Array.from({ length: 6 }).map((_, i) => (<TableRow><TableCell>…</TableCell>…</TableRow>))}
 *
 * Doesn't try to model truly bespoke skeleton rows (multiple bars per
 * cell, custom alignment) — those routes can keep their hand-rolled
 * version.
 */
export interface TableSkeletonProps {
  /** Number of placeholder columns; should match the real table. */
  columns: number;
  /** Number of rows to render. Default 6. */
  rows?: number;
  /** Optional Tailwind width classes per column. Length must equal `columns` if given. */
  columnWidths?: string[];
  /** Optional Tailwind alignment classes per column ("text-right", "text-center"). */
  columnAlignments?: ReadonlyArray<'left' | 'right' | 'center'>;
  /** Override the per-cell padding/structure if needed. */
  cellClassName?: string;
}

export function TableSkeleton({
  columns,
  rows = 6,
  columnWidths,
  columnAlignments,
  cellClassName = 'py-2.5',
}: TableSkeletonProps) {
  return (
    <>
      {Array.from({ length: rows }).map((_, r) => (
        <TableRow key={`sk-${r}`}>
          {Array.from({ length: columns }).map((_, c) => {
            const align = columnAlignments?.[c];
            const width = columnWidths?.[c] ?? 'w-full max-w-[200px]';
            return (
              <TableCell key={c} className={cellClassName}>
                <Skeleton
                  className={cn(
                    'h-4',
                    width,
                    align === 'right' && 'ml-auto',
                    align === 'center' && 'mx-auto',
                  )}
                />
              </TableCell>
            );
          })}
        </TableRow>
      ))}
    </>
  );
}
