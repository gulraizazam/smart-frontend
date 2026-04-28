import { useEffect, useMemo, useState } from 'react';
import { Crown, Loader2 } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import {
  useMembershipCreateData,
  useMembershipEdit,
  useStoreMembership,
  useUpdateMembership,
} from '@/lib/memberships-api';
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
 * Membership create/edit dialog.
 *
 * Backend only validates `code` + `membership_type_id`. The membership
 * code is the unique string operators hand to a patient on assignment;
 * the type controls validity period and discount eligibility.
 *
 * Membership type list comes from `/api/memberships/create` on create,
 * from `/api/memberships/{id}/edit` on edit (both return the same dict).
 */

interface Props {
  membershipId?: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface FormValues {
  code: string;
  membership_type_id: string;
}

const EMPTY: FormValues = {
  code: '',
  membership_type_id: '',
};

export function MembershipFormDialog({ membershipId, open, onOpenChange }: Props) {
  const isEdit = !!membershipId;
  const [values, setValues] = useState<FormValues>(EMPTY);
  const [error, setError] = useState<string | null>(null);

  const createData = useMembershipCreateData(open && !isEdit);
  const editData = useMembershipEdit(open && isEdit ? membershipId : null);
  const lookups = isEdit ? editData.data?.membershipType : createData.data?.membershipType;

  const storeMut = useStoreMembership();
  const updateMut = useUpdateMembership(membershipId ?? 0);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (!isEdit) setValues(EMPTY);
  }, [open, isEdit]);

  useEffect(() => {
    if (!open || !isEdit) return;
    const m = editData.data?.membership;
    if (!m) return;
    setValues({
      code: m.code ?? '',
      membership_type_id: m.membership_type_id != null ? String(m.membership_type_id) : '',
    });
  }, [open, isEdit, editData.data]);

  const update = <K extends keyof FormValues>(key: K, val: FormValues[K]) =>
    setValues((cur) => ({ ...cur, [key]: val }));

  const typeOptions = useMemo(() => {
    if (!lookups) return [];
    return Object.entries(lookups).map(([id, name]) => ({ id: Number(id), name }));
  }, [lookups]);

  const busy = storeMut.isPending || updateMut.isPending;

  const onSubmit = async () => {
    setError(null);
    if (!values.code.trim()) return setError('Code is required.');
    if (!values.membership_type_id) return setError('Pick a membership type.');

    const payload = {
      code: values.code.trim(),
      membership_type_id: Number(values.membership_type_id),
    };
    try {
      if (isEdit && membershipId) {
        await updateMut.mutateAsync(payload);
        toast.success('Membership updated.');
      } else {
        await storeMut.mutateAsync(payload);
        toast.success('Membership created.');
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
          title={isEdit ? 'Edit membership' : 'New membership'}
          description={
            isEdit
              ? 'Update the code or change the tier this membership belongs to.'
              : 'Issue a new membership code that operators can later assign to a patient.'
          }
        />

        <div className="px-5 py-4 space-y-3">
          {((isEdit && editData.isLoading) || (!isEdit && createData.isLoading)) && (
            <div className="flex items-center gap-2 text-[12.5px] text-fg-subtle">
              <Loader2 className="size-3.5 animate-spin" /> Loading…
            </div>
          )}

          <div>
            <Label htmlFor="m-code">
              Code <span className="text-danger">*</span>
            </Label>
            <Input
              id="m-code"
              value={values.code}
              onChange={(e) => update('code', e.target.value.toUpperCase())}
              autoFocus={!isEdit}
              placeholder="e.g. CA4850"
              className="nums-tabular tracking-wide"
              maxLength={45}
            />
          </div>

          <div>
            <Label htmlFor="m-type">
              Membership type <span className="text-danger">*</span>
            </Label>
            <Select
              id="m-type"
              value={values.membership_type_id}
              onChange={(e) => update('membership_type_id', e.target.value)}
              searchable={typeOptions.length > 8}
            >
              <option value="">Pick a type…</option>
              {typeOptions.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </Select>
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
