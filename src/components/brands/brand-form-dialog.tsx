import { useEffect, useState } from 'react';
import { Loader2, Tag } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import {
  useBrandEdit,
  useStoreBrand,
  useUpdateBrand,
} from '@/lib/brands-api';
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
 * Brand create/edit dialog. Backend only validates `name`; nothing else
 * needs to surface on this form.
 */
interface Props {
  brandId?: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function BrandFormDialog({ brandId, open, onOpenChange }: Props) {
  const isEdit = !!brandId;
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const editData = useBrandEdit(open && isEdit ? brandId : null);
  const storeMut = useStoreBrand();
  const updateMut = useUpdateBrand(brandId ?? 0);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (!isEdit) setName('');
  }, [open, isEdit]);

  useEffect(() => {
    if (!open || !isEdit) return;
    if (editData.data?.name) setName(editData.data.name);
  }, [open, isEdit, editData.data]);

  const busy = storeMut.isPending || updateMut.isPending;

  const onSubmit = async () => {
    setError(null);
    if (!name.trim()) return setError('Name is required.');
    try {
      if (isEdit && brandId) {
        await updateMut.mutateAsync({ name: name.trim() });
        toast.success('Brand updated.');
      } else {
        await storeMut.mutateAsync({ name: name.trim() });
        toast.success('Brand created.');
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
          icon={Tag}
          title={isEdit ? 'Edit brand' : 'New brand'}
          description={
            isEdit
              ? 'Rename this brand. Changes apply to every product currently linked to it.'
              : 'Add a brand that products in the catalog can be tagged with.'
          }
        />

        <div className="px-5 py-4 space-y-3">
          {isEdit && editData.isLoading && (
            <div className="flex items-center gap-2 text-[12.5px] text-fg-subtle">
              <Loader2 className="size-3.5 animate-spin" /> Loading…
            </div>
          )}

          <div>
            <Label htmlFor="brand-name">
              Name <span className="text-danger">*</span>
            </Label>
            <Input
              id="brand-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus={!isEdit}
              placeholder="e.g. Cutera"
              maxLength={255}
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
