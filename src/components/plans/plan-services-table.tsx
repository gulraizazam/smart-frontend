import type { ReactNode } from 'react';
import { Pencil } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

/**
 * One row in the plan services table. Both the plan detail dialog
 * (per-service granularity) and the plan edit dialog (per-bundle
 * granularity) flatten their data into this shape so the table renders
 * identically — only optional columns differ via props.
 */
export type PlanServiceRow = {
  /** Stable React key. Detail uses package_services.id, edit uses package_bundles.id. */
  id: number | string;
  serviceName: string;
  /** Optional source-type tag rendered as a tiny "via bundle" / "via membership" hint. */
  sourceType?: string | null;
  /** Pre-discount, pre-tax price. */
  regularPrice: number;
  /** Discount label, when one was applied. */
  discountName?: string | null;
  /** Amount the discount took off (positive number). */
  discountDelta: number;
  /** Post-discount, pre-tax amount. Equals `totalPrice − taxPrice` for inclusive-tax services. */
  preTaxAmount: number;
  /** Tax amount on this row (zero for tax-free services). */
  taxPrice: number;
  /** Final price (tax-inclusive). What the patient is charged. */
  totalPrice: number;
  /** Detail-only: consumed status + when. Used when the row is one
   *  package_service (a single session). */
  isConsumed?: boolean;
  consumedAt?: string | null;
  /** Edit-only: per-bundle aggregate "X / N consumed". Used when the row
   *  is one package_bundle (which can hold multiple sessions with mixed
   *  consumed state). When set, takes precedence over `isConsumed` in the
   *  Consumed column rendering. */
  consumedCount?: number;
  sessionCount?: number;
  /** Operator attribution (sold-by name). */
  soldByName?: string | null;
  /** Whether the sold-by edit pencil should render on this row. Detail-only. */
  canEditSoldBy?: boolean;
};

interface Props {
  rows: PlanServiceRow[];
  /** Show the Consumed status column. Detail surface uses this. */
  showConsumed?: boolean;
  /** Show the Sold-by column. Detail surface uses this. */
  showSoldBy?: boolean;
  /** Sold-by edit pencil callback (detail dialog → opens PlanSoldByDialog). */
  onEditSoldBy?: (rowId: number | string) => void;
  /**
   * Trailing row-action slot — typically a remove/trash button on the
   * edit surface. Renders as the last `<td>` of each row when
   * provided. Pass undefined to hide the column entirely.
   */
  renderRowAction?: (row: PlanServiceRow) => ReactNode;
  /** When true, append a "Total" footer row summing `row.totalPrice`. */
  showTotalFooter?: boolean;
  /** Empty-state message. */
  emptyMessage?: string;
}

/**
 * Single source of truth for the plan services table — labels, column
 * order, formatting, and discount/consumed/sold-by cell rendering. Used
 * by both the plan detail dialog (read-only with consumed + sold-by)
 * and the plan edit dialog (with row-action + total footer).
 *
 * Column order is fixed:
 *   Service · Regular · Discount · Pre-Tax · Tax · Total
 *   [Consumed]?  [Sold by]?  [Action]?
 *
 * "Pre-Tax" matches the legacy display-mode label exactly. The previous
 * "Net" header on the edit surface drifted from this and forced
 * operators to mentally translate between the two surfaces.
 */
