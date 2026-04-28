import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Crown, Loader2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import {
  useMembershipTypeEdit,
  useStoreMembershipType,
  useUpdateMembershipType,
  type MembershipTypeStorePayload,
  type MembershipTypeUpdatePayload,
} from '@/lib/membership-types-api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';

/**
 * Membership Type create/edit dialog.
 *
 * Create form fields: name, period (months), amount, parent_id (optional —
 * mark a type as a renewal of another type). Edit form additionally surfaces
 * `discount_ids[]`, the catalogue of non-voucher discounts active today; the
 * server hydrates the list via `/edit` and re-syncs on update.
 *
 * For create we still need the parent dropdown; we fetch it via the active
 * types lookup since /edit only exists once the row is saved.
 */

interface Props {
  membershipTypeId?: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface FormValues {
  name: string;
  period: string;
  amount: string;
  parent_id: string;
  discount_ids: number[];
}

const EMPTY: FormValues = {
  name: '',
  period: '12',
  amount: '',
  parent_id: '',
  discount_ids: [],
};

export function MembershipTypeFormDialog({ membershipTypeId, open, onOpenChange }: Props) {
  const isEdit = !!membershipTypeId;
  const [values, setValues] = useState<FormValues>(EMPTY);
  const [error, setError] = useState<string | null>(null);

  const editData = useMembershipTypeEdit(open && isEdit ? membershipTypeId : null);

  // Parent dropdown for create mode — pulled via the same endpoint the
  // patient assign flow uses, filtered to parents-only on the server.
  const parentLookup = useQuery({
    queryKey: ['membership-types', 'parents-lookup'],
    queryFn: () =>
      api.get<{
        membership_types: Array<{ id: number; name: string; parent_id: number | null }>;
      }>('/api/membershiptypes/getactivetypes'),
    enabled: open && !isEdit,
    staleTime: 5 * 60_000,
  });

  const storeMut = useStoreMembershipType();
  const updateMut = useUpdateMembershipType(membershipTypeId ?? 0);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (!isEdit) setValues(EMPTY);
  }, [open, isEdit]);

  useEffect(() => {
    if (!open || !isEdit) return;
    const m = editData.data?.membershipType;
    if (!m) return;
    setValues({
      name: m.name ?? '',
      period: m.period != null ? String(m.period) : '',
      amount: m.amount != null ? String(m.amount) : '',
      parent_id: m.parent_id != null ? String(m.parent_id) : '',
      discount_ids: editData.data?.assignedDiscountIds ?? [],
    });
  }, [open, isEdit, editData.data]);

  const update = <K extends keyof FormValues>(key: K, val: FormValues[K]) =>
    setValues((cur) => ({ ...cur, [key]: val }));

  const parentOptions = useMemo(() => {
    if (isEdit) {
      const dict = editData.data?.parentMemberships ?? {};
      return Object.entries(dict).map(([id, name]) => ({ id: Number(id), name }));
    }
    return (parentLookup.data?.membership_types ?? [])
      .filter((m) => m.parent_id == null)
      .map((m) => ({ id: m.id, name: m.name }));
  }, [isEdit, editData.data, parentLookup.data]);

  const activeDiscounts = editData.data?.activeDiscounts ?? [];
  const busy = storeMut.isPending || updateMut.isPending;

  const toggleDiscount = (id: number) => {
    setValues((cur) => {
      const has = cur.discount_ids.includes(id);
      return {
        ...cur,
        discount_ids: has
          ? cur.discount_ids.filter((d) => d !== id)
          : [...cur.discount_ids, id],
      };
    });
  };

  const onSubmit = async () => {
    setError(null);
    if (!values.name.trim()) return setError('Name is required.');
    const period = Number(values.period);
    if (!Number.isFinite(period) || period < 1) return setError('Period must be at least 1 month.');
    const amount = Number(values.amount);
    if (!Number.isFinite(amount) || amount <= 0) return setError('Amount must be greater than 0.');

    const base: MembershipTypeStorePayload = {
      name: values.name.trim(),
      period,
      amount,
      parent_id: values.parent_id ? Number(values.parent_id) : null,
    };

    try {
      if (isEdit && membershipTypeId) {
        const payload: MembershipTypeUpdatePayload = {
          ...base,
          discount_ids: values.discount_ids,
        };
        await updateMut.mutateAsync(payload);
        toast.success('Membership type updated.');
      } else {
        await storeMut.mutateAsync(base);
        toast.success('Membership type created.');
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
          icon={Crown}
          title={isEdit ? 'Edit membership type' : 'New membership type'}
          description={
            isEdit
              ? 'Adjust the plan terms or change which discounts apply to members of this tier.'
              : 'Create a tier (e.g. Gold, Silver) that operators can later issue to patients.'
          }
        />

        <div className="px-5 py-4 space-y-3 max-h-[65vh] overflow-y-auto">
          {isEdit && editData.isLoading && (
            <div className="flex items-center gap-2 text-[12.5px] text-fg-subtle">
              <Loader2 className="size-3.5 animate-spin" /> Loading…
            </div>
          )}

          <div>
            <Label htmlFor="mt-name">
              Name <span className="text-danger">*</span>
            </Label>
            <Input
              id="mt-name"
              value={values.name}
              onChange={(e) => update('name', e.target.value)}
              autoFocus={!isEdit}
              placeholder="e.g. Gold"
              maxLength={45}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="mt-period">
                Period (months) <span className="text-danger">*</span>
              </Label>
              <Input
                id="mt-period"
                type="number"
                min="1"
                value={values.period}
                onChange={(e) => update('period', e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="mt-amount">
                Amount <span className="text-danger">*</span>
              </Label>
              <Input
                id="mt-amount"
                type="number"
                step="0.01"
                min="0"
                value={values.amount}
                onChange={(e) => update('amount', e.target.value)}
              />
            </div>
          </div>

          <div>
            <Label htmlFor="mt-parent">Parent (renewal of)</Label>
            <Select
              id="mt-parent"
              value={values.parent_id}
              onChange={(e) => update('parent_id', e.target.value)}
              searchable={parentOptions.length > 8}
            >
              <option value="">None</option>
              {parentOptions.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </Select>
            <p className="mt-1 text-[11.5px] text-fg-subtle">
              Optional. Set this when the new tier is a renewal of an existing one — patients with the parent will be offered this as a renewal option.
            </p>
          </div>

          {isEdit && activeDiscounts.length > 0 && (
            <div>
              <Label>Discounts</Label>
              <p className="mb-1.5 text-[11.5px] text-fg-subtle">
                Discounts members of this tier qualify for. Only currently-active discounts are listed.
              </p>
              <div className="max-h-[200px] overflow-y-auto rounded-lg ring-1 ring-inset ring-hairline">
                {activeDiscounts.map((d) => {
                  const checked = values.discount_ids.includes(d.id);
                  return (
                    <label
                      key={d.id}
                      className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-[13px] text-fg hover:bg-surface"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleDiscount(d.id)}
                        className="size-3.5 rounded border-hairline text-brand-blue focus:ring-2 focus:ring-accent-cyan/50"
                      />
                      <span className="truncate">{d.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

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
