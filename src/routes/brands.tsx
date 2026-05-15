import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Loader2,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { ComboPicker, FilterPill } from '@/components/filters/filter-pill';
import { ListPageHeader } from '@/components/ui/list-page-header';
import { ListSearchInput } from '@/components/ui/list-search-input';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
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
  useBrandsDatatable,
  useDeleteBrand,
  useToggleBrandStatus,
  type BrandRow,
} from '@/lib/brands-api';
import { BrandFormDialog } from '@/components/brands/brand-form-dialog';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

/**
 * Brands — first page of the inventory module.
 *
 * Backend exposes only a name filter; status is read-only from the row.
 * Delete is gracefully soft — the API deactivates the brand instead when
 * any product still references it.
 */
export default function BrandsPage() {
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  /** '' = all, '1' = active, '0' = inactive. String form matches the
   * ComboPicker value contract. */
  const [statusFilter, setStatusFilter] = useState<'' | '0' | '1'>('');
  const [addOpen, setAddOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [statusTarget, setStatusTarget] = useState<BrandRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BrandRow | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, statusFilter, perPage]);

  const list = useBrandsDatatable({
    page,
    perpage: perPage,
    search: debouncedSearch || undefined,
    status: statusFilter === '' ? undefined : (Number(statusFilter) as 0 | 1),
  });

  const toggleStatus = useToggleBrandStatus();
  const deleteRow = useDeleteBrand();

  const rows = list.data?.data ?? [];
  const total = list.data?.meta?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const perms = list.data?.permissions ?? {};
  const hasFilters = !!debouncedSearch || statusFilter !== '';

  const onConfirmStatus = async () => {
    if (!statusTarget) return;
    const next: 0 | 1 = isActive(statusTarget) ? 0 : 1;
    try {
      await toggleStatus.mutateAsync({ id: statusTarget.id, status: next });
      toast.success(next === 1 ? 'Brand activated.' : 'Brand deactivated.');
      setStatusTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  const onConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteRow.mutateAsync(deleteTarget.id);
      toast.success('Brand removed.');
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  return (
    <div className="mx-auto max-w-[1200px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader
        title="Brands"
        total={total}
        actions={
          perms.create !== false && (
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="size-3.5" />
              <span className="hidden xs:inline">Add brand</span>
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
          ariaLabel="Search brands"
        />
        <FilterPill
          icon={CircleDot}
          label="Status"
          value={
            statusFilter === '1' ? 'Active' : statusFilter === '0' ? 'Inactive' : undefined
          }
          onClear={() => setStatusFilter('')}
          popover={
            <ComboPicker
              title="Status"
              options={[
                { id: '1', name: 'Active' },
                { id: '0', name: 'Inactive' },
              ]}
              value={statusFilter}
              onChange={(v) => setStatusFilter((v as '' | '0' | '1') || '')}
            />
          }
        />
        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setSearchInput('');
              setStatusFilter('');
            }}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[12.5px] font-medium text-fg-muted transition-colors hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          >
            <X className="size-3.5" /> Clear
          </button>
        )}
      </div>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="h-10 pl-4 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Name
              </TableHead>
              <TableHead className="h-10 w-[110px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Status
              </TableHead>
              <TableHead className="h-10 w-[170px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading && Array.from({ length: 6 }).map((_, i) => (
              <TableRow key={`sk-${i}`}>
                <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-full max-w-[280px]" /></TableCell>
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
                        className="block max-w-full cursor-pointer truncate rounded-sm text-left text-[13px] font-medium text-fg hover:text-accent-cyan-hover focus-visible:text-accent-cyan-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                        title={`Edit ${row.name}`}
                      >
                        {row.name}
                      </button>
                    ) : (
                      <span className="truncate">{row.name}</span>
                    )}
                  </TableCell>
                  <TableCell className="py-2.5">
                    {active ? (
                      <Badge variant="success" dot>Active</Badge>
                    ) : (
                      <Badge variant="neutral">Inactive</Badge>
                    )}
                  </TableCell>
                  <TableCell className="py-2.5 pr-3 text-end">
                    <div className="flex items-center justify-end gap-0.5">
                      {perms.b_active !== false && (
                        <RowIconAction
                          icon={active ? PowerOff : Power}
                          label={active ? 'Deactivate' : 'Activate'}
                          onClick={() => setStatusTarget(row)}
                        />
                      )}
                      {perms.edit !== false && (
                        <RowIconAction
                          icon={Pencil}
                          label="Edit"
                          onClick={() => setEditId(row.id)}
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
                <TableCell colSpan={3} className="py-10 text-center">
                  <div className="mx-auto flex max-w-md flex-col items-center justify-center text-center">
                    <Tag className="size-5 text-fg-subtle" />
                    <div className="mt-2 text-[13px] font-medium text-fg">
                      {hasFilters ? 'No brands match your search.' : 'No brands yet.'}
                    </div>
                    <div className="mt-1 text-[12px] text-fg-muted">
                      {hasFilters ? 'Try clearing the search.' : 'Create one with the Add brand button.'}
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

      <BrandFormDialog open={addOpen} onOpenChange={setAddOpen} />
      <BrandFormDialog
        open={editId != null}
        onOpenChange={(o) => !o && setEditId(null)}
        brandId={editId}
      />

      {/* Status toggle confirm */}
      <Dialog open={!!statusTarget} onOpenChange={(o) => !o && !toggleStatus.isPending && setStatusTarget(null)}>
        <DialogContent className="max-w-sm p-0 overflow-hidden">
          <DialogHero
            icon={statusTarget && isActive(statusTarget) ? PowerOff : Power}
            tone={statusTarget && isActive(statusTarget) ? 'warning' : 'brand'}
            title={statusTarget && isActive(statusTarget) ? 'Deactivate brand?' : 'Activate brand?'}
            description={
              statusTarget
                ? isActive(statusTarget)
                  ? `“${statusTarget.name}” will be hidden from product-creation dropdowns. Existing products keep the tag.`
                  : `“${statusTarget.name}” will reappear in product-creation dropdowns.`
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
            title="Delete brand?"
            description={
              deleteTarget
                ? `“${deleteTarget.name}” will be removed. If any product still references it, the brand is deactivated instead — products keep the tag.`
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

/** Backend stores `status` as tinyint; cast to a clean boolean. */
function isActive(row: BrandRow): boolean {
  if (typeof row.status === 'boolean') return row.status;
  return Number(row.status) === 1;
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
