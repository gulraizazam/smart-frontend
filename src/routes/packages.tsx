import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CalendarClock,
  CalendarRange,
  Eye,
  ListOrdered,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Search,
  Tag,
  Trash2,
} from 'lucide-react';
import { FilterPill, RadioPicker } from '@/components/filters/filter-pill';
import { PopoverClose } from '@/components/ui/popover';
import { api, ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { useDataTable } from '@/lib/use-data-table';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { usePermissions } from '@/lib/permissions';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorBox } from '@/components/ui/error-box';
import { Spinner } from '@/components/ui/spinner';
import { RowIconAction } from '@/components/ui/row-icon-action';
import { DataTablePagination } from '@/components/ui/data-table-pagination';
import { DataTableToolbar } from '@/components/ui/data-table-toolbar';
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
import { PackageDetailDialog } from '@/components/packages/package-detail-dialog';
import { PackageFormDialog } from '@/components/packages/package-form-dialog';
import { PackageSortDialog } from '@/components/packages/package-sort-dialog';

/**
 * PackageDatatableResource pre-formats prices (string "25,179.00") and
 * apply_discount ("Yes"/"No") for display. The edit form reads raw
 * values from /api/packages/{id}/edit (which uses PackageFormDataResource,
 * a passthrough), so this shape is list-only.
 *
 * The backend datatable filters out `type='single'` packages (auto-spawned
 * by Services on create). Those packages are an internal coupling and
 * intentionally invisible here.
 */
type PackageRow = {
  id: number;
  name: string;
  total_services: number;
  regular_price: string;
  price: string;
  you_save: string;
  apply_discount: 'Yes' | 'No';
  start: string | null;
  end: string | null;
  active: number;
  created_at: string;
};

type PackagePermissions = {
  edit?: boolean;
  delete?: boolean;
  active?: boolean;
  inactive?: boolean;
  create?: boolean;
  sort?: boolean;
  details?: boolean;
};

