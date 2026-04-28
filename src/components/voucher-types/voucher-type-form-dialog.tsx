import { useEffect, useState } from 'react';
import { Loader2, Ticket } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import {
  useStoreVoucherType,
  useUpdateVoucherType,
  useVoucherTypeEditData,
  type VoucherTypePayload,
} from '@/lib/voucher-types-api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

/**
 * Voucher Type create/edit dialog.
 *
 * The backend only validates name + start + end (+ optional amount/active).
 * `is_assigned` from /edit locks the name field — the server silently
 * drops a name update when assigned, but locking it keeps the UX honest.
 */

interface Props {
  voucherId?: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface FormValues {
  name: string;
  amount: string;
  start: string;
  end: string;
  active: boolean;
}

const EMPTY: FormValues = {
  name: '',
  amount: '',
  start: '',
  end: '',
  active: true,
};

export function VoucherTypeFormDialog({ voucherId, open, onOpenChange }: Props) {
  const isEdit = !!voucherId;
  const [values, setValues] = useState<FormValues>(EMPTY);
  const [error, setError] = useState<string | null>(null);

  const editData = useVoucherTypeEditData(open && isEdit ? voucherId : null);
  const storeMut = useStoreVoucherType();
  const updateMut = useUpdateVoucherType(voucherId ?? 0);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (!isEdit) setValues(EMPTY);
  }, [open, isEdit]);

  useEffect(() => {
    if (!open || !isEdit) return;
    const v = editData.data?.voucher;
    if (!v) return;
    setValues({
      name: v.name ?? '',
      amount: v.amount != null ? String(v.amount) : '',
      start: v.start ?? '',
      end: v.end ?? '',
      active: !!v.active,
    });
  }, [open, isEdit, editData.data]);

  const update = <K extends keyof FormValues>(key: K, val: FormValues[K]) =>
    setValues((cur) => ({ ...cur, [key]: val }));

  const isAssigned = !!editData.data?.is_assigned;
  const busy = storeMut.isPending || updateMut.isPending;

  const onSubmit = async () => {
    setError(null);
    if (!values.name.trim()) return setError('Name is required.');
    if (!values.start) return setError('Start date is required.');
    if (!values.end) return setError('End date is required.');
    if (values.end < values.start) return setError('End date must be on or after start date.');

    const payload: VoucherTypePayload = {
      name: values.name.trim(),
      start: values.start,
      end: values.end,
      active: values.active ? 1 : 0,
    };
    if (values.amount.trim() !== '') {
      const n = Number(values.amount);
      if (!Number.isFinite(n) || n < 0) return setError('Amount must be a non-negative number.');
      payload.amount = n;
    }

    try {
      if (isEdit && voucherId) {
        await updateMut.mutateAsync(payload);
        toast.success('Voucher type updated.');
      } else {
        await storeMut.mutateAsync(payload);
        toast.success('Voucher type created.');
      }
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onOpenChange(false)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={Ticket}
          title={isEdit ? 'Edit voucher type' : 'New voucher type'}
          description={
            isEdit
              ? 'Adjust validity and status. Once issued to any patient, the name is locked.'
              : 'Create a voucher template that operators can later issue to patients.'
          }
        />

        <div className="px-5 py-4 space-y-3">
          {isEdit && editData.isLoading && (
            <div className="flex items-center gap-2 text-[12.5px] text-fg-subtle">
              <Loader2 className="size-3.5 animate-spin" /> Loading…
            </div>
          )}

          <div>
            <Label htmlFor="vt-name">
              Name <span className="text-danger">*</span>
            </Label>
            <Input
              id="vt-name"
              value={values.name}
              onChange={(e) => update('name', e.target.value)}
              disabled={isAssigned}
              autoFocus={!isEdit}
              placeholder="e.g. Welcome 5,000"
            />
            {isAssigned && (
              <p className="mt-1 text-[11.5px] text-fg-subtle">
                Locked — this voucher type is already issued to one or more patients.
              </p>
            )}
          </div>

          <div>
            <Label htmlFor="vt-amount">Default amount</Label>
            <Input
              id="vt-amount"
              type="number"
              step="0.01"
              min="0"
              value={values.amount}
              onChange={(e) => update('amount', e.target.value)}
              placeholder="Optional"
            />
            <p className="mt-1 text-[11.5px] text-fg-subtle">
              The actual credit is set per-patient when the voucher is issued.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="vt-start">
                Valid from <span className="text-danger">*</span>
              </Label>
              <Input
                id="vt-start"
                type="date"
                value={values.start}
                onChange={(e) => update('start', e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="vt-end">
                Valid until <span className="text-danger">*</span>
              </Label>
              <Input
                id="vt-end"
                type="date"
                value={values.end}
                onChange={(e) => update('end', e.target.value)}
              />
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg bg-surface/40 px-3 py-2">
            <div className="text-[12.5px]">
              <div className="font-medium text-fg">Active</div>
              <div className="text-[11.5px] text-fg-subtle">Inactive types can't be issued.</div>
            </div>
            <Switch
              value={values.active ? '1' : '0'}
              onChange={(e) => update('active', e.target.value === '1')}
              showLabel={false}
            />
          </div>

          {error && (
            <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              {error}
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button size="sm" onClick={onSubmit} disabled={busy}>
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            {isEdit ? 'Save' : 'Create'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
