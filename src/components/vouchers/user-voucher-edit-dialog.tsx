import { useEffect, useState } from 'react';
import { Loader2, Pencil } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useUpdateUserVoucher, useUserVoucherEdit } from '@/lib/user-vouchers-api';

/**
 * Edit a single user voucher's `total_amount`. Server blocks the edit if
 * the voucher has already been applied to any package — the /edit endpoint
 * returns `restricted: true` in that case so we surface the message and
 * disable Save.
 */
interface Props {
  userVoucherId: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function UserVoucherEditDialog({ userVoucherId, open, onOpenChange }: Props) {
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);

  const editQ = useUserVoucherEdit(open ? userVoucherId : null);
  const updateMut = useUpdateUserVoucher(userVoucherId ?? 0);

  useEffect(() => {
    if (!open) {
      setAmount('');
      setError(null);
      return;
    }
    const v = editQ.data?.voucher;
    if (v) setAmount(String(v.total_amount ?? ''));
  }, [open, editQ.data]);

  const restricted = !!editQ.data?.restricted;

  const onSubmit = async () => {
    setError(null);
    if (!userVoucherId) return;
    const n = Number(amount);
    if (!Number.isFinite(n) || n < 0) return setError('Amount must be a non-negative number.');
    try {
      await updateMut.mutateAsync({ total_amount: n });
      toast.success('Voucher updated.');
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !updateMut.isPending && onOpenChange(false)}>
      <DialogContent className="max-w-sm p-0 overflow-hidden">
        <DialogHero
          icon={Pencil}
          title="Edit voucher"
          description={
            editQ.data?.voucher_type_name
              ? `${editQ.data.voucher_type_name} — ${editQ.data.patient_name}`
              : 'Adjust the credit on this voucher.'
          }
        />

        <div className="px-5 py-4 space-y-3">
          {editQ.isLoading && (
            <div className="flex items-center gap-2 text-[12.5px] text-fg-subtle">
              <Loader2 className="size-3.5 animate-spin" /> Loading…
            </div>
          )}

          {restricted && (
            <div role="alert" className="rounded-lg bg-warning-soft px-3 py-2 text-[12.5px] text-warning ring-1 ring-inset ring-warning/30">
              This voucher has already been applied to a service and can't be edited.
            </div>
          )}

          <div>
            <Label htmlFor="uv-amount">
              Total amount <span className="text-danger">*</span>
            </Label>
            <Input
              id="uv-amount"
              type="number"
              step="0.01"
              min="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              disabled={restricted}
            />
          </div>

          {error && (
            <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              {error}
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={updateMut.isPending}>
            Cancel
          </Button>
          <Button size="sm" onClick={onSubmit} disabled={updateMut.isPending || restricted}>
            {updateMut.isPending && <Loader2 className="size-3.5 animate-spin" />}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
