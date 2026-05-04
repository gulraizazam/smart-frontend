import { Fragment, type ReactNode } from 'react';
import { Pencil, Sparkles } from 'lucide-react';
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
  /** Amount the discount took off (positive number). For `Percentage`-type
   *  discounts this is the *percentage value* (e.g. 100 for "100% off"),
   *  NOT a PKR amount — see `discountType` to disambiguate before
   *  rendering. */
  discountDelta: number;
  /** Backend's stored `discount_type` on the package_bundles row.
   *  Common values: 'Percentage' / 'Fixed' / 'Complimentary' / '-'.
   *  Drives whether the discount cell renders as "%", "PKR …", or
   *  "FREE". When undefined, the cell falls back to currency rendering. */
  discountType?: string | null;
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
  /** Configurable-discount group id. When set, multiple rows share a
   *  group and the table renders them under a single "discount group"
   *  header — the header gets the trash; child rows lose their
   *  individual trash because deleting any child tears down the
   *  whole group server-side. Mirrors the legacy admin's BUY/GET pattern. */
  /** String-typed because `package_bundles.config_group_id` is varchar
   *  (e.g. `cfg_AbCdEfGhIjKl`). Number is accepted for forward-compat. */
  groupId?: number | string | null;
  /** Discount name shown on the group header (e.g. "Buy 1 Get 1 Free").
   *  Falls back to "Discount" if missing. */
  groupName?: string | null;
  /** Bundle child marker — when set, this row renders indented under
   *  the parent bundle row identified by this id. Same legacy idiom as
   *  `display.blade.php` showing "↳ {service.name}" rows below a
   *  bundle. Children skip the trash column (the parent's trash
   *  cascade-deletes them) and are excluded from the Total footer
   *  since the parent's `totalPrice` already includes them. */
  parentRowId?: number | string | null;
  /** Pending-removal marker — the row stays in the table but reads as
   *  struck-through + dimmed, and its `totalPrice` is excluded from the
   *  footer Total. Used by the edit dialog so an operator's Trash click
   *  shows a clear "this will be removed when you click Update plan"
   *  state instead of making the row vanish. Children inherit this
   *  flag from their parent so a bundle marked for removal carries its
   *  session slices visually with it. */
  isPendingRemoval?: boolean;
  /** Configurable Buy/Get queue order — 1 = BUY, 2 = priced GET, 3 =
   *  complimentary GET. When set on a grouped row, the Service cell
   *  prefixes a small "1st / 2nd / 3rd" badge so the operator can
   *  see the consume-in-this-order rule at a glance, instead of
   *  finding out via a 4xx after clicking. Zero / undefined on
   *  non-configurable rows. */
  consumptionOrder?: number;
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
 *   Service · Regular · Discount · Subtotal · Tax · Total
 *   [Consumed]?  [Sold by]?  [Action]?
 *
 * "Subtotal" matches the wording on the invoice PDFs
 * (`invoice_pdf.blade.php`) and the in-app invoice display so the same
 * post-discount/pre-tax line carries the same name across the plan
 * dialogs, the invoice PDF, and the patient-facing invoice card.
 */

/**
 * Shared cell styling for any indented child row — both configurable
 * BUY/GET groupings (`groupId`) and bundle session children
 * (`parentRowId`) use this exact treatment so the visual relationship
 * stays consistent across create / edit / detail surfaces. Mirrors the
 * legacy admin's `display.blade.php` single-tree rendering.
 *
 *   • `pl-7`                 — left padding to clear the rail/arrow
 *   • `text-fg-muted`        — de-emphasised vs the parent row
 *   • `before:` rail         — vertical accent line down the row
 *   • `after:` stub          — horizontal arm joining row to the rail
 */
