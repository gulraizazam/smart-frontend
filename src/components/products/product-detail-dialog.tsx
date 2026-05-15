import { useState } from 'react';
import { Boxes, Layers, Loader2, PackageSearch } from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatTableDate } from '@/lib/format';
import {
  useProductBatches,
  useProductInventoryDetail,
  useProductStockDetail,
  type ProductBatchRow,
} from '@/lib/products-api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

/**
 * Combined Stock + Inventory detail dialog.
 *
 * - "Stock" tab → `/api/products/stock-detail/{id}` — the stock ledger
 *   (in/out movements over time).
 * - "Inventory" tab → `/api/products/inventory-detail/{id}` — current
 *   per-warehouse / per-centre stock levels.
 */
type Tab = 'inventory' | 'batches' | 'stock';

interface Props {
  productId: number | null;
  productName?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ProductDetailDialog({ productId, productName, open, onOpenChange }: Props) {
  const [tab, setTab] = useState<Tab>('inventory');
  const inventory = useProductInventoryDetail(open && tab === 'inventory' ? productId : null);
  const batches = useProductBatches(open && tab === 'batches' ? productId : null);
  const stock = useProductStockDetail(open && tab === 'stock' ? productId : null);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onOpenChange(false)}>
      <DialogContent className="max-w-3xl p-0 overflow-hidden">
        <DialogHero
          icon={Boxes}
          title="Stock & inventory"
          description={productName ? `Current state of “${productName}”.` : 'Current state of this product.'}
        />

        <div className="border-b border-hairline px-5">
          <nav role="tablist" className="flex">
            <TabButton active={tab === 'inventory'} onClick={() => setTab('inventory')}>
              Inventory by location
            </TabButton>
            <TabButton active={tab === 'batches'} onClick={() => setTab('batches')}>
              FIFO batches
            </TabButton>
            <TabButton active={tab === 'stock'} onClick={() => setTab('stock')}>
              Stock movements
            </TabButton>
          </nav>
        </div>

        <div className="max-h-[60vh] overflow-y-auto px-5 py-4">
          {tab === 'inventory' && (
            <InventoryPanel
              isLoading={inventory.isLoading}
              rows={inventory.data?.data ?? []}
            />
          )}
          {tab === 'batches' && (
            <BatchesPanel
              isLoading={batches.isLoading}
              rows={batches.data?.data ?? []}
            />
          )}
          {tab === 'stock' && (
            <StockPanel
              isLoading={stock.isLoading}
              rows={stock.data?.data ?? []}
            />
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        'relative px-3 py-2.5 text-[13px] font-medium transition-colors',
        active ? 'text-fg' : 'text-fg-muted hover:text-fg',
      )}
    >
      {children}
      {active && (
        <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-accent-cyan" />
      )}
    </button>
  );
}

function InventoryPanel({
  isLoading,
  rows,
}: {
  isLoading: boolean;
  rows: ReturnType<typeof useProductInventoryDetail>['data'] extends infer R
    ? R extends { data: infer D }
      ? D
      : never
    : never;
}) {
  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-[12.5px] text-fg-subtle">
        <Loader2 className="size-3.5 animate-spin" /> Loading…
      </div>
    );
  }
  if (!rows || rows.length === 0) {
    return (
      <EmptyState
        icon={PackageSearch}
        title="No inventory yet"
        message="Allocate this product to a centre or warehouse to start tracking stock."
      />
    );
  }
  return (
    <>
      <p className="mb-2 text-[11.5px] text-fg-subtle">
        Sale price here is what the centre charges customers — it's set when you allocate the product and is independent of stock additions. Adding stock only updates quantity.
      </p>
      <Table>
      <TableHeader>
        <TableRow className="border-b border-hairline">
          <TableHead className="h-9 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Location</TableHead>
          <TableHead className="h-9 w-[140px] text-end text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Quantity</TableHead>
          <TableHead className="h-9 w-[140px] text-end text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Sale price</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.id}>
            <TableCell className="py-2 text-[12.5px] text-fg">
              {row.centre?.name ?? row.warehouse?.name ?? `Inventory #${row.id}`}
              <div className="text-[11px] text-fg-subtle">
                {row.warehouse_id ? 'Warehouse' : row.location_id ? 'Centre' : '—'}
              </div>
            </TableCell>
            <TableCell className="py-2 text-end text-[12.5px] nums-tabular text-fg">
              {row.quantity}
            </TableCell>
            <TableCell className="py-2 text-end text-[12.5px] nums-tabular text-fg-muted">
              {row.sale_price ?? '—'}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
    </>
  );
}

