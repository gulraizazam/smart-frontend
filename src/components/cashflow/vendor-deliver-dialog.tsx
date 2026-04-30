import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { type VendorTransaction, deliverVendorTransaction } from '@/lib/cashflow-api';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHero } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';

interface Props {
  open: boolean;
  onClose: () => void;
  vendorId: number;
  transaction: VendorTransaction | null;
}

export function VendorDeliverDialog({ open, onClose, vendorId, transaction }: Props) {
  const qc = useQueryClient();
  const [url, setUrl] = useState('');

  // Seed from the row's existing attachment_url when opening — purchases are
  // sometimes recorded with a Drive link upfront, and re-typing it here is
  // friction. Reset on close so the next open starts clean.
  useEffect(() => {
    if (open) {
      setUrl(transaction?.attachment_url ?? '');
    } else {
      setUrl('');
    }
  }, [open, transaction]);

  const mut = useMutation({
    mutationFn: () => deliverVendorTransaction(vendorId, transaction!.id, url.trim()),
    onSuccess: () => {
      toast.success('Purchase marked as delivered.');
      qc.invalidateQueries({ queryKey: ['cashflow', 'vendor-ledger', vendorId] });
      qc.invalidateQueries({ queryKey: ['cashflow', 'vendors-overview'] });
      qc.invalidateQueries({ queryKey: ['cashflow', 'vendors'] });
      onClose();
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not mark as delivered'),
  });

  const valid = url.trim().length > 0;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !mut.isPending && onClose()}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={CheckCircle2}
          title="Mark as delivered"
          description={
            <>
              Attach the invoice / receipt for{' '}
              <span className="font-medium text-fg">{transaction?.description}</span>. The vendor balance will reflect the delivery date.
            </>
          }
        />
        <div className="px-5 py-4">
          <FormField
            label="Google Drive link"
            required
            description="Paste the shareable link to the invoice or receipt."
          >
            <Input
              autoFocus
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://drive.google.com/..."
              maxLength={500}
            />
          </FormField>
        </div>
        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={mut.isPending}>
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={() => mut.mutate()}
            disabled={!valid || mut.isPending}
          >
            {mut.isPending && <Spinner />} Confirm delivery
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
