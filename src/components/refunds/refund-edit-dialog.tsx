import { useEffect, useMemo, useState } from 'react';
import { Loader2, Pencil } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import {
  paymentModesToList,
  useRefundFormData,
  useUpdateRefund,
} from '@/lib/refunds-api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHero } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface Props {
  packageId: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Edit the latest refund record on a plan. Loads the existing values
 * (refund_amount, refund_note, payment_mode, date) and submits an update
 * via the legacy `/api/refunds/update` endpoint, which patches the most
 * recent refund row on the package.
 */
export function RefundEditDialog({ packageId, open, onOpenChange }: Props) {
  const formQ = useRefundFormData(open ? packageId : null);
  const updateMut = useUpdateRefund();

  const data = formQ.data;

  const [refundAmount, setRefundAmount] = useState<string>('');
  const [paymentModeId, setPaymentModeId] = useState<string>('');
  const [refundNote, setRefundNote] = useState('');
  const [createdAt, setCreatedAt] = useState('');
  const [caseSettled, setCaseSettled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [primed, setPrimed] = useState(false);

  const paymentModes = useMemo(
    () => (data ? paymentModesToList(data.paymentmodes) : []),
    [data],
  );

  // Prefill once the form data lands. Don't overwrite operator edits.
  useEffect(() => {
    if (!data || primed) return;
    setRefundAmount(String(data.refunded_amount ?? data.refundable_amount ?? ''));
    setRefundNote(data.refund_note ?? '');
    setPaymentModeId(data.payment_method_id ? String(data.payment_method_id) : '');
    setCreatedAt(data.created_date ?? new Date().toISOString().slice(0, 10));
    // `package_setteled_amount` is the SUM of all settle-out advances on
    // the plan. Anything > 0 means the case was settled at some point —
    // prefill the checkbox so the operator sees the current state.
    setCaseSettled(Number(data.package_setteled_amount ?? 0) > 0);
    setPrimed(true);
  }, [data, primed]);

  // Reset on close.
  useEffect(() => {
    if (!open) {
      setRefundAmount('');
      setPaymentModeId('');
      setRefundNote('');
      setCreatedAt('');
      setCaseSettled(false);
      setError(null);
      setPrimed(false);
    }
  }, [open]);

  const submit = async () => {
    setError(null);
    if (!packageId || !data) return;

    const amt = Number(refundAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      return setError('Enter a refund amount greater than zero.');
    }
    if (amt > data.cash_amount) {
      return setError(`Refund amount cannot exceed received cash (${data.cash_amount}).`);
    }
    if (!paymentModeId) {
      return setError('Select a payment mode.');
    }
    if (!refundNote.trim()) {
      return setError('A refund note is required.');
    }
    if (!createdAt) {
      return setError('Pick a refund date.');
    }

    try {
      if (!data.record_id) {
        return setError('No editable refund record found on this plan.');
      }

      const res = await updateMut.mutateAsync({
        package_id: packageId,
        record_id: data.record_id,
        refund_amount: amt,
        refund_note: refundNote.trim(),
        payment_mode_id: paymentModeId ? Number(paymentModeId) : null,
        created_at: createdAt,
        date_backend: data.date_backend ?? null,
        case_setteled: caseSettled ? '1' : '0',
      });
      toast.success(res?.message || 'Refund updated.');
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  const closingDisabled = updateMut.isPending;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !closingDisabled && onOpenChange(false)}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHero
          icon={Pencil}
          title="Edit Refund"
          description={
            data
              ? `Edit the latest refund on ${data.plan ? `${data.plan} (#${packageId})` : `Plan #${packageId}`} for ${data.patient_name}.`
              : 'Loading…'
          }
        />

        <div className="px-5 py-4 space-y-4">
          {formQ.isLoading && (
            <div className="flex items-center gap-2 text-[12.5px] text-fg-muted">
              <Loader2 className="size-3.5 animate-spin" /> Loading refund data…
            </div>
          )}

          {data && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="received-amount">Total Received Amount</Label>
                  <Input id="received-amount" value={data.cash_amount.toLocaleString()} readOnly disabled />
                </div>
                <div>
                  <Label htmlFor="balance-amount">Balance</Label>
                  <Input id="balance-amount" value={data.refundable_amount.toLocaleString()} readOnly disabled />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="refund-amount">
                    Refund Amount <span className="text-danger">*</span>
                  </Label>
                  <Input
                    id="refund-amount"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={data.cash_amount}
                    value={refundAmount}
                    onChange={(e) => setRefundAmount(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="payment-mode">
                    Payment Mode <span className="text-danger">*</span>
                  </Label>
                  <select
                    id="payment-mode"
                    value={paymentModeId}
                    onChange={(e) => setPaymentModeId(e.target.value)}
                    className="block h-9 w-full rounded-md bg-elevated px-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                  >
                    <option value="">Select Payment Mode</option>
                    {paymentModes.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="refund-date">
                    Date <span className="text-danger">*</span>
                  </Label>
                  <Input
                    id="refund-date"
                    type="date"
                    value={createdAt}
                    min={data.date_backend ?? undefined}
                    onChange={(e) => setCreatedAt(e.target.value)}
                  />
                </div>
                <div className="flex items-end">
                  <label className="inline-flex h-9 items-center gap-2 text-[13px] text-fg-muted">
                    <span>Case Setteled</span>
                    <input
                      type="checkbox"
                      checked={caseSettled}
                      onChange={(e) => setCaseSettled(e.target.checked)}
                      className="size-4"
                    />
                  </label>
                </div>
              </div>

              <div>
                <Label htmlFor="refund-note">
                  Refund Note <span className="text-danger">*</span>
                </Label>
                <textarea
                  id="refund-note"
                  rows={4}
                  value={refundNote}
                  onChange={(e) => setRefundNote(e.target.value)}
                  className="block w-full rounded-md bg-elevated px-2 py-1.5 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                  placeholder="Enter Reason Here"
                />
              </div>
            </>
          )}

          {error && (
            <div className="rounded-md bg-danger/10 px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/30">
              {error}
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={closingDisabled}>
            Cancel
          </Button>
          <Button size="sm" onClick={submit} disabled={!data || updateMut.isPending}>
            {updateMut.isPending && <Loader2 className="size-3.5 animate-spin" />} Update
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
