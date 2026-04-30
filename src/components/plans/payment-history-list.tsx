import { Pencil } from 'lucide-react';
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
   *  not cancelled, not settled). Detail dialog passes this; edit dialog
   *  doesn't (cash edit lives behind its own permission gate and surface). */
  onEdit?: (id: number) => void;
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
  emptyMessage = 'No payments recorded.',
}: Props) {
  if (advances.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-hairline px-3 py-4 text-center text-[12.5px] text-fg-muted">
        {emptyMessage}
      </div>
    );
  }

  return (
    <ul className="divide-y divide-hairline/60 rounded-lg ring-1 ring-inset ring-hairline">
      {advances.map((a) => {
        const editable =
          !!onEdit
          && a.cash_flow === 'in'
          && !truthy(a.is_cancel)
          && !truthy(a.is_setteled);
        return (
          <li
            key={a.id}
            className="flex items-center gap-2 px-3 py-1.5 text-[12.5px]"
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
                  className="inline-flex size-6 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                >
                  <Pencil className="size-3" />
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