const CHILD_ROW_CELL_CLASS =
  'relative pl-7 text-fg-muted'
  + ' before:absolute before:left-3 before:top-0 before:bottom-0 before:w-[2px] before:bg-accent-cyan/40 before:content-[""]'
  + ' after:absolute after:left-3 after:top-1/2 after:h-[2px] after:w-3 after:-translate-y-1/2 after:bg-accent-cyan/40 after:content-[""]';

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
  // Discount, Subtotal, Tax) plus any optional leading cells. We only
  // place a footer when showTotalFooter is true.
  const totalCol = 5;
  // Bundle children are display-only — their amount is already in the
  // parent's totalPrice, so summing them would double-count. Rows
  // staged for removal also drop out of the sum so the footer reads
  // the post-Update-plan total in real time.
  const total = rows
    .filter((r) => r.parentRowId == null && !r.isPendingRemoval)
    .reduce((s, r) => s + r.totalPrice, 0);

  // Configurable-discount groups: bucket rows by groupId. The discount
  // group itself is the parent (synthesised header row showing the
  // discount name + trash); every grouped row — including the BUY —
  // renders as an indented `↳` child under that header. Mirrors the
  // bundle anchor + ↳ session children pattern, with the discount name
  // as the anchor instead of a real bundle row.
  const groupedIndex = new Map<number | string, { rows: PlanServiceRow[]; firstId: number | string }>();
  for (const r of rows) {
    if (r.groupId == null) continue;
    const existing = groupedIndex.get(r.groupId);
    if (existing) existing.rows.push(r);
    else groupedIndex.set(r.groupId, { rows: [r], firstId: r.id });
  }
  const isGroupHeaderAnchor = (r: PlanServiceRow): boolean =>
    r.groupId != null && groupedIndex.get(r.groupId)?.firstId === r.id;

  const fullColSpan = 6
    + (showConsumed ? 1 : 0)
    + (showSoldBy ? 1 : 0)
    + (renderRowAction ? 1 : 0);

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
              Subtotal
            </Th>
            <Th className="w-[80px] text-right">Tax</Th>
            <Th className="w-[100px] text-right">Total</Th>
            {showConsumed && <Th className="w-[100px]">Consumed</Th>}
            {showSoldBy && <Th className="w-[140px]">Sold by</Th>}
            {renderRowAction && <Th className="w-[40px]" />}
          </tr>
        </thead>
        <tbody className="bg-elevated">
          {rows.map((r) => {
            // ALL rows in a discount group render as `↳` children of a
            // synthesized header row that carries the discount name +
            // group trash. Bundle session slices (parentRowId set) also
            // render with the same `↳` pattern as children of their
            // package_bundle. Both produce the same visual hierarchy
            // the operator already knows from the bundle UI.
            const isChildRow = r.parentRowId != null || r.groupId != null;
            return (
            <Fragment key={r.id}>
              {isGroupHeaderAnchor(r) && (() => {
                const group = groupedIndex.get(r.groupId!)!;
                const childCount = group.rows.length;
                return (
                  <tr className="border-t border-hairline/60">
                    <td colSpan={fullColSpan} className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <Sparkles className="size-3.5 shrink-0 text-accent-cyan" />
                        <span className="text-fg">
                          {r.groupName || 'Discount group'}
                        </span>
                        <span className="text-[11.5px] text-fg-subtle">
                          · {childCount} {childCount === 1 ? 'service' : 'services'}
                        </span>
                        {renderRowAction && (
                          <div
                            className="ml-auto"
                            title="Removing this discount group also removes its services"
                          >
                            {renderRowAction(r)}
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })()}
            <tr
              className={
                (r.parentRowId != null
                  ? 'bg-surface/40'
                  : r.groupId != null
                    ? ''
                    : 'border-t border-hairline/60')
                + (r.isPendingRemoval ? ' opacity-60 [&_td]:line-through' : '')
              }
            >
              {/* Child rows — both configurable BUY/GET groupings and
                  bundle session children share `CHILD_ROW_CELL_CLASS`
                  (declared at the top of the module) so the rail+stub
                  rendering stays identical wherever the table is used. */}
              <Td className={isChildRow ? CHILD_ROW_CELL_CLASS : ''}>
                <div className={'flex items-center gap-1.5 truncate ' + (isChildRow ? 'text-fg-muted' : 'text-fg')}>
                  {isChildRow && (
                    <span className="text-fg-subtle" aria-hidden>
                      ↳
                    </span>
                  )}
                  <span className="truncate">{r.serviceName || '—'}</span>
                  {/* Configurable Buy/Get queue badge — surfaces the
                      consume-in-this-order rule so the operator can
                      see "1st" (BUY) before "2nd" (priced GET) before
                      "3rd" (complimentary GET) at a glance. Without
                      this they'd find out via a 4xx response after
                      trying to consume out of order. Zero/undefined =
                      not a configurable row → nothing rendered. */}
                  {r.consumptionOrder ? (
                    <ConsumptionOrderBadge order={r.consumptionOrder} />
                  ) : null}
                </div>
              </Td>
              {/* Bundle children carry no independent regular/discount/
                  pre-tax data — they're slices of the parent's total.
                  Show only the per-session tax+total breakdown. */}
              <Td className="text-right nums-tabular text-fg-muted">
                {r.parentRowId != null ? '—' : fmt(r.regularPrice)}
              </Td>
              <Td>
                {r.parentRowId != null ? (
                  <span className="text-fg-subtle">—</span>
                ) : (
                  <DiscountCell
                    delta={r.discountDelta}
                    // Suppress the discount name when the row is part of
                    // a configurable group — the cyan subtitle on the
                    // service-name column already shows the group label,
                    // and rendering it twice (once there, once here) is
                    // redundant.
                    name={r.groupId != null ? null : (r.discountName ?? null)}
                    type={r.discountType ?? null}
                    totalIsZero={r.totalPrice === 0 && r.regularPrice > 0}
                  />
                )}
              </Td>
              <Td className="text-right nums-tabular">{fmt(r.preTaxAmount)}</Td>
              <Td className="text-right nums-tabular text-fg-muted">
                {r.taxPrice > 0 ? fmt(r.taxPrice) : '—'}
              </Td>
              <Td className={'text-right nums-tabular ' + (r.parentRowId != null ? 'text-fg-muted' : 'font-medium text-fg')}>
                {fmt(r.totalPrice)}
              </Td>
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
                        </div>
                      );
                    })()
                  ) : r.isConsumed ? (
                    <div>
                      <Badge variant="success">Consumed</Badge>
                      {r.consumedAt && (() => {
                        // Compact single-line stamp: "Apr 6, 5:55 PM".
                        // Default `toLocaleString()` produced "4/6/2026, 5:55:24 PM"
                        // which wrapped awkwardly in the narrow Consumed column.
                        // Year is dropped (recency is already conveyed by the
                        // surrounding plan context) and seconds are trimmed.
                        const dt = new Date(r.consumedAt);
                        const date = dt.toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                        });
                        const time = dt.toLocaleTimeString(undefined, {
                          hour: 'numeric',
                          minute: '2-digit',
                        });
                        return (
                          <div className="mt-0.5 whitespace-nowrap text-[11px] text-fg-subtle">
                            {date}, {time}
                          </div>
                        );
                      })()}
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
              {renderRowAction && (
                <Td>
                  {/* Trash placement:
                        • Discount-group rows — null; the synthesized
                          header row above them carries the trash that
                          tears down all members.
                        • Bundle session children — null; deleting the
                          parent cascade-deletes the slices.
                      Solo rows render the action. */}
                  {isChildRow ? null : renderRowAction(r)}
                </Td>
              )}
            </tr>
            </Fragment>
            );
          })}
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

