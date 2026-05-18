import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Inbox, X } from 'lucide-react';
import { ApiError } from '@/lib/api';
import {
  type VendorRequest,
  approveVendorRequest,
  dismissVendorRequest,
} from '@/lib/cashflow-api';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { CurrencyFigure } from '@/components/ui/currency-figure';
import { Dialog, DialogContent, DialogFooter, DialogHero } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';

function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_1fr] gap-2 py-1 text-[12.5px]">
      <dt className="text-fg-subtle">{label}</dt>
      <dd className="min-w-0 break-words text-fg">{value || '—'}</dd>
    </div>
  );
}

/**
 * Review a pending vendor request. The full submitted detail is shown so
 * the approver isn't acting blind, and Approve is an explicit button on
 * this surface (not a one-tap list icon). Fixes the verified gap where
 * the requester (`requester`) and the note (`note`) were never rendered.
 */
export function VendorRequestReviewDialog({
  open,
  onClose,
  request,
  canManage,
}: {
  open: boolean;
  onClose: () => void;
  request: VendorRequest | null;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!open) setNotes('');
  }, [open]);

  const approve = useMutation({
    mutationFn: () => approveVendorRequest(request!.id),
    onSuccess: () => {
      toast.success('Vendor request approved.');
      qc.invalidateQueries({ queryKey: ['cashflow', 'vendor-requests'] });
      qc.invalidateQueries({ queryKey: ['cashflow', 'vendors'] });
      onClose();
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not approve'),
  });

  const dismiss = useMutation({
    mutationFn: () => dismissVendorRequest(request!.id, notes.trim() || undefined),
    onSuccess: () => {
      toast.success('Vendor request dismissed.');
      qc.invalidateQueries({ queryKey: ['cashflow', 'vendor-requests'] });
      onClose();
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not dismiss'),
  });

  const busy = approve.isPending || dismiss.isPending;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-lg overflow-hidden p-0">
        {request && (
          <>
            <DialogHero
              icon={Inbox}
              title={`Review request — ${request.name}`}
              description={
                <>Submitted by <span className="font-medium text-fg">{request.requester?.name ?? '—'}</span>. Approving creates the vendor.</>
              }
            />
            <dl className="divide-y divide-hairline px-5 py-3">
              <DetailRow label="Contact" value={request.contact_person} />
              <DetailRow label="Phone" value={request.phone} />
              <DetailRow label="Email" value={request.email} />
              <DetailRow
                label="Payment terms"
                value={request.payment_terms ? request.payment_terms.replace(/_/g, ' ') : null}
              />
              <DetailRow
                label="Opening balance"
                value={
                  request.opening_balance != null
                    ? <CurrencyFigure amount={Number(request.opening_balance)} />
                    : null
                }
              />
              <DetailRow label="Address" value={request.address} />
              <DetailRow
                label="Note"
                value={request.note ? <span className="italic">"{request.note}"</span> : null}
              />
            </dl>

            {canManage && (
              <div className="px-5 pb-3">
                <label className="mb-1 block text-[11.5px] font-medium text-fg-muted">
                  Admin note (shown to the submitter on dismiss)
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional — why this is being dismissed."
                  className="block w-full rounded-lg bg-elevated px-3 py-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                />
              </div>
            )}

            <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
              <Button variant="secondary" size="sm" onClick={onClose} disabled={busy}>
                Close
              </Button>
              {canManage && (
                <>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => dismiss.mutate()}
                    disabled={busy}
                  >
                    {dismiss.isPending ? <Spinner /> : <X className="size-3.5" />} Dismiss
                  </Button>
                  <Button size="sm" onClick={() => approve.mutate()} disabled={busy}>
                    {approve.isPending ? <Spinner /> : <Check className="size-3.5" />} Approve
                  </Button>
                </>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