export function PlanServicesTable({
  rows,
  showConsumed = false,
  showSoldBy = false,
  onEditSoldBy,
  renderRowAction,
  showTotalFooter = false,
  emptyMessage = 'No services on this plan.',
}: Props) {
  if (rows.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-hairline px-3 py-4 text-center text-[12.5px] text-fg-muted">
        {emptyMessage}
      </div>
    );
  }

  const fmt = (n: number) =>
    n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // Total cell colSpan in the footer: every cell up to (but not
  // including) Total. So 5 fixed core cells (Service, Regular,
  // Discount, Pre-Tax, Tax) plus any optional leading cells. We only
  // place a footer when showTotalFooter is true.
  const totalCol = 5;
  const total = rows.reduce((s, r) => s + r.totalPrice, 0);

  return (
    <div className="overflow-x-auto rounded-lg ring-1 ring-inset ring-hairline">
      <table className="w-full min-w-[820px] border-separate border-spacing-0 text-[12.5px]">
        <thead>
          <tr className="bg-surface">
            <Th>Service</Th>
            <Th className="w-[90px] text-right">Regular</Th>
            <Th className="w-[150px]">Discount</Th>
            <Th
              className="w-[90px] text-right"
              title="Post-discount, pre-tax — equals Total minus Tax"
            >
              Pre-Tax
            </Th>
            <Th className="w-[80px] text-right">Tax</Th>
            <Th className="w-[100px] text-right">Total</Th>
            {showConsumed && <Th className="w-[100px]">Consumed</Th>}
            {showSoldBy && <Th className="w-[140px]">Sold by</Th>}
            {renderRowAction && <Th className="w-[40px]" />}
          </tr>
        </thead>
        <tbody className="bg-elevated">
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-hairline/70">
              <Td>
                <div className="truncate text-fg">{r.serviceName || '—'}</div>
                {r.sourceType && r.sourceType !== 'service' && (
                  <div className="mt-0.5 text-[10.5px] uppercase tracking-wider text-fg-subtle">
                    via {r.sourceType}
                  </div>
                )}
              </Td>
              <Td className="text-right nums-tabular text-fg-muted">{fmt(r.regularPrice)}</Td>
              <Td>
                {r.discountName || r.discountDelta > 0 ? (
                  <div className="min-w-0">
                    {r.discountDelta > 0 && (
                      <div className="nums-tabular text-success">−{fmt(r.discountDelta)}</div>
                    )}
                    {r.discountName && (
                      <div
                        className="truncate text-[11px] text-fg-subtle"
                        title={r.discountName}
                      >
                        {r.discountName}
                      </div>
                    )}
                  </div>
                ) : (
                  <span className="text-fg-subtle">—</span>
                )}
              </Td>
              <Td className="text-right nums-tabular">{fmt(r.preTaxAmount)}</Td>
              <Td className="text-right nums-tabular text-fg-muted">
                {r.taxPrice > 0 ? fmt(r.taxPrice) : '—'}
              </Td>
              <Td className="text-right nums-tabular font-medium text-fg">{fmt(r.totalPrice)}</Td>
              {showConsumed && (
                <Td>
                  {/* Edit-mode aggregate ("X / N") takes precedence — a
                      package_bundle row can hold multiple sessions with
                      mixed consumed state, so the per-session boolean
                      that detail-mode uses isn't representative. */}
                  {typeof r.sessionCount === 'number' ? (
                    (() => {
                      const consumed = r.consumedCount ?? 0;
                      const total = r.sessionCount ?? 0;
                      const variant = consumed === 0
                        ? 'neutral'
                        : consumed >= total
                          ? 'success'
                          : 'warning';
                      const label = consumed === 0
                        ? 'Pending'
                        : consumed >= total
                          ? 'All consumed'
                          : `${consumed} / ${total} consumed`;
                      return (
                        <div className="inline-flex items-center gap-1.5">
                          <Badge variant={variant}>{label}</Badge>
                          {total > 1 && consumed > 0 && consumed < total && (
                            <span className="text-[11px] text-fg-subtle nums-tabular">
                              ({total - consumed} left)
                            </span>
                          )}
                        </div>
                      );
                    })()
                  ) : r.isConsumed ? (
                    <div>
                      <Badge variant="success">Consumed</Badge>
                      {r.consumedAt && (
                        <div className="mt-0.5 text-[11px] text-fg-subtle">
                          {new Date(r.consumedAt).toLocaleDateString()}
                        </div>
                      )}
                    </div>
                  ) : (
                    <Badge variant="neutral">Pending</Badge>
                  )}
                </Td>
              )}
              {showSoldBy && (
                <Td>
                  <div className="flex items-center gap-1">
                    <span className="truncate text-fg-muted">{r.soldByName ?? '—'}</span>
                    {r.canEditSoldBy && onEditSoldBy && (
                      <button
                        type="button"
                        aria-label="Reassign sold by"
                        title="Reassign sold by"
                        onClick={() => onEditSoldBy(r.id)}
                        className="ml-auto inline-flex size-6 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                      >
                        <Pencil className="size-3" />
                      </button>
                    )}
                  </div>
                </Td>
              )}
              {renderRowAction && <Td>{renderRowAction(r)}</Td>}
            </tr>
          ))}
          {showTotalFooter && (
            <tr className="border-t-2 border-hairline bg-surface">
              <Td className="font-medium text-fg" colSpan={totalCol}>
                Total
              </Td>
              <Td className="text-right nums-tabular text-[13px] font-semibold text-fg">
                {fmt(total)}
              </Td>
              {showConsumed && <Td />}
              {showSoldBy && <Td />}
              {renderRowAction && <Td />}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function Th({
  children,
  className,
  title,
}: {
  children?: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <th
      title={title}
      className={
        'sticky top-0 border-b border-hairline px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-fg-subtle '
        + (className ?? '')
      }
    >
      {children}
    </th>
  );
}

function Td({
  children,
  className,
  colSpan,
}: {
  children?: ReactNode;
  className?: string;
  colSpan?: number;
}) {
  return (
    <td className={'px-3 py-2 align-top ' + (className ?? '')} colSpan={colSpan}>
      {children}
    </td>
  );
}
