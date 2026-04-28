import { useEffect, useMemo, useState } from 'react';
import { Loader2, Receipt } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import {
  useIssueRefund,
  useOrderRefundDetail,
  type RefundDetailLine,
  type RefundLineInput,
} from '@/lib/orders-api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/**
 * Refund dialog — issues a refund against an order's purchased lines.
 * Backend returns the refundable line items pre-computed (already
 * accounting for prior refunds). Operator picks per-line quantities and
 * an optional reason; submit posts to `/api/orders/{id}/refund`.
 */
interface Props {
  orderId: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function OrderRefundDialog({ orderId, open, onOpenChange }: Props) {
  const [reason, setReason] = useState('');
  const [quantities, setQuantities] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);

  const data = useOrderRefundDetail(open ? orderId : null);
  const issueMut = useIssueRefund(orderId ?? 0);

  useEffect(() => {
    if (!open) {
      setReason('');
      setQuantities({});
      setError(null);
    }
  }, [open]);

  const lines: RefundDetailLine[] = useMemo(
    () => (Array.isArray(data.data?.data?.details) ? data.data!.data!.details! : []),
    [data.data],
  );

  const totalRefund = useMemo(() => {
    let sum = 0;
    lines.forEach((line, i) => {
      const qty = Number(quantities[i] ?? 0);
      const price = Number(line.price ?? 0);
      if (Number.isFinite(qty) && Number.isFinite(price)) sum += qty * price;
    });
    return sum;
  }, [lines, quantities]);

  const onSubmit = async () => {
    setError(null);
    if (!orderId) return;
    const details: RefundLineInput[] = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const qty = Number(quantities[i] ?? 0);
      if (!Number.isFinite(qty) || qty <= 0) continue;

      const max = Number(line.refunded_quantity ?? line.quantity ?? 0);
      if (qty > max) {
        return setError(`Line ${i + 1}: refund qty ${qty} exceeds available ${max}.`);
      }

      details.push({
        order_detail_id: typeof line.id === 'number' ? line.id : undefined,
        product_id: line.product_id ?? 0,
        quantity: qty,
        price: Number(line.price ?? 0),
        total: qty * Number(line.price ?? 0),
      });
    }

    if (details.length === 0) return setError('Pick at least one line with a quantity.');

    try {
      await issueMut.mutateAsync({ reason: reason.trim() || undefined, details });
      toast.success('Refund recorded.');
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !issueMut.isPending && onOpenChange(false)}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <DialogHero
          icon={Receipt}
          title="Issue refund"
          description="Pick the line items to refund and the quantity per line."
        />

        <div className="px-5 py-4 space-y-3 max-h-[60vh] overflow-y-auto">
          {data.isLoading && (
            <div className="flex items-center gap-2 text-[12.5px] text-fg-subtle">
              <Loader2 className="size-3.5 animate-spin" /> Loading order…
            </div>
          )}

          {!data.isLoading && lines.length === 0 && (
            <div className="rounded-lg border border-dashed border-hairline px-4 py-8 text-center text-[12.5px] text-fg-muted">
              No refundable lines on this order.
            </div>
          )}

          {lines.length > 0 && (
            <div className="rounded-lg ring-1 ring-inset ring-hairline">
              <div className="grid grid-cols-[1fr_90px_90px] gap-2 border-b border-hairline px-3 py-2 text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
                <div>Item</div>
                <div className="text-end">Available</div>
                <div className="text-end">Refund qty</div>
              </div>
              {lines.map((line, i) => {
                const max = Number(line.refunded_quantity ?? line.quantity ?? 0);
                return (
                  <div
                    key={(line.id ?? i) + '-' + i}
                    className="grid grid-cols-[1fr_90px_90px] items-center gap-2 px-3 py-2 text-[12.5px]"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-fg">{line.product_name ?? `Product #${line.product_id ?? '—'}`}</div>
                      <div className="text-[11.5px] text-fg-subtle nums-tabular">
                        @ {Number(line.price ?? 0).toLocaleString()}
                      </div>
                    </div>
                    <div className="text-end nums-tabular text-fg-muted">{max}</div>
                    <Input
                      type="number"
                      min="0"
                      step="1"
                      value={quantities[i] ?? ''}
                      onChange={(e) =>
                        setQuantities((cur) => ({ ...cur, [i]: e.target.value }))
                      }
                      placeholder="0"
                      className="h-8 nums-tabular text-end"
                    />
                  </div>
                );
              })}
            </div>
          )}

          <div>
            <Label htmlFor="rf-reason">Reason</Label>
            <Input
              id="rf-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Optional"
            />
          </div>

          {totalRefund > 0 && (
            <div className="rounded-lg bg-surface/50 px-3 py-2 text-[12.5px] flex items-center justify-between">
              <span className="text-fg-muted">Refund total</span>
              <span className="font-medium text-fg nums-tabular">{totalRefund.toLocaleString()}</span>
            </div>
          )}

          {error && (
            <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              {error}
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={issueMut.isPending}>
            Cancel
          </Button>
          <Button size="sm" onClick={onSubmit} disabled={issueMut.isPending || lines.length === 0}>
            {issueMut.isPending && <Loader2 className="size-3.5 animate-spin" />}
            Issue refund
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
