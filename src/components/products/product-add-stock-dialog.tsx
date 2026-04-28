import { useEffect, useMemo, useState } from 'react';
import { Loader2, PackagePlus } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import {
  useAddProductStock,
  useProductCreateData,
  useProductInventoryDetail,
  type AddStockPayload,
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
 * Add stock dialog.
 *
 * Folds the old "Allocate to centre" flow in: pick any centre and the
 * backend either tops up the existing inventory row or creates one on the
 * fly. The first time a centre receives this product, the dialog also
 * collects the customer-facing sale price; subsequent receipts at the
 * same centre skip that field — sale price is per-location, not per-batch.
 */
interface Props {
  productId: number | null;
  productName?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ProductAddStockDialog({ productId, productName, open, onOpenChange }: Props) {
  const [centreId, setCentreId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [salePrice, setSalePrice] = useState('');
  const [error, setError] = useState<string | null>(null);

  const inventory = useProductInventoryDetail(open ? productId : null);
  const createData = useProductCreateData(open);
  const addStockMut = useAddProductStock(productId ?? 0);

  useEffect(() => {
    if (!open) {
      setCentreId('');
      setQuantity('');
      setSalePrice('');
      setError(null);
    }
  }, [open]);

  const inventoryRows = inventory.data?.data ?? [];

  // Map centre_id → existing inventory row, so the dialog can decide
  // whether the chosen centre already has stock (top-up flow) or needs
  // first-time allocation (capture sale price).
  const inventoryByCentre = useMemo(() => {
    const map = new Map<number, (typeof inventoryRows)[number]>();
    inventoryRows.forEach((row) => {
      if (row.location_id != null) map.set(Number(row.location_id), row);
    });
    return map;
  }, [inventoryRows]);

  const centreOptions = useMemo(() => {
    const dict = createData.data?.centres ?? {};
    return Object.entries(dict).map(([id, name]) => ({ id: Number(id), name }));
  }, [createData.data]);

  const chosenInventory = centreId ? inventoryByCentre.get(Number(centreId)) ?? null : null;
  const isFirstAllocation = centreId !== '' && !chosenInventory;

  // Pre-fill Sale price with the centre's current value whenever the
  // operator picks a centre that already carries inventory; clear it back
  // to the user's input when they switch to a new centre.
  useEffect(() => {
    if (chosenInventory && chosenInventory.sale_price != null) {
      setSalePrice(String(chosenInventory.sale_price));
    } else if (isFirstAllocation) {
      setSalePrice('');
    }
  }, [chosenInventory, isFirstAllocation]);

  const onSubmit = async () => {
    setError(null);
    if (!productId) return;
    if (!centreId) return setError('Pick a centre.');
    const q = Number(quantity);
    if (!Number.isFinite(q) || q <= 0) return setError('Quantity must be greater than 0.');
    const sp = Number(salePrice);
    if (!Number.isFinite(sp) || sp <= 0) return setError('Sale price must be greater than 0.');

    // Purchase price isn't captured here. The product_details ledger row
    // still gets written by the backend's createRecord chain (so the
    // batch is tracked), but with 0 cost — the operator can fill it in
    // later via vendor transactions if needed.
    const payload: AddStockPayload = {
      centre_id: Number(centreId),
      quantity: q,
      purchase_price: 0,
      total_purchase_price: 0,
      sale_price: sp,
    };

    try {
      await addStockMut.mutateAsync(payload);
      toast.success(isFirstAllocation ? 'Stock added and centre allocated.' : 'Stock added.');
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !addStockMut.isPending && onOpenChange(false)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={PackagePlus}
          title="Add stock"
          description={productName ? `Receive new stock for “${productName}”.` : 'Receive new stock for this product.'}
        />

        <div className="px-5 py-4 space-y-3">
          {(inventory.isLoading || createData.isLoading) && (
            <div className="flex items-center gap-2 text-[12.5px] text-fg-subtle">
              <Loader2 className="size-3.5 animate-spin" /> Loading…
            </div>
          )}

          <div>
            <Label htmlFor="as-centre">
              Centre <span className="text-danger">*</span>
            </Label>
            <Select
              id="as-centre"
              value={centreId}
              onChange={(e) => setCentreId(e.target.value)}
              searchable={centreOptions.length > 8}
            >
              <option value="">Pick a centre…</option>
              {centreOptions.map((c) => {
                const existing = inventoryByCentre.get(c.id);
                return (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {existing ? ` — current qty: ${existing.quantity}` : ' — new'}
                  </option>
                );
              })}
            </Select>
            {chosenInventory && (
              <p className="mt-1 text-[11.5px] text-fg-subtle">
                Topping up existing stock at this centre.
              </p>
            )}
            {isFirstAllocation && (
              <p className="mt-1 text-[11.5px] text-fg-subtle">
                First receipt for this centre — sets up the centre's allocation along with the receipt.
              </p>
            )}
          </div>

          <div>
            <Label htmlFor="as-qty">
              Quantity <span className="text-danger">*</span>
            </Label>
            <Input
              id="as-qty"
              type="number"
              min="0"
              step="1"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
          </div>

          <div>
            <Label htmlFor="as-sp">
              Sale price <span className="text-danger">*</span>
            </Label>
            <Input
              id="as-sp"
              type="number"
              step="0.01"
              min="0"
              value={salePrice}
              onChange={(e) => setSalePrice(e.target.value)}
            />
            <p className="mt-1 text-[11.5px] text-fg-subtle">
              What the centre charges customers for one unit. {chosenInventory ? 'Update this if the price has changed since the last receipt.' : ''}
            </p>
          </div>

          {error && (
            <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              {error}
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={addStockMut.isPending}>
            Cancel
          </Button>
          <Button size="sm" onClick={onSubmit} disabled={addStockMut.isPending}>
            {addStockMut.isPending && <Loader2 className="size-3.5 animate-spin" />}
            {isFirstAllocation ? 'Add stock & allocate' : 'Add stock'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
