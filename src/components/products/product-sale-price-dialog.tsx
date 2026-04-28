import { useEffect, useState } from 'react';
import { DollarSign, Loader2 } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import {
  useProductSalePrice,
  useUpdateProductSalePrice,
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

/**
 * Sale price dialog. Backend rejects sale_price < purchase_price and
 * blocks the change for in-house products entirely; we surface those
 * messages verbatim.
 */
interface Props {
  productId: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ProductSalePriceDialog({ productId, open, onOpenChange }: Props) {
  const [price, setPrice] = useState('');
  const [error, setError] = useState<string | null>(null);

  const data = useProductSalePrice(open ? productId : null);
  const updateMut = useUpdateProductSalePrice(productId ?? 0);

  useEffect(() => {
    if (!open) {
      setPrice('');
      setError(null);
      return;
    }
    if (data.data?.sale_price != null) setPrice(String(data.data.sale_price));
  }, [open, data.data]);

  const onSubmit = async () => {
    setError(null);
    if (!productId) return;
    const n = Number(price);
    if (!Number.isFinite(n) || n < 0) return setError('Sale price must be a non-negative number.');
    try {
      await updateMut.mutateAsync(n);
      toast.success('Sale price updated.');
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  const purchasePrice = data.data && 'purchase_price' in data.data
    ? (data.data as { purchase_price?: number | string | null }).purchase_price
    : null;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !updateMut.isPending && onOpenChange(false)}>
      <DialogContent className="max-w-sm p-0 overflow-hidden">
        <DialogHero
          icon={DollarSign}
          title="Update sale price"
          description={data.data?.name ? `Set the sale price for “${data.data.name}”.` : 'Set the sale price for this product.'}
        />

        <div className="px-5 py-4 space-y-3">
          {data.isLoading && (
            <div className="flex items-center gap-2 text-[12.5px] text-fg-subtle">
              <Loader2 className="size-3.5 animate-spin" /> Loading…
            </div>
          )}

          {purchasePrice != null && purchasePrice !== '' && (
            <div className="rounded-lg bg-surface/50 px-3 py-2 text-[12.5px] text-fg-muted">
              Purchase price: <span className="font-medium text-fg nums-tabular">{purchasePrice}</span>
              <div className="text-[11.5px] text-fg-subtle">Sale price must be at least this much.</div>
            </div>
          )}

          <div>
            <Label htmlFor="p-sp">
              Sale price <span className="text-danger">*</span>
            </Label>
            <Input
              id="p-sp"
              type="number"
              step="0.01"
              min="0"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              autoFocus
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
          <Button size="sm" onClick={onSubmit} disabled={updateMut.isPending}>
            {updateMut.isPending && <Loader2 className="size-3.5 animate-spin" />}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