function BatchesPanel({
  isLoading,
  rows,
}: {
  isLoading: boolean;
  rows: ProductBatchRow[];
}) {
  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-[12.5px] text-fg-subtle">
        <Loader2 className="size-3.5 animate-spin" /> Loading…
      </div>
    );
  }
  if (rows.length === 0) {
    return (
      <EmptyState
        icon={Layers}
        title="No open batches"
        message="Stock receipts at this product's locations will appear here. The oldest batch with units remaining is consumed first on each sale (FIFO)."
      />
    );
  }

  // Group rows by location for clearer reading. The first row within
  // each group is the next batch FIFO will draw from on the next sale.
  const groups: Array<{ key: string; label: string; rows: ProductBatchRow[] }> = [];
  const seen = new Map<string, number>();
  for (const row of rows) {
    const key = row.location_id !== null ? `loc-${row.location_id}` : `wh-${row.warehouse_id ?? 0}`;
    const idx = seen.get(key);
    if (idx === undefined) {
      seen.set(key, groups.length);
      groups.push({
        key,
        label: row.location_name ?? row.warehouse_name ?? 'Unspecified',
        rows: [row],
      });
    } else {
      groups[idx].rows.push(row);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-[11.5px] text-fg-subtle">
        Each row is one stock receipt at a location. Sales draw from the oldest batch first — the
        first row in each group is what will be consumed next.
      </p>
      {groups.map((g) => (
        <div key={g.key}>
          <div className="mb-1 text-[11.5px] font-semibold text-fg">{g.label}</div>
          <Table>
            <TableHeader>
              <TableRow className="border-b border-hairline">
                <TableHead className="h-9 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Received</TableHead>
                <TableHead className="h-9 w-[110px] text-end text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Received qty</TableHead>
                <TableHead className="h-9 w-[110px] text-end text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Remaining</TableHead>
                <TableHead className="h-9 w-[120px] text-end text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Sale price</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {g.rows.map((b, i) => (
                <TableRow key={b.batch_id}>
                  <TableCell className="py-2 text-[12.5px] text-fg">
                    {b.received_at ? formatTableDate(b.received_at).date : '—'}
                    {i === 0 && (
                      <span className="ml-2 inline-flex items-center rounded-full bg-accent-cyan/10 px-1.5 py-0.5 text-[10px] font-medium text-accent-cyan-hover ring-1 ring-inset ring-accent-cyan/20">
                        Next on sale
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="py-2 text-end text-[12.5px] nums-tabular text-fg-muted">
                    {b.received_quantity.toLocaleString()}
                  </TableCell>
                  <TableCell className="py-2 text-end text-[12.5px] nums-tabular text-fg">
                    {b.remaining_quantity.toLocaleString()}
                  </TableCell>
                  <TableCell className="py-2 text-end text-[12.5px] nums-tabular text-fg">
                    {b.sale_price.toLocaleString()}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ))}
    </div>
  );
}

function StockPanel({
  isLoading,
  rows,
}: {
  isLoading: boolean;
  rows: ReturnType<typeof useProductStockDetail>['data'] extends infer R
    ? R extends { data: infer D }
      ? D
      : never
    : never;
}) {
  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-[12.5px] text-fg-subtle">
        <Loader2 className="size-3.5 animate-spin" /> Loading…
      </div>
    );
  }
  if (!rows || rows.length === 0) {
    return (
      <EmptyState
        icon={PackageSearch}
        title="No stock movements"
        message="Receive stock or transfer between locations to see ledger entries here."
      />
    );
  }
  return (
    <Table>
      <TableHeader>
        <TableRow className="border-b border-hairline">
          <TableHead className="h-9 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">When</TableHead>
          <TableHead className="h-9 w-[100px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Type</TableHead>
          <TableHead className="h-9 w-[140px] text-end text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Quantity</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => {
          const ts = formatTableDate(row.created_at);
          return (
            <TableRow key={row.id}>
              <TableCell className="py-2 text-[12.5px] text-fg-muted">
                {ts.date === '—' ? (
                  '—'
                ) : (
                  <div className="flex flex-col leading-tight">
                    <span className="text-fg">{ts.date}</span>
                    {ts.time && <span className="text-[11.5px] text-fg-subtle nums-tabular">{ts.time}</span>}
                  </div>
                )}
              </TableCell>
              <TableCell className="py-2 text-[12.5px]">
                <span
                  className={
                    row.stock_type === 'in'
                      ? 'inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-[11.5px] font-medium text-success'
                      : 'inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-[11.5px] font-medium text-warning'
                  }
                >
                  {row.stock_type ?? '—'}
                </span>
              </TableCell>
              <TableCell className="py-2 text-end text-[12.5px] nums-tabular text-fg">
                {row.quantity}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function EmptyState({
  icon: Icon,
  title,
  message,
}: {
  icon: typeof PackageSearch;
  title: string;
  message: string;
}) {
  return (
    <div className="rounded-lg border border-dashed border-hairline px-4 py-10 text-center">
      <Icon className="mx-auto size-5 text-fg-subtle" />
      <div className="mt-2 text-[13px] font-medium text-fg">{title}</div>
      <div className="mt-1 text-[12px] text-fg-muted">{message}</div>
    </div>
  );
}
