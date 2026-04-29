import { cn } from '@/lib/cn';

/**
 * Empty state for lists, panels, and dialog bodies. Mirrors the visual
 * language of `<MdEmpty>` from the management dashboard so we can lift
 * one component to the shared layer instead of two near-identical ones.
 *
 * Usage:
 *   <EmptyState>No notes yet.</EmptyState>
 *   <EmptyState icon={<FileText className="size-5" />}>No documents.</EmptyState>
 *
 * Accessibility:
 *   - `role="status"` so screen readers announce "No results" when the
 *     list updates and renders an empty state instead of going silent.
 *   - The announcement is `polite` (default for `role="status"`) so it
 *     doesn't interrupt the user mid-input.
 */
export function EmptyState({
  icon,
  children,
  className,
  role = 'status',
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { icon?: React.ReactNode }) {
  return (
    <div
      role={role}
      className={cn(
        'flex min-h-[120px] flex-col items-center justify-center gap-2 rounded-md bg-surface px-4 py-8 text-center text-[12.5px] text-fg-subtle',
        className,
      )}
      {...props}
    >
      {icon && (
        <div className="text-fg-muted" aria-hidden="true">
          {icon}
        </div>
      )}
      {children}
    </div>
  );
}