/**
 * Discount cell — branches on the row's `discount_type` because the
 * stored `discount_price` carries different units depending on the
 * type:
 *   - Percentage    → discount_price is the % value (100 = "100% off")
 *   - Fixed         → discount_price is a PKR amount (500 = "Rs. 500 off")
 *   - Complimentary → discount_price is the full pre-discount price
 *                     (the "savings magnitude"), and Total = 0
 *
 * Without this branch, a 100% percentage discount renders as
 * "−100.00" — which reads like Rs. 100 off rather than "free".
 */
function DiscountCell({
  delta,
  name,
  type,
  totalIsZero,
}: {
  delta: number;
  name: string | null;
  type: string | null;
  totalIsZero: boolean;
}) {
  const fmtCur = (n: number) =>
    n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const lower = (type ?? '').toLowerCase();
  // "complimentory" is the legacy spelling of complimentary on the
  // get_discount_services rows; both should resolve to the FREE branch.
  const isComplimentary = lower.includes('compliment') || (totalIsZero && delta === 0);
  const isPercentage = lower.includes('percent') || lower.includes('%');
  const isFixed = lower.includes('fixed') || lower.includes('pkr');

  if (delta <= 0 && !name) {
    return <span className="text-fg-subtle">—</span>;
  }

  let label: ReactNode;
  if (delta <= 0) {
    // Configurable BUY rows: discount_price = 0 (no markdown — the
    // savings live on the GET sibling) but discount_name carries the
    // group label. Don't render "−0.00"; the group subtitle on the
    // service-name column already tells the operator this row is part
    // of a Buy/Get bundle.
    label = <span className="text-fg-subtle">—</span>;
  } else if (isComplimentary || (isPercentage && delta >= 100) || totalIsZero) {
    label = (
      <span className="inline-flex items-center rounded-full bg-success-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-success ring-1 ring-success/20">
        FREE
      </span>
    );
  } else if (isPercentage) {
    label = <span className="nums-tabular text-success">−{delta}% Off</span>;
  } else if (isFixed) {
    label = <span className="nums-tabular text-success">−PKR {fmtCur(delta)}</span>;
  } else {
    // Unknown / legacy types — fall back to the currency rendering
    // we used before. Better to show too much than show nothing.
    label = <span className="nums-tabular text-success">−{fmtCur(delta)}</span>;
  }

  return (
    <div className="min-w-0">
      {label}
      {name && (
        <div
          className="mt-0.5 truncate text-[11px] text-fg-subtle"
          title={name}
        >
          {name}
        </div>
      )}
    </div>
  );
}