export default function PackagesPage() {
  const qc = useQueryClient();
  const { has } = usePermissions();
  // Page-entry gate. Datatable and writes are also server-enforced; this
  // just gives users without `packages.list.view` a clean no-permission
  // card instead of an API 403 banner.
  const canView = has('packages.list.view');
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput.trim(), 300);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [validFrom, setValidFrom] = useState('');
  const [validTill, setValidTill] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [sortOpen, setSortOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PackageRow | null>(null);
  const [statusTarget, setStatusTarget] = useState<PackageRow | null>(null);

  const dt = useDataTable<PackageRow, PackagePermissions>({
    feature: 'packages',
    endpoint: '/api/packages/datatable',
    search: {
      name: debouncedSearch || undefined,
      status: statusFilter || undefined,
      startdate: validFrom || undefined,
      enddate: validTill || undefined,
    },
    filterDeps: [debouncedSearch, statusFilter, validFrom, validTill],
  });
  const { rows, total, totalPages, page, perPage, setPage, setPerPage, isLoading } = dt;
  const list = dt.query;
  const perms = dt.permissions ?? {};

  const toggleStatus = useMutation({
    mutationFn: ({ id, active }: { id: number; active: 0 | 1 }) =>
      api.post('/api/packages/status', { id, status: active }),
    onSuccess: (_data, vars) => {
      toast.success(vars.active === 1 ? 'Package activated.' : 'Package deactivated.');
      setStatusTarget(null);
      qc.invalidateQueries({ queryKey: ['packages', 'datatable'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not update status'),
  });

  const deleteRow = useMutation({
    mutationFn: (id: number) => api.delete(`/api/packages/${id}`),
    onSuccess: () => {
      setDeleteTarget(null);
      qc.invalidateQueries({ queryKey: ['packages', 'datatable'] });
    },
  });

  const hasFilters = !!(debouncedSearch || statusFilter || validFrom || validTill);

  const clearFilters = () => {
    setSearchInput('');
    setStatusFilter('');
    setValidFrom('');
    setValidTill('');
  };

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Packages</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to view packages.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight">Packages</h1>
          {total > 0 && (
            <span className="text-[13px] text-fg-subtle nums-tabular">
              <span className="font-medium text-fg-muted">{total.toLocaleString()}</span> total
            </span>
          )}
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          {/* Gated on `packages.sort` and `packages.create` from the
              dotted catalog. Backend re-checks each gate (sortOrderSave +
              store controller), so hiding the buttons here just trims the
              UI to match the role. */}
          {perms.sort && (
            <>
              <Button variant="secondary" size="sm" onClick={() => setSortOpen(true)} className="hidden sm:inline-flex">
                <ListOrdered className="size-3.5" /> Reorder
              </Button>
              <Button variant="secondary" size="icon" aria-label="Reorder" className="sm:hidden" onClick={() => setSortOpen(true)}>
                <ListOrdered className="size-4" />
              </Button>
            </>
          )}
          {perms.create && (
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="size-3.5" />
              <span className="hidden xs:inline sm:inline">Add package</span>
              <span className="xs:hidden sm:hidden">Add</span>
            </Button>
          )}
        </div>
      </div>

      <DataTableToolbar
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        searchPlaceholder="Search by name…"
        searchAriaLabel="Search packages"
        hasFilters={hasFilters}
        onClearFilters={clearFilters}
      >
        <FilterPill
          icon={Tag}
          label="Status"
          value={statusFilter === '1' ? 'Active' : statusFilter === '0' ? 'Inactive' : undefined}
          onClear={() => setStatusFilter('')}
          popover={
            <RadioPicker
              title="Status"
              options={[
                { id: '1', name: 'Active' },
                { id: '0', name: 'Inactive' },
              ]}
              value={statusFilter}
              onChange={setStatusFilter}
            />
          }
        />
        <FilterPill
          icon={CalendarClock}
          label="Valid from"
          value={formatSingleDate(validFrom)}
          onClear={() => setValidFrom('')}
          popover={
            <SingleDateEditor
              title="Starts on or after"
              value={validFrom}
              onApply={setValidFrom}
            />
          }
        />
        <FilterPill
          icon={CalendarRange}
          label="Valid till"
          value={formatSingleDate(validTill)}
          onClear={() => setValidTill('')}
          popover={
            <SingleDateEditor
              title="Ends on or before"
              value={validTill}
              onApply={setValidTill}
            />
          }
        />
      </DataTableToolbar>

      <Card className="overflow-hidden">
        <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow className="border-b border-hairline">
                <TableHead className="pl-4 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Name</TableHead>
                <TableHead className="w-[90px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle text-right">Services</TableHead>
                <TableHead className="hidden w-[130px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle text-right lg:table-cell">Regular</TableHead>
                <TableHead className="w-[130px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle text-right">Price</TableHead>
                <TableHead className="hidden w-[110px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle text-right xl:table-cell">You save</TableHead>
                <TableHead className="w-[110px] pl-2 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Status</TableHead>
                <TableHead className="w-[140px] pr-3 text-end" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-full max-w-[280px]" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="ml-auto h-4 w-10" /></TableCell>
                  <TableCell className="hidden py-2.5 lg:table-cell"><Skeleton className="ml-auto h-4 w-20" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="ml-auto h-4 w-20" /></TableCell>
                  <TableCell className="hidden py-2.5 xl:table-cell"><Skeleton className="ml-auto h-4 w-16" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
              {!isLoading && rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="py-2.5 pl-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[13px] font-medium text-fg">{row.name}</span>
                        {row.apply_discount === 'Yes' && <Badge variant="brand">Discount</Badge>}
                      </div>
                      {(row.start || row.end) && (
                        <div className="mt-0.5 text-[11.5px] text-fg-subtle">
                          {row.start ?? '—'} → {row.end ?? '—'}
                        </div>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="py-2.5 text-right nums-tabular text-[12.5px] text-fg-muted">
                    {row.total_services}
                  </TableCell>
                  <TableCell className="hidden py-2.5 text-right nums-tabular text-[12.5px] text-fg-subtle line-through lg:table-cell">
                    {row.regular_price}
                  </TableCell>
                  <TableCell className="py-2.5 text-right nums-tabular text-[13px] font-medium text-fg">
                    {row.price}
                  </TableCell>
                  <TableCell className="hidden py-2.5 text-right nums-tabular text-[12.5px] text-success xl:table-cell">
                    {row.you_save || '—'}
                  </TableCell>
                  <TableCell className="py-2.5 pl-2">
                    {row.active ? (
                      <Badge variant="success" dot>Active</Badge>
                    ) : (
                      <Badge variant="neutral" dot>Inactive</Badge>
                    )}
                  </TableCell>
                  <TableCell className="py-2.5 pr-3 text-end">
                    <div className="flex items-center justify-end gap-0.5">
                      {perms.details && (
                        <RowIconAction icon={Eye} label="View" onClick={() => setDetailId(row.id)} />
                      )}
                      {(perms.active || perms.inactive) && (
                        <RowIconAction
                          icon={row.active ? PowerOff : Power}
                          label={row.active ? 'Deactivate' : 'Activate'}
                          onClick={() => setStatusTarget(row)}
                        />
                      )}
                      {perms.edit !== false && (
                        <RowIconAction icon={Pencil} label="Edit" onClick={() => setEditId(row.id)} />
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
              ))}
            </TableBody>
          </Table>
        </div>

        <div className="divide-y divide-hairline/70 md:hidden">
          {isLoading && Array.from({ length: 4 }).map((_, i) => (
            <div key={`m-sk-${i}`} className="p-4"><Skeleton className="h-14 w-full" /></div>
          ))}
          {!isLoading && rows.map((row) => (
            <div key={row.id} className="p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <div className="truncate text-[14px] font-medium text-fg">{row.name}</div>
                    {row.apply_discount === 'Yes' && <Badge variant="brand">Discount</Badge>}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-fg-subtle">
                    <span>{row.total_services} services</span>
                    <span className="nums-tabular line-through">{row.regular_price}</span>
                    <span className="nums-tabular font-medium text-fg">{row.price}</span>
                    {row.you_save && (
                      <span className="nums-tabular text-success">save {row.you_save}</span>
                    )}
                    <span>{row.active ? 'Active' : 'Inactive'}</span>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  {perms.details && (
                    <RowIconAction icon={Eye} label="View" onClick={() => setDetailId(row.id)} />
                  )}
                  <RowIconAction
                    icon={row.active ? PowerOff : Power}
                    label={row.active ? 'Deactivate' : 'Activate'}
                    onClick={() => toggleStatus.mutate({ id: row.id, active: row.active ? 0 : 1 })}
                  />
                  <RowIconAction icon={Pencil} label="Edit" onClick={() => setEditId(row.id)} />
                  <RowIconAction icon={Trash2} label="Delete" destructive onClick={() => setDeleteTarget(row)} />
                </div>
              </div>
            </div>
          ))}
        </div>

        {!isLoading && rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <Search className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">
              {hasFilters ? 'No packages match your filters' : 'No packages yet'}
            </h3>
            <p className="mt-1 max-w-xs text-[12.5px] text-fg-muted">
              {hasFilters
                ? 'Try clearing filters or adjusting your search.'
                : 'Package multiple services at a discounted price to offer as a package.'}
            </p>
            {hasFilters && (
              <Button size="sm" variant="secondary" className="mt-4" onClick={clearFilters}>
                Clear filters
              </Button>
            )}
          </div>
        )}

        {list.error && (
          <ErrorBox className="rounded-none border-t border-hairline">
            Couldn’t load packages: {(list.error as Error).message}
          </ErrorBox>
        )}

        {rows.length > 0 && (
          <DataTablePagination
            page={page}
            perPage={perPage}
            total={total}
            totalPages={totalPages}
            onPageChange={setPage}
            onPerPageChange={setPerPage}
            isFetching={list.isFetching}
          />
        )}
      </Card>

      <PackageFormDialog mode="create" open={addOpen} onOpenChange={setAddOpen} />
      <PackageFormDialog
        mode="edit"
        packageId={editId ?? undefined}
        open={editId !== null}
        onOpenChange={(o) => !o && setEditId(null)}
      />
      <PackageSortDialog open={sortOpen} onOpenChange={setSortOpen} />

      <PackageDetailDialog
        packageId={detailId}
        open={detailId !== null}
        onOpenChange={(o) => !o && setDetailId(null)}
      />

      <Dialog
        open={statusTarget !== null}
        onOpenChange={(o) => !o && !toggleStatus.isPending && setStatusTarget(null)}
      >
        <DialogContent className="max-w-md p-0 overflow-hidden">
          {statusTarget && (
            <>
              <DialogHero
                icon={statusTarget.active ? PowerOff : Power}
                tone={statusTarget.active ? 'warning' : 'brand'}
                title={statusTarget.active ? 'Deactivate package?' : 'Activate package?'}
                description={
                  <>
                    <span className="font-medium text-fg">{statusTarget.name}</span>{' '}
                    {statusTarget.active
                      ? 'will be hidden from booking until reactivated.'
                      : 'will be available for booking again.'}
                  </>
                }
              />
              {toggleStatus.error && (
                <ErrorBox className="mx-5 mt-3">
                  {(toggleStatus.error as Error).message}
                </ErrorBox>
              )}
              <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
                <Button variant="secondary" size="sm" onClick={() => setStatusTarget(null)} disabled={toggleStatus.isPending}>
                  Cancel
                </Button>
                <Button
                  variant={statusTarget.active ? 'danger' : 'primary'}
                  size="sm"
                  onClick={() =>
                    toggleStatus.mutate({
                      id: statusTarget.id,
                      active: statusTarget.active ? 0 : 1,
                    })
                  }
                  disabled={toggleStatus.isPending}
                >
                  {toggleStatus.isPending && <Spinner />}
                  {statusTarget.active ? 'Deactivate' : 'Activate'}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={deleteTarget !== null} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="max-w-md p-0 overflow-hidden">
          <DialogHero
            icon={Trash2}
            tone="danger"
            title="Delete package?"
            description={deleteTarget
              ? <>This will permanently remove <span className="font-medium text-fg">{deleteTarget.name}</span>. The server blocks deletion if any package or appointment still references this package.</>
              : undefined}
          />
          {deleteRow.error && (
            <ErrorBox className="mx-5 mt-3">
              {(deleteRow.error as Error).message}
            </ErrorBox>
          )}
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button variant="secondary" size="sm" onClick={() => setDeleteTarget(null)} disabled={deleteRow.isPending}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => deleteTarget && deleteRow.mutate(deleteTarget.id)}
              disabled={deleteRow.isPending}
            >
              {deleteRow.isPending && <Spinner />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function formatSingleDate(value: string): string | undefined {
  if (!value) return undefined;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' });
}

function SingleDateEditor({
  title,
  value,
  onApply,
}: {
  title: string;
  value: string;
  onApply: (v: string) => void;
}) {
  const [local, setLocal] = useState(value);
  useEffect(() => setLocal(value), [value]);
  return (
    <div className="flex flex-col">
      <div className="border-b border-hairline px-3 py-2 text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
        {title}
      </div>
      <div className="flex flex-col gap-2 p-3">
        <input
          type="date"
          value={local}
          onChange={(e) => setLocal(e.target.value)}
          className="h-9 rounded-lg bg-surface px-2.5 text-[13px] text-fg ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-accent-cyan/50"
        />
        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              setLocal('');
              onApply('');
            }}
            className="text-[12px] font-medium text-fg-subtle transition-colors hover:text-fg"
          >
            Clear
          </button>
          <PopoverClose asChild>
            <button
              type="button"
              disabled={!local}
              onClick={() => onApply(local)}
              className="rounded-md bg-accent-cyan px-3 py-1.5 text-[12.5px] font-medium text-white transition-colors hover:bg-accent-cyan-hover disabled:opacity-50 disabled:pointer-events-none"
            >
              Apply
            </button>
          </PopoverClose>
        </div>
      </div>
    </div>
  );
}
