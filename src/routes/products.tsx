import { useEffect, useMemo, useState } from 'react';
import {
  Boxes,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Package,
  PackagePlus,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import { FilterPill, ComboPicker, RadioPicker } from '@/components/filters/filter-pill';
import { DateRangePicker, formatDateRangeLabel } from '@/components/filters/date-range-picker';
import { PresetChip } from '@/components/ui/preset-chip';
import { todayISO, toLocalISO } from '@/lib/date';
import { ListPageHeader } from '@/components/ui/list-page-header';
import { ListSearchInput } from '@/components/ui/list-search-input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import {
  useDeleteProduct,
  useProductsDatatable,
  useToggleProductStatus,
  type ProductRow,
} from '@/lib/products-api';
import { ProductFormDialog } from '@/components/products/product-form-dialog';
import { ProductAddStockDialog } from '@/components/products/product-add-stock-dialog';
import { ProductDetailDialog } from '@/components/products/product-detail-dialog';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

const STATUS_OPTIONS = [
  { id: '1', name: 'Active' },
  { id: '0', name: 'Inactive' },
];

/**
 * Products — inventory catalog page.
 *
 * Per-row icon strip carries the full inventory toolkit: stock/inventory
 * details, allocate-to-centre, add stock, transfer between locations,
 * sale price, edit, status toggle, delete. The page hooks into the
 * existing brand catalog so the brand filter pill resolves names.
 */