/**
 * Compact "1st / 2nd / 3rd" chip rendered next to a configurable
 * Buy/Get row's service name. Mirrors the backend rule
 * (`consumption_order` 1=BUY, 2=priced GET, 3=complimentary GET) so
 * the operator can predict at a glance which session is allowed to
 * be consumed next — backend rejects out-of-order consumes with a
 * 404 (`AppointmentInvoiceController` line ~210), and without this
 * badge the rule was invisible until the operator tripped on it.
 *
 * Only "1" gets a coloured (BUY-paid) treatment; "2" and "3" are
 * the discounted/free GETs that follow.
 */
function ConsumptionOrderBadge({ order }: { order: number }) {
  const labels: Record<number, string> = { 1: '1st', 2: '2nd', 3: '3rd' };
  const tone = order === 1
    ? 'bg-accent-cyan/10 text-accent-cyan ring-accent-cyan/30'
    : 'bg-fg-subtle/10 text-fg-subtle ring-fg-subtle/20';
  const tooltip = order === 1
    ? 'BUY — must be consumed first in this discount group'
    : order === 2
      ? 'Priced GET — consumed after the BUY'
      : order === 3
        ? 'Complimentary GET — consumed last'
        : 'Consumption queue position';
  return (
    <span
      title={tooltip}
      className={'inline-flex items-center rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold ring-1 ring-inset ' + tone}
    >
      {labels[order] ?? `${order}th`}
    </span>
  );
}
