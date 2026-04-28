import { useEffect, useState } from 'react';
import { Building2, Loader2 } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import {
  useProductLocationAllocation,
  useSaveProductAllocation,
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
 * Allocate a product to a centre. Backend writes:
 *   - one Inventory row (product_id, location_id, quantity, sale_price, is_saleable=1)
 *   - one Stock row (product_id, location_id, quantity)
 *
 * The location dropdown comes from the existing locations widget tree
 * already shared by Discounts allocations.
 */
interface Props {
  productId: number | null;
  productName?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ProductAllocateDialog({ productId, productName, open, onOpenChange }: Props) {
  const [locationId, setLocationId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [salePrice, setSalePrice] = useState('');
  const [error, setError] = useState<string | null>(null);

  const data = useProductLocationAllocation(open ? productId : null);
  const saveMut = useSaveProductAllocation();

  useEffect(() => {
    if (!open) {
      setLocationId('');
      setQuantity('');
      setSalePrice('');
      setError(null);
      return;
    }
    if (data.data?.product?.sale_price != null && data.data.product.sale_price !== 'N/A') {
      setSalePrice(String(data.data.product.sale_price));
    }
  }, [open, data.data]);

  const tree = data.data?.location ?? {};

  const onSubmit = async () => {
    setError(null);
    if (!productId) return;
    if (!locationId) return setError('Pick a centre.');
    const q = Number(quantity);
    if (!Number.isFinite(q) || q <= 0) return setError('Quantity must be greater than 0.');
    const p = Number(salePrice);
    if (!Number.isFinite(p) || p <= 0) return setError('Sale price must be greater than 0.');

    try {
      await saveMut.mutateAsync({
        product_id: productId,
        location_id: Number(locationId),
        quantity: q,
        sale_price: p,
      });
      toast.success('Product allocated.');
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !saveMut.isPending && onOpenChange(false)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={Building2}
          title="Allocate to centre"
          description={productName ? `Make “${productName}” available for sale at a centre.` : 'Make this product available for sale at a centre.'}
        />

        <div className="px-5 py-4 space-y-3">
          {data.isLoading && (
            <div className="flex items-center gap-2 text-[12.5px] text-fg-subtle">
              <Loader2 className="size-3.5 animate-spin" /> Loading…
            </div>
          )}

          <div>
            <Label htmlFor="al-loc">
              Centre <span className="text-danger">*</span>
            </Label>
            <Select
              id="al-loc"
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
            >
              <option value="">Pick a centre…</option>
              {Object.values(tree).map((region) => (
                <optgroup key={region.id} label={region.optgroup}>
                  {Object.values(region.children).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name.replace(/&nbsp;/g, '').trim()}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="al-qty">
                Initial quantity <span className="text-danger">*</span>
              </Label>
              <Input
                id="al-qty"
                type="number"
                min="0"
                step="1"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="al-sp">
                Sale price <span className="text-danger">*</span>
              </Label>
              <Input
                id="al-sp"
                type="number"
                step="0.01"
                min="0"
                value={salePrice}
                onChange={(e) => setSalePrice(e.target.value)}
              />
            </div>
          </div>

          {error && (
            <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              {error}
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={saveMut.isPending}>
            Cancel
          </Button>
          <Button size="sm" onClick={onSubmit} disabled={saveMut.isPending}>
            {saveMut.isPending && <Loader2 className="size-3.5 animate-spin" />}
            Allocate
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