export default function ProductsPage() {
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [brandFilter, setBrandFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [createdFrom, setCreatedFrom] = useState<string>('');
  const [createdTo, setCreatedTo] = useState<string>('');

  // Dialog state
  const [addOpen, setAddOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [statusTarget, setStatusTarget] = useState<ProductRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProductRow | null>(null);
  const [addStockFor, setAddStockFor] = useState<ProductRow | null>(null);
  const [detailFor, setDetailFor] = useState<ProductRow | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, brandFilter, statusFilter, createdFrom, createdTo, perPage]);

  // Backend's `created_at` filter expects a single string in the legacy
  // "YYYY-MM-DD - YYYY-MM-DD" shape (single space + dash + space). Build it
  // here so the hook stays untyped against the picker.
  const createdAtRange = createdFrom || createdTo
    ? `${createdFrom || createdTo} - ${createdTo || createdFrom}`
    : undefined;

  const list = useProductsDatatable({
    page,
    perpage: perPage,
    name: debouncedSearch || undefined,
    brand_id: brandFilter ? Number(brandFilter) : undefined,
    status: statusFilter || undefined,
    created_at: createdAtRange,
  });

  const toggleStatus = useToggleProductStatus();
  const deleteRow = useDeleteProduct();

  const rows = list.data?.data ?? [];
  const total = list.data?.meta?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const perms = list.data?.permissions ?? {};
  const filterValues = list.data?.filter_values ?? {};

  const brandOptions = useMemo(
    () => Object.entries(filterValues.brands ?? {}).map(([id, name]) => ({ id, name: String(name) })),
    [filterValues.brands],
  );

  const hasFilters = !!(debouncedSearch || brandFilter || statusFilter || createdFrom || createdTo);

  const clearFilters = () => {
    setSearchInput('');
    setBrandFilter('');
    setStatusFilter('');
    setCreatedFrom('');
    setCreatedTo('');
  };

  /* ───────── Quick-filter presets ─────────
     Each chip is pure derived state — toggling flips the underlying
     filter, and a manual change auto-deactivates the chip because the
     state no longer matches what the chip would have set. Same pattern
     as orders / treatments / plans. */
  const today = useMemo(() => todayISO(), []);
  const weekStart = useMemo(() => {
    const d = new Date();
    const offset = (d.getDay() + 6) % 7; // ISO-week-ish: roll back to Monday in local tz
    d.setDate(d.getDate() - offset);
    return toLocalISO(d);
  }, []);
  const monthStart = useMemo(() => {
    const d = new Date();
    d.setDate(1);
    return toLocalISO(d);
  }, []);

  const presetActive = statusFilter === '1';
  const presetInactive = statusFilter === '0';
  const presetThisWeek = createdFrom === weekStart && createdTo === today;
  const presetThisMonth = createdFrom === monthStart && createdTo === today;

  const togglePresetActive = () => setStatusFilter(presetActive ? '' : '1');
  const togglePresetInactive = () => setStatusFilter(presetInactive ? '' : '0');
  const togglePresetThisWeek = () => {
    if (presetThisWeek) {
      setCreatedFrom('');
      setCreatedTo('');
    } else {
      setCreatedFrom(weekStart);
      setCreatedTo(today);
    }
  };
  const togglePresetThisMonth = () => {
    if (presetThisMonth) {
      setCreatedFrom('');
      setCreatedTo('');
    } else {
      setCreatedFrom(monthStart);
      setCreatedTo(today);
    }
  };

  const onConfirmStatus = async () => {
    if (!statusTarget) return;
    const next: 0 | 1 = isActive(statusTarget) ? 0 : 1;
    try {
      await toggleStatus.mutateAsync({ id: statusTarget.id, status: next });
      toast.success(next === 1 ? 'Product activated.' : 'Product deactivated.');
      setStatusTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  const onConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteRow.mutateAsync(deleteTarget.id);
      toast.success('Product removed.');
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader
        title="Products"
        total={total}
        actions={
          perms.create !== false && (
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="size-3.5" />
              <span className="hidden xs:inline">Add product</span>
              <span className="xs:hidden">Add</span>
            </Button>
          )
        }
      />

      <div className="flex flex-wrap items-center gap-1.5">
        <ListSearchInput
          value={searchInput}
          onChange={setSearchInput}
          placeholder="Search by name…"
          ariaLabel="Search products"
        />
        <FilterPill
          icon={Tag}
          label="Brand"
          value={brandOptions.find((o) => o.id === brandFilter)?.name}
          onClear={() => setBrandFilter('')}
          popover={
            <ComboPicker
              title="Brand"
              options={brandOptions}
              value={brandFilter}
              onChange={setBrandFilter}
            />
          }
        />
        <FilterPill
          icon={CalendarPlus}
          label="Created at"
          value={formatDateRangeLabel(createdFrom, createdTo)}
          onClear={() => {
            setCreatedFrom('');
            setCreatedTo('');
          }}
          popoverWidth="w-[300px]"
          popover={
            <DateRangePicker
              from={createdFrom}
              to={createdTo}
              presets={['today', 'yesterday', 'last7days', 'thisweek', 'thismonth', 'lastmonth']}
              onChange={(from, to) => {
                setCreatedFrom(from);
                setCreatedTo(to);
              }}
            />
          }
        />
        <FilterPill
          icon={Tag}
          label="Status"
          value={STATUS_OPTIONS.find((o) => o.id === statusFilter)?.name}
          onClear={() => setStatusFilter('')}
          popover={
            <RadioPicker
              title="Status"
              options={STATUS_OPTIONS}
              value={statusFilter}
              onChange={setStatusFilter}
            />
          }
        />
        {hasFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[12.5px] font-medium text-fg-muted transition-colors hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          >
            <X className="size-3.5" /> Clear
          </button>
        )}
      </div>

      {/* Quick-filter preset chips — common scans operators would
          otherwise rebuild manually. Pure derived state on the existing
          status + created_at filters. */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-fg-subtle">
          Quick filters
        </span>
        <PresetChip
          label="Active"
          active={presetActive}
          onToggle={togglePresetActive}
          tone="emerald"
          title="Only active products"
        />
        <PresetChip
          label="Inactive"
          active={presetInactive}
          onToggle={togglePresetInactive}
          tone="rose"
          title="Only inactive products"
        />
        <PresetChip
          label="Added this week"
          active={presetThisWeek}
          onToggle={togglePresetThisWeek}
          tone="slate"
          title="Products created since Monday"
        />
        <PresetChip
          label="Added this month"
          active={presetThisMonth}
          onToggle={togglePresetThisMonth}
          tone="amber"
          title="Products created this calendar month"
        />
      </div>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="h-10 pl-4 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Name
              </TableHead>
              <TableHead className="hidden h-10 w-[160px] md:table-cell text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                SKU
              </TableHead>
              <TableHead className="hidden h-10 w-[160px] lg:table-cell text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Brand
              </TableHead>
              <TableHead className="hidden h-10 w-[120px] md:table-cell text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Type
              </TableHead>
              <TableHead className="h-10 w-[110px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Status
              </TableHead>
              <TableHead className="h-10 pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading && Array.from({ length: 6 }).map((_, i) => (
              <TableRow key={`sk-${i}`}>
                <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-full max-w-[260px]" /></TableCell>
                <TableCell className="hidden py-2.5 md:table-cell"><Skeleton className="h-4 w-24" /></TableCell>
                <TableCell className="hidden py-2.5 lg:table-cell"><Skeleton className="h-4 w-24" /></TableCell>
                <TableCell className="hidden py-2.5 md:table-cell"><Skeleton className="h-4 w-20" /></TableCell>
                <TableCell className="py-2.5"><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
                <TableCell />
              </TableRow>
            ))}
            {!list.isLoading && rows.map((row) => {
              const active = isActive(row);
              return (
                <TableRow key={row.id} className="transition-colors hover:bg-surface/40">
                  <TableCell className="py-2.5 pl-4 text-[13px] font-medium text-fg">
                    {perms.edit !== false ? (
                      <button
                        type="button"
                        onClick={() => setEditId(row.id)}
                        className="block max-w-full cursor-pointer rounded-sm text-left text-[13px] font-medium text-fg hover:text-accent-cyan-hover focus-visible:text-accent-cyan-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                        title={`Edit ${row.name}`}
                      >
                        <span className="line-clamp-2">{row.name}</span>
                      </button>
                    ) : (
                      <span className="line-clamp-2">{row.name}</span>
                    )}
                  </TableCell>
                  <TableCell className="hidden py-2.5 md:table-cell">
                    <span className="font-mono text-[12px] text-fg-muted tracking-wide">{row.sku}</span>
                  </TableCell>
                  <TableCell className="hidden py-2.5 text-[12.5px] text-fg-muted lg:table-cell">
                    {row.brand_id || '—'}
                  </TableCell>
                  <TableCell className="hidden py-2.5 text-[12.5px] text-fg-muted md:table-cell">
                    {row.product_type || '—'}
                  </TableCell>
                  <TableCell className="py-2.5">
                    {active ? <Badge variant="success" dot>Active</Badge> : <Badge variant="neutral">Inactive</Badge>}
                  </TableCell>
                  <TableCell className="py-2.5 pr-3 text-end">
                    <div className="flex items-center justify-end gap-0.5">
                      {perms.stock_detail !== false && (
                        <RowIconAction
                          icon={Boxes}
                          label="Stock & inventory"
                          onClick={() => setDetailFor(row)}
                        />
                      )}
                      {perms.add_stock !== false && (
                        <RowIconAction
                          icon={PackagePlus}
                          label="Add stock"
                          onClick={() => setAddStockFor(row)}
                        />
                      )}
                      {perms.edit !== false && (
                        <RowIconAction
                          icon={Pencil}
                          label="Edit"
                          onClick={() => setEditId(row.id)}
                        />
                      )}
                      {perms.active !== false && (
                        <RowIconAction
                          icon={active ? PowerOff : Power}
                          label={active ? 'Deactivate' : 'Activate'}
                          onClick={() => setStatusTarget(row)}
                        />
                      )}
                      {perms.delete !== false && (
                        <RowIconAction
                          icon={Trash2}
                          label="Delete"
                          destructive
                          onClick={() => setDeleteTarget(row)}
                        />
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
            {!list.isLoading && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="py-10 text-center">
                  <div className="mx-auto flex max-w-md flex-col items-center justify-center text-center">
                    <Package className="size-5 text-fg-subtle" />
                    <div className="mt-2 text-[13px] font-medium text-fg">
                      {hasFilters ? 'No products match your filters.' : 'No products yet.'}
                    </div>
                    <div className="mt-1 text-[12px] text-fg-muted">
                      {hasFilters ? 'Try clearing the filters.' : 'Create one with the Add product button.'}
                    </div>
                  </div>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>

      {totalPages > 1 && (
        <div className="flex items-center justify-between gap-3 px-1">
          <div className="flex items-center gap-2 text-[12px] text-fg-muted nums-tabular">
            <span>{(page - 1) * perPage + 1}–{Math.min(page * perPage, total)} of {total.toLocaleString()}</span>
            <select
              value={perPage}
              onChange={(e) => setPerPage(Number(e.target.value))}
              className="h-7 rounded-md bg-elevated px-1.5 text-[12px] ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            >
              {PAGE_SIZE_OPTIONS.map((n) => <option key={n} value={n}>{n}/page</option>)}
            </select>
          </div>
          <div className="flex items-center gap-1">
            <Button variant="secondary" size="sm" disabled={page <= 1 || list.isFetching} onClick={() => setPage((p) => Math.max(1, p - 1))}>
              <ChevronLeft className="size-3.5" /> Prev
            </Button>
            <div className="px-2 text-[12px] text-fg-muted">
              Page <span className="font-medium text-fg">{page}</span> of {totalPages}
            </div>
            <Button variant="secondary" size="sm" disabled={page >= totalPages || list.isFetching} onClick={() => setPage((p) => p + 1)}>
              Next <ChevronRight className="size-3.5" />
            </Button>
          </div>
        </div>
      )}

      {/* Modals */}
      <ProductFormDialog open={addOpen} onOpenChange={setAddOpen} />
      <ProductFormDialog
        open={editId != null}
        onOpenChange={(o) => !o && setEditId(null)}
        productId={editId}
      />
      <ProductAddStockDialog
        productId={addStockFor?.id ?? null}
        productName={addStockFor?.name}
        open={!!addStockFor}
        onOpenChange={(o) => !o && setAddStockFor(null)}
      />
      <ProductDetailDialog
        productId={detailFor?.id ?? null}
        productName={detailFor?.name}
        open={!!detailFor}
        onOpenChange={(o) => !o && setDetailFor(null)}
      />

      {/* Status toggle confirm */}
      <Dialog open={!!statusTarget} onOpenChange={(o) => !o && !toggleStatus.isPending && setStatusTarget(null)}>
        <DialogContent className="max-w-sm p-0 overflow-hidden">
          <DialogHero
            icon={statusTarget && isActive(statusTarget) ? PowerOff : Power}
            tone={statusTarget && isActive(statusTarget) ? 'warning' : 'brand'}
            title={statusTarget && isActive(statusTarget) ? 'Deactivate product?' : 'Activate product?'}
            description={
              statusTarget
                ? isActive(statusTarget)
                  ? `“${statusTarget.name}” will be hidden from the inventory pickers. Existing stock and history are preserved.`
                  : `“${statusTarget.name}” will become available again in the inventory pickers.`
                : 'Confirm to continue.'
            }
          />
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button variant="secondary" size="sm" onClick={() => setStatusTarget(null)} disabled={toggleStatus.isPending}>
              Cancel
            </Button>
            <Button
              variant={statusTarget && isActive(statusTarget) ? 'secondary' : 'primary'}
              size="sm"
              onClick={onConfirmStatus}
              disabled={toggleStatus.isPending}
              className={statusTarget && isActive(statusTarget) ? 'text-danger' : undefined}
            >
              {toggleStatus.isPending && <Loader2 className="size-3.5 animate-spin" />}
              {statusTarget && isActive(statusTarget) ? 'Deactivate' : 'Activate'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirm */}
      <Dialog open={!!deleteTarget} onOpenChange={(o) => !o && !deleteRow.isPending && setDeleteTarget(null)}>
        <DialogContent className="max-w-sm p-0 overflow-hidden">
          <DialogHero
            icon={Trash2}
            tone="danger"
            title="Delete product?"
            description={
              deleteTarget
                ? `“${deleteTarget.name}” will be removed along with its stock and product-detail rows. The server blocks the delete if transfers or order details still reference this product.`
                : 'Confirm to delete.'
            }
          />
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button variant="secondary" size="sm" onClick={() => setDeleteTarget(null)} disabled={deleteRow.isPending}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={onConfirmDelete} disabled={deleteRow.isPending}>
              {deleteRow.isPending && <Loader2 className="size-3.5 animate-spin" />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>
  );
}

/**
 * `products` carries both a legacy `active` column and the modern `status`
 * column. Only `status` is updated by the toggle endpoint, so the badge
 * has to read from `status` first — falling back to `active` only when the
 * server omits `status` (e.g. older endpoints that haven't been migrated).
 */
function isActive(row: ProductRow): boolean {
  if (typeof row.status === 'boolean') return row.status;
  if (typeof row.status === 'number') return row.status === 1;
  if (typeof row.active === 'boolean') return row.active;
  if (typeof row.active === 'number') return row.active === 1;
  return false;
}

function RowIconAction({
  icon: Icon,
  label,
  onClick,
  destructive,
}: {
  icon: typeof Pencil;
  label: string;
  onClick: () => void;
  destructive?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        'inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors',
        'hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
        destructive ? 'hover:text-danger' : 'hover:text-fg',
      )}
    >
      <Icon className="size-3.5" />
    </button>
  );
}
