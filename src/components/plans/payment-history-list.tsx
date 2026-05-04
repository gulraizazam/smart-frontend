import { Pencil, Trash2, Undo2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/cn';

/**
 * Shape of a row from `package_advances` as the plan endpoints return it.
 * Boolean flags come back as `0|1` from the legacy API and `true|false`
 * from the optimised resources, so we accept both.
 */
export type PackageAdvance = {
  id: number;
  cash_flow: 'in' | 'out';
  cash_amount: number | string;
  is_refund?: boolean | number | string | null;
  is_adjustment?: boolean | number | string | null;
  is_cancel?: boolean | number | string | null;
  is_setteled?: boolean | number | string | null;
  /** Legacy ledger pattern: each invoice settlement writes 2 rows in
   *  package_advances — the pre-tax portion (is_tax=0) and the tax-only
   *  portion (is_tax=1). The flag is exposed so the UI can label each
   *  half explicitly instead of showing two indistinguishable "Settle
   *  Amount · ..." rows. See PlanAppointmentCalculation.php:482-514. */
  is_tax?: boolean | number | string | null;
  payment_mode_id?: number;
  created_at_formated?: string | null;
  paymentmode?: { id: number; name: string } | null;
};

const truthy = (v: PackageAdvance['is_refund']) =>
  v === true || v === 1 || v === '1';

const fmt = (n: number) =>
  n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

interface Props {
  advances: PackageAdvance[];
  /** When provided, renders a pencil button on each eligible row (cash_flow=in,
   *  not cancelled, not settled). Permission-gated by the parent. */
  onEdit?: (id: number) => void;
  /** When provided, renders a trash button on each eligible row (same gate
   *  as edit). Permission-gated by the parent. The callback is invoked
   *  for both mark-for-removal and undo-removal — the parent decides
   *  the toggle direction from `pendingRemovedIds`. */
  onDelete?: (id: number) => void;
  /** When true, both edit + delete buttons are visually disabled (e.g. while
   *  another mutation is mid-flight). Defaults to false. */
  busy?: boolean;
  /** Edit-mode only: ids the operator has marked for removal in the
   *  current dialog session. Marked rows render struck-through and the
   *  trash button flips to an undo affordance — Update plan flushes the
   *  set, Cancel discards it. */
  pendingRemovedIds?: Set<number>;
  emptyMessage?: string;
}

/**
 * Read/edit-only list of payment ledger entries for a plan. Renders the
 * same row-shape on the detail and edit surfaces so a single visual update
 * lands everywhere. Edit-pencil affordance is opt-in via `onEdit`.
 */
export function PaymentHistoryList({
  advances,
  onEdit,
  onDelete,
  busy = false,
  pendingRemovedIds,
  emptyMessage = 'No payments recorded.',
}: Props) {
  // Suppress the legacy 0-amount cash-in placeholder rows that
  // `AppointmentInvoiceController::saveinvoice` writes on every
  // consumption regardless of whether new cash was tendered. When a
  // prepaid session is settled, the controller emits:
  //   ┌ in  | 0       (placeholder — no money moved)
  //   ├ out | service portion (settle, real ledger)
  //   └ out | tax portion     (settle, real ledger)
  // The cash-in row carries no information — every aggregator already
  // skips it via `cash_amount > 0` filters, the SMS path is gated on
  // cash > 0, and the cash_out pair already records the invoice link.
  // Keeping it visible just clutters the operator's payment history.
  const visibleAdvances = advances.filter(
    (a) => !(a.cash_flow === 'in' && Number(a.cash_amount) === 0),
  );

  if (visibleAdvances.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-hairline px-3 py-4 text-center text-[12.5px] text-fg-muted">
        {emptyMessage}
      </div>
    );
  }

  return (
    <ul className="divide-y divide-hairline/60 rounded-lg ring-1 ring-inset ring-hairline">
      {visibleAdvances.map((a) => {
        // Edit + delete share the same business gate: only un-cancelled,
        // un-settled cash-in rows are mutable. Same rule the legacy
        // plan-form.js renders the buttons under.
        const isMutable =
          a.cash_flow === 'in'
          && !truthy(a.is_cancel)
          && !truthy(a.is_setteled);
        const editable = !!onEdit && isMutable;
        const deletable = !!onDelete && isMutable;
        const isMarkedForRemoval = !!pendingRemovedIds?.has(a.id);
        return (
          <li
            key={a.id}
            className={cn(
              'flex items-center gap-2 px-3 py-1.5 text-[12.5px]',
              isMarkedForRemoval && 'opacity-60 [&>*:not(:last-child)]:line-through',
            )}
          >
            <Badge variant={a.cash_flow === 'in' ? 'success' : 'warning'}>
              {a.cash_flow === 'in' ? 'Cash in' : 'Cash out'}
            </Badge>
            {truthy(a.is_refund) && <Badge variant="danger">Refund</Badge>}
            {truthy(a.is_adjustment) && <Badge variant="neutral">Adjustment</Badge>}
            {truthy(a.is_setteled) && <Badge variant="brand">Settled</Badge>}
            {truthy(a.is_cancel) && <Badge variant="danger">Cancelled</Badge>}
            {a.cash_flow === 'out' && (
              truthy(a.is_tax)
                ? <Badge variant="neutral">Tax portion</Badge>
                : <Badge variant="neutral">Service portion</Badge>
            )}
            {(a.paymentmode?.name || a.created_at_formated) && (
              <span className="min-w-0 truncate text-[11.5px] text-fg-subtle">
                {a.paymentmode?.name ?? 'Unknown payment mode'}
                {a.created_at_formated ? ` · ${a.created_at_formated}` : ''}
              </span>
            )}
            <div className="ml-auto flex shrink-0 items-center gap-1">
              <span
                className={cn(
                  'nums-tabular font-medium',
                  a.cash_flow === 'in' ? 'text-success' : 'text-warning',
                )}
              >
                {a.cash_flow === 'in' ? '+' : '−'}
                {fmt(Number(a.cash_amount))}
              </span>
              {editable && (
                <button
                  type="button"
                  aria-label="Edit payment"
                  title="Edit payment"
                  onClick={() => onEdit!(a.id)}
                  disabled={busy || isMarkedForRemoval}
                  className="inline-flex size-6 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Pencil className="size-3" />
                </button>
              )}
              {deletable && (
                <button
                  type="button"
                  aria-label={isMarkedForRemoval ? 'Undo removal' : 'Delete payment'}
                  title={isMarkedForRemoval ? 'Undo removal' : 'Delete payment'}
                  onClick={() => onDelete!(a.id)}
                  disabled={busy}
                  className={cn(
                    'inline-flex size-6 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50 disabled:cursor-not-allowed disabled:opacity-50',
                    isMarkedForRemoval
                      ? 'text-warning hover:bg-surface hover:text-fg'
                      : 'text-fg-subtle hover:bg-surface hover:text-danger',
                  )}
                >
                  {isMarkedForRemoval ? <Undo2 className="size-3" /> : <Trash2 className="size-3" />}
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
