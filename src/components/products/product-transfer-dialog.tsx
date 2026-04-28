import { useEffect, useMemo, useState } from 'react';
import { ArrowRightLeft, Loader2 } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import {
  useProductInventoryDetail,
  useTransferProduct,
  useTransferProductData,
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
 * Transfer stock between locations. Operator picks a source inventory row,
 * a destination type (Centre or Warehouse), the destination, and a
 * quantity. Backend deducts from source, adds to (or creates) destination.
 *
 * The source picker is keyed on inventory_id so the rest of the form can
 * pre-fill the source location/warehouse + product_id from the
 * `transferProductGetData` payload.
 */
interface Props {
  productId: number | null;
  productName?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ProductTransferDialog({ productId, productName, open, onOpenChange }: Props) {
  const [sourceInventoryId, setSourceInventoryId] = useState<number | null>(null);
  const [destType, setDestType] = useState<'in_branch' | 'in_warehouse'>('in_branch');
  const [toLocationId, setToLocationId] = useState('');
  const [toWarehouseId, setToWarehouseId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [error, setError] = useState<string | null>(null);

  const inventory = useProductInventoryDetail(open ? productId : null);
  const sourceData = useTransferProductData(open ? sourceInventoryId : null);
  const transferMut = useTransferProduct();

  useEffect(() => {
    if (!open) {
      setSourceInventoryId(null);
      setDestType('in_branch');
      setToLocationId('');
      setToWarehouseId('');
      setQuantity('');
      setError(null);
    }
  }, [open]);

  const inventoryRows = inventory.data?.data ?? [];
  const sourceRow = useMemo(
    () => inventoryRows.find((r) => r.id === sourceInventoryId),
    [inventoryRows, sourceInventoryId],
  );

  const centreOptions = useMemo(() => {
    const dict = sourceData.data?.centres ?? {};
    return Object.entries(dict).map(([id, name]) => ({ id: Number(id), name }));
  }, [sourceData.data]);

  const warehouseOptions = useMemo(() => {
    const dict = sourceData.data?.warehouse ?? {};
    return Object.entries(dict).map(([id, name]) => ({ id: Number(id), name }));
  }, [sourceData.data]);

  const onSubmit = async () => {
    setError(null);
    if (!productId || !sourceRow) return setError('Pick a source.');
    const q = Number(quantity);
    if (!Number.isFinite(q) || q <= 0) return setError('Quantity must be greater than 0.');
    if (q > Number(sourceRow.quantity)) return setError('Quantity exceeds source stock.');

    if (destType === 'in_warehouse' && !toWarehouseId) return setError('Pick a destination warehouse.');
    if (destType === 'in_branch' && !toLocationId) return setError('Pick a destination centre.');

    try {
      await transferMut.mutateAsync({
        product_id: productId,
        quantity: q,
        product_type_option_to: destType,
        from_warehouse_id: sourceRow.warehouse_id ?? null,
        from_location_id: sourceRow.location_id ?? null,
        to_warehouse_id: destType === 'in_warehouse' ? Number(toWarehouseId) : null,
        to_location_id: destType === 'in_branch' ? Number(toLocationId) : null,
      });
      toast.success('Transfer recorded.');
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  const sourceLabel = (id: number, row: typeof inventoryRows[number]) => {
    const name = row.centre?.name ?? row.warehouse?.name ?? `Inventory #${id}`;
    return `${name} — qty ${row.quantity}`;
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !transferMut.isPending && onOpenChange(false)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={ArrowRightLeft}
          title="Transfer stock"
          description={productName ? `Move stock of “${productName}” between locations.` : 'Move product stock between locations.'}
        />

        <div className="px-5 py-4 space-y-3">
          {(inventory.isLoading || (sourceInventoryId && sourceData.isLoading)) && (
            <div className="flex items-center gap-2 text-[12.5px] text-fg-subtle">
              <Loader2 className="size-3.5 animate-spin" /> Loading…
            </div>
          )}

          {!inventory.isLoading && inventoryRows.length === 0 && (
            <div className="rounded-lg bg-warning-soft px-3 py-2 text-[12.5px] text-warning ring-1 ring-inset ring-warning/30">
              No source inventory exists for this product yet.
            </div>
          )}

          <div>
            <Label htmlFor="tr-src">
              From <span className="text-danger">*</span>
            </Label>
            <Select
              id="tr-src"
              value={sourceInventoryId ? String(sourceInventoryId) : ''}
              onChange={(e) => setSourceInventoryId(e.target.value ? Number(e.target.value) : null)}
              disabled={inventoryRows.length === 0}
            >
              <option value="">Pick a source…</option>
              {inventoryRows.map((row) => (
                <option key={row.id} value={row.id}>
                  {sourceLabel(row.id, row)}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <Label>Destination type</Label>
            <div className="mt-1 inline-flex rounded-lg bg-elevated p-1 ring-1 ring-inset ring-hairline">
              <button
                type="button"
                onClick={() => setDestType('in_branch')}
                className={
                  destType === 'in_branch'
                    ? 'rounded-md bg-surface px-3 py-1 text-[12.5px] font-medium text-fg shadow-sm ring-1 ring-inset ring-hairline'
                    : 'rounded-md px-3 py-1 text-[12.5px] text-fg-muted hover:text-fg'
                }
              >
                Centre
              </button>
              <button
                type="button"
                onClick={() => setDestType('in_warehouse')}
                className={
                  destType === 'in_warehouse'
                    ? 'rounded-md bg-surface px-3 py-1 text-[12.5px] font-medium text-fg shadow-sm ring-1 ring-inset ring-hairline'
                    : 'rounded-md px-3 py-1 text-[12.5px] text-fg-muted hover:text-fg'
                }
              >
                Warehouse
              </button>
            </div>
          </div>

          {destType === 'in_branch' ? (
            <div>
              <Label htmlFor="tr-loc">
                To centre <span className="text-danger">*</span>
              </Label>
              <Select
                id="tr-loc"
                value={toLocationId}
                onChange={(e) => setToLocationId(e.target.value)}
                searchable={centreOptions.length > 8}
              >
                <option value="">Pick…</option>
                {centreOptions.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </Select>
            </div>
          ) : (
            <div>
              <Label htmlFor="tr-wh">
                To warehouse <span className="text-danger">*</span>
              </Label>
              <Select
                id="tr-wh"
                value={toWarehouseId}
                onChange={(e) => setToWarehouseId(e.target.value)}
                searchable={warehouseOptions.length > 8}
              >
                <option value="">Pick…</option>
                {warehouseOptions.map((w) => (
                  <option key={w.id} value={w.id}>{w.name}</option>
                ))}
              </Select>
            </div>
          )}

          <div>
            <Label htmlFor="tr-qty">
              Quantity <span className="text-danger">*</span>
            </Label>
            <Input
              id="tr-qty"
              type="number"
              min="0"
              step="1"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
            {sourceRow && (
              <p className="mt-1 text-[11.5px] text-fg-subtle">
                Source has <span className="font-medium text-fg">{sourceRow.quantity}</span> units available.
              </p>
            )}
          </div>

          {error && (
            <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              {error}
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={transferMut.isPending}>
            Cancel
          </Button>
          <Button size="sm" onClick={onSubmit} disabled={transferMut.isPending || !sourceInventoryId}>
            {transferMut.isPending && <Loader2 className="size-3.5 animate-spin" />}
            Transfer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
