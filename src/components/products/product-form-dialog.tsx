import { useEffect, useMemo, useState } from 'react';
import { Loader2, Package } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import {
  useProductCreateData,
  useProductEdit,
  useStoreProduct,
  useUpdateProduct,
  type ProductStorePayload,
} from '@/lib/products-api';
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
 * Product create/edit dialog. Backend validates `name`, `brand_id`, and
 * unique `sku`. Sale price is set per-location when the product is
 * allocated to a centre and isn't part of this form. Stock state lives
 * in the dedicated stock + inventory dialogs.
 */
interface Props {
  productId?: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface FormValues {
  name: string;
  sku: string;
  brand_id: string;
}

const EMPTY: FormValues = { name: '', sku: '', brand_id: '' };

export function ProductFormDialog({ productId, open, onOpenChange }: Props) {
  const isEdit = !!productId;
  const [values, setValues] = useState<FormValues>(EMPTY);
  const [error, setError] = useState<string | null>(null);

  const createData = useProductCreateData(open);
  const editData = useProductEdit(open && isEdit ? productId : null);
  const storeMut = useStoreProduct();
  const updateMut = useUpdateProduct(productId ?? 0);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (!isEdit) setValues(EMPTY);
  }, [open, isEdit]);

  useEffect(() => {
    if (!open || !isEdit) return;
    const p = editData.data?.product;
    if (!p) return;
    setValues({
      name: p.name ?? '',
      sku: p.sku ?? '',
      brand_id: p.brand_id != null ? String(p.brand_id) : '',
    });
  }, [open, isEdit, editData.data]);

  const update = <K extends keyof FormValues>(key: K, val: FormValues[K]) =>
    setValues((cur) => ({ ...cur, [key]: val }));

  const brandOptions = useMemo(() => {
    const dict = createData.data?.brands ?? {};
    return Object.entries(dict).map(([id, name]) => ({ id: Number(id), name }));
  }, [createData.data]);

  const busy = storeMut.isPending || updateMut.isPending;

  const onSubmit = async () => {
    setError(null);
    if (!values.name.trim()) return setError('Name is required.');
    if (!values.sku.trim()) return setError('SKU is required.');
    if (!values.brand_id) return setError('Pick a brand.');

    const payload: ProductStorePayload = {
      name: values.name.trim(),
      sku: values.sku.trim(),
      brand_id: Number(values.brand_id),
    };

    try {
      if (isEdit && productId) {
        await updateMut.mutateAsync(payload);
        toast.success('Product updated.');
      } else {
        await storeMut.mutateAsync(payload);
        toast.success('Product created.');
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
          icon={Package}
          title={isEdit ? 'Edit product' : 'New product'}
          description={
            isEdit
              ? 'Update product details. Stock, sale price, and allocations have their own actions on the product row.'
              : 'Add a product to the inventory catalog. Allocate it to a centre or warehouse afterwards.'
          }
        />

        <div className="px-5 py-4 space-y-3 max-h-[65vh] overflow-y-auto">
          {((isEdit && editData.isLoading) || createData.isLoading) && (
            <div className="flex items-center gap-2 text-[12.5px] text-fg-subtle">
              <Loader2 className="size-3.5 animate-spin" /> Loading…
            </div>
          )}

          <div>
            <Label htmlFor="p-name">
              Name <span className="text-danger">*</span>
            </Label>
            <Input
              id="p-name"
              value={values.name}
              onChange={(e) => update('name', e.target.value)}
              autoFocus={!isEdit}
              maxLength={255}
              placeholder="e.g. Hyaluronic Acid Filler 1ml"
            />
          </div>

          <div>
            <Label htmlFor="p-sku">
              SKU <span className="text-danger">*</span>
            </Label>
            <Input
              id="p-sku"
              value={values.sku}
              onChange={(e) => update('sku', e.target.value.toUpperCase())}
              className="nums-tabular tracking-wide"
              placeholder="e.g. HA-1ML-001"
            />
          </div>

          <div>
            <Label htmlFor="p-brand">
              Brand <span className="text-danger">*</span>
            </Label>
            <Select
              id="p-brand"
              value={values.brand_id}
              onChange={(e) => update('brand_id', e.target.value)}
              searchable={brandOptions.length > 8}
            >
              <option value="">Pick a brand…</option>
              {brandOptions.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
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
