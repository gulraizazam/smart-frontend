import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { ApiError } from '@/lib/api';
import {
  type VendorTransaction,
  deleteVendorTransactionAttachment,
  deliverVendorTransaction,
  uploadVendorTransactionAttachment,
} from '@/lib/cashflow-api';
import { toast } from '@/lib/toast';
import { CurrencyFigure } from '@/components/ui/currency-figure';
import { Dialog, DialogContent, DialogHero } from '@/components/ui/dialog';
import { FormDialogFooter } from '@/components/ui/form-dialog-footer';
import { FormField } from '@/components/ui/form-field';
import {
  AttachmentDropZone,
  type AttachmentDropZoneItem,
} from '@/components/cashflow/attachment-drop-zone';

/**
 * Mark an order delivered. The invoice / receipt is now an
 * uploaded R2 attachment (mirror of the Payments drop-zone) — the legacy
 * single Google Drive link has been retired. At least one file is
 * required; delivery moves the amount into the vendor balance.
 */
export function VendorDeliverDialog({
  open,
  onOpenChange,
  vendorId,
  transaction,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vendorId: number;
  transaction: VendorTransaction | null;
}) {
  const qc = useQueryClient();
  const [attachments, setAttachments] = useState<AttachmentDropZoneItem[]>([]);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (open) {
      setAttachments([]);
      setTouched(false);
    }
  }, [open]);

  const mutation = useMutation({
    mutationFn: () =>
      deliverVendorTransaction(vendorId, transaction!.id, attachments.map((a) => a.id)),
    onSuccess: () => {
      toast.success('Order marked as delivered.');
      qc.invalidateQueries({ queryKey: ['cashflow', 'vendor-transactions'] });
      qc.invalidateQueries({ queryKey: ['cashflow', 'vendors'] });
      qc.invalidateQueries({ queryKey: ['cashflow', 'settings'] });
      onOpenChange(false);
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not mark as delivered'),
  });

  const noFiles = attachments.length === 0;
  const submit = () => {
    setTouched(true);
    if (noFiles) return;
    mutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-md overflow-hidden p-0">
        <DialogHero
          icon={CheckCircle2}
          title="Mark as delivered"
          description={
            transaction ? (
              <>
                Attach the invoice / receipt for{' '}
                <span className="font-medium text-fg">{transaction.description}</span> (
                {<CurrencyFigure amount={Number(transaction.amount)} />}). Delivery moves this
                into the vendor balance.
              </>
            ) : null
          }
        />
        <div className="px-5 py-4">
          <FormField
            label="Invoice / receipt"
            required
            error={touched && noFiles ? 'Attach at least one file to mark delivered.' : undefined}
            description="PDF or image, up to 10 MB each."
          >
            <AttachmentDropZone
              value={attachments}
              onChange={setAttachments}
              upload={uploadVendorTransactionAttachment}
              remove={deleteVendorTransactionAttachment}
              disabled={mutation.isPending}
              maxFiles={5}
            />
          </FormField>
        </div>
        <FormDialogFooter
          onCancel={() => onOpenChange(false)}
          onSubmit={submit}
          isSubmitting={mutation.isPending}
          submitLabel="Confirm delivery"
          submitDisabled={noFiles}
        />
      </DialogContent>
    </Dialog>
  );
}
