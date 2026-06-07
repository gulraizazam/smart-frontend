import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Clock,
  Copy,
  FileDown,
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
import { api } from '@/lib/api';
import { servicesExportPdfUrl } from '@/lib/legacy-asset-urls';
import { cn } from '@/lib/cn';
import { usePermissions } from '@/lib/permissions';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { useDataTable } from '@/lib/use-data-table';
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
import { ServiceFormDialog } from '@/components/services/service-form-dialog';
import { ServiceSortDialog } from '@/components/services/service-sort-dialog';
import { ServiceInstructionsDialog } from '@/components/services/service-instructions-dialog';

type ServiceRow = {
  id: number;
  name: string;
  slug: string;
  parent_id: number | null;
  is_parent: boolean;
  end_node: number;
  complimentory: number;
  active: number;
  duration: string | null;
  price: number;
  color: string | null;
  description: string | null;
  tax_treatment_type_id: number | null;
  sort_no: number;
  sort_number: number;
};

type ServicePermissions = {
  edit?: boolean;
  delete?: boolean;
  active?: boolean;
  inactive?: boolean;
  create?: boolean;
  sort?: boolean;
  export?: boolean;
  duplicate?: boolean;
  detail?: boolean;
};

export default function ServicesPage() {
  const qc = useQueryClient();
  const { has } = usePermissions();
  // Page-entry gate. The datatable and every write endpoint also enforce
  // server-side (services.list.view / services.create / etc.); this just
  // turns a hard 403 into a clean no-permission card for direct visits.
  const canView = has('services.list.view');
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput.trim(), 300);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [addOpen, setAddOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [duplicateId, setDuplicateId] = useState<number | null>(null);
  const [sortOpen, setSortOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ServiceRow | null>(null);
  /* Activate/deactivate goes through a confirm modal rather than a
     one-click toggle — flipping a service on/off cascades to bookings,
     pricing visibility, etc., so the operator should confirm first. */
  const [statusTarget, setStatusTarget] = useState<ServiceRow | null>(null);
  const [instructionsFor, setInstructionsFor] = useState<ServiceRow | null>(null);

  const dt = useDataTable<ServiceRow, ServicePermissions>({
    feature: 'services',
    endpoint: '/api/services/datatable',
    search: {
      name: debouncedSearch || undefined,
      status: statusFilter || undefined,
    },
    filterDeps: [debouncedSearch, statusFilter],
  });
  const { rows, total, totalPages, page, perPage, setPage, setPerPage, isLoading } = dt;
  const list = dt.query;
  const perms = dt.permissions ?? {};

  const toggleStatus = useMutation({
    mutationFn: ({ id, active }: { id: number; active: 0 | 1 }) =>
      api.post('/api/services/status', { id, status: active }),
    onSuccess: () => {
      setStatusTarget(null);
      qc.invalidateQueries({ queryKey: ['services', 'datatable'] });
    },
  });

  const deleteRow = useMutation({
    mutationFn: (id: number) => api.delete(`/api/services/${id}`),
    onSuccess: () => {
      setDeleteTarget(null);
      qc.invalidateQueries({ queryKey: ['services', 'datatable'] });
    },
  });

  const hasFilters = !!(debouncedSearch || statusFilter);

  const clearFilters = () => {
    setSearchInput('');
    setStatusFilter('');
  };


  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Services</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to view services.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight">Services</h1>
          {total > 0 && (
            <span className="text-[13px] text-fg-subtle nums-tabular">
              <span className="font-medium text-fg-muted">{total.toLocaleString()}</span> total
            </span>
          )}
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          {/* Gated on `services.export`, `services.sort`, `services.create`
              — three distinct permissions from the dotted catalog. The
              backend re-checks each gate (exportPdf controller, sort
              FormRequest, store controller), so hiding the buttons here
              just trims the UI to match the role; bypass attempts still
              get a 403. */}
          {perms.export && (
            <a
              href={servicesExportPdfUrl()}
              target="_blank"
              rel="noreferrer"
              className="hidden sm:inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline bg-elevated px-3 text-[12.5px] font-medium text-fg-muted shadow-xs transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            >
              <FileDown className="size-3.5" /> Export PDF
            </a>
          )}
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
              <span className="hidden xs:inline sm:inline">Add service</span>
              <span className="xs:hidden sm:hidden">Add</span>
            </Button>
          )}
        </div>
      </div>

      <DataTableToolbar
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        searchPlaceholder="Search by name…"
        searchAriaLabel="Search services"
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
      </DataTableToolbar>

      <Card className="overflow-hidden">
        <div className="hidden md:block">
          <Table>
            <TableHeader>
              {/* Column widths — Name is auto (consumes the slack so
                  long service names breathe). Duration/Price/Status
                  are content-hugging fixed widths; the previous
                  percentage-based layout left huge dead space next to
                  narrow numeric values. Actions column is fixed to fit
                  four 28px icon buttons with gap. */}
              <TableRow className="border-b border-hairline">
                <TableHead className="pl-4 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Name</TableHead>
                <TableHead className="hidden w-[110px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle lg:table-cell">Duration</TableHead>
                <TableHead className="w-[120px] pr-6 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle text-right">Price</TableHead>
                <TableHead className="w-[110px] pl-2 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Status</TableHead>
                <TableHead className="w-[160px] pr-3 text-end" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-full max-w-[280px]" /></TableCell>
                  <TableCell className="hidden py-2.5 lg:table-cell"><Skeleton className="h-4 w-16" /></TableCell>
                  <TableCell className="py-2.5 pr-6"><Skeleton className="ml-auto h-4 w-20" /></TableCell>
                  <TableCell className="py-2.5 pl-2"><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
              {!isLoading && rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className={cn('py-2.5 pl-4', !row.is_parent && 'pl-10')}>
                    <div className="flex items-center gap-2">
                      <ColorSwatch color={row.color} variant={row.is_parent ? 'filled' : 'ring'} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setInstructionsFor(row)}
                            title="View instructions"
                            className="truncate text-left text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan hover:underline focus-visible:outline-none focus-visible:text-accent-cyan focus-visible:underline"
                          >
                            {row.name}
                          </button>
                          {row.is_parent && <Badge variant="neutral">Parent</Badge>}
                          {!!row.complimentory && <Badge variant="brand">Comp.</Badge>}
                        </div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="hidden py-2.5 text-[12.5px] text-fg-muted lg:table-cell">
                    {row.duration && !row.is_parent ? (
                      <span className="inline-flex items-center gap-1 nums-tabular">
                        <Clock className="size-3" /> {row.duration}
                      </span>
                    ) : (
                      '—'
                    )}
                  </TableCell>
                  <TableCell className="py-2.5 pr-6 text-right nums-tabular text-[12.5px] text-fg-muted">
                    {row.is_parent ? '—' : formatPrice(row.price)}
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
                      {(perms.active || perms.inactive) && (
                        <RowIconAction
                          icon={row.active ? PowerOff : Power}
                          label={row.active ? 'Deactivate' : 'Activate'}
                          onClick={() => setStatusTarget(row)}
                        />
                      )}
                      {perms.duplicate && (
                        <RowIconAction icon={Copy} label="Duplicate" onClick={() => setDuplicateId(row.id)} />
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
            <div key={`m-sk-${i}`} className="p-4"><Skeleton className="h-12 w-full" /></div>
          ))}
          {!isLoading && rows.map((row) => (
            <div key={row.id} className={cn('flex items-center gap-3 p-4', !row.is_parent && 'pl-8')}>
              <ColorSwatch color={row.color} variant={row.is_parent ? 'filled' : 'ring'} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setInstructionsFor(row)}
                    className="truncate text-left text-[14px] font-medium text-fg transition-colors hover:text-accent-cyan focus-visible:outline-none focus-visible:text-accent-cyan"
                  >
                    {row.name}
                  </button>
                  {row.is_parent && <Badge variant="neutral">Parent</Badge>}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11.5px] text-fg-subtle">
                  {row.is_parent ? (
                    <span>{row.active ? 'Active' : 'Inactive'}</span>
                  ) : (
                    <>
                      {row.duration && (
                        <span className="inline-flex items-center gap-1 nums-tabular">
                          <Clock className="size-3" /> {row.duration}
                        </span>
                      )}
                      <span className="nums-tabular">{formatPrice(row.price)}</span>
                      <span>{row.active ? 'Active' : 'Inactive'}</span>
                    </>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                <RowIconAction
                  icon={row.active ? PowerOff : Power}
                  label={row.active ? 'Deactivate' : 'Activate'}
                  onClick={() => setStatusTarget(row)}
                />
                <RowIconAction icon={Pencil} label="Edit" onClick={() => setEditId(row.id)} />
                <RowIconAction icon={Trash2} label="Delete" destructive onClick={() => setDeleteTarget(row)} />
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
              {hasFilters ? 'No services match your filters' : 'No services yet'}
            </h3>
            <p className="mt-1 max-w-xs text-[12.5px] text-fg-muted">
              {hasFilters
                ? 'Try clearing filters or adjusting your search.'
                : 'Add a parent category, then add child services under it.'}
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
            Couldn’t load services: {(list.error as Error).message}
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

      <ServiceFormDialog mode="create" open={addOpen} onOpenChange={setAddOpen} />
      <ServiceFormDialog
        mode="edit"
        serviceId={editId ?? undefined}
        open={editId !== null}
        onOpenChange={(o) => !o && setEditId(null)}
      />
      <ServiceFormDialog
        mode="duplicate"
        serviceId={duplicateId ?? undefined}
        open={duplicateId !== null}
        onOpenChange={(o) => !o && setDuplicateId(null)}
      />
      <ServiceSortDialog open={sortOpen} onOpenChange={setSortOpen} />
      <ServiceInstructionsDialog
        serviceId={instructionsFor?.id ?? null}
        serviceName={instructionsFor?.name ?? ''}
        open={instructionsFor !== null}
        onOpenChange={(o) => !o && setInstructionsFor(null)}
      />

      <Dialog open={deleteTarget !== null} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="max-w-md p-0 overflow-hidden">
          <DialogHero
            icon={Trash2}
            tone="danger"
            title="Delete service?"
            description={deleteTarget
              ? <>This will permanently remove <span className="font-medium text-fg">{deleteTarget.name}</span>. <span className="font-medium text-danger">This cannot be undone.</span> The server blocks deletion if any child services, packages, discounts, doctor allocations, appointments, staff targets, or paid invoices reference this service.</>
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

      {/* Activate / deactivate confirmation. Same modal handles both
          directions — copy + tone flip on the target's current state. */}
      <Dialog
        open={statusTarget !== null}
        onOpenChange={(o) => {
          if (o || toggleStatus.isPending) return;
          toggleStatus.reset();
          setStatusTarget(null);
        }}
      >
        <DialogContent className="max-w-md p-0 overflow-hidden">
          <DialogHero
            icon={statusTarget?.active ? PowerOff : Power}
            tone={statusTarget?.active ? 'warning' : 'brand'}
            title={statusTarget?.active ? 'Deactivate service?' : 'Activate service?'}
            description={statusTarget
              ? statusTarget.active
                ? <>This will deactivate <span className="font-medium text-fg">{statusTarget.name}</span>. It will stop appearing for new bookings, plans, and pricing until reactivated.</>
                : <>This will reactivate <span className="font-medium text-fg">{statusTarget.name}</span> and make it available for bookings, plans, and pricing again.</>
              : undefined}
          />
          {toggleStatus.error && (
            <ErrorBox className="mx-5 mt-3">
              {(toggleStatus.error as Error).message}
            </ErrorBox>
          )}
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                toggleStatus.reset();
                setStatusTarget(null);
              }}
              disabled={toggleStatus.isPending}
            >
              Cancel
            </Button>
            <Button
              variant={statusTarget?.active ? 'danger' : 'primary'}
              size="sm"
              onClick={() =>
                statusTarget &&
                toggleStatus.mutate({
                  id: statusTarget.id,
                  active: statusTarget.active ? 0 : 1,
                })
              }
              disabled={toggleStatus.isPending}
            >
              {toggleStatus.isPending && <Spinner />}
              {statusTarget?.active ? 'Deactivate' : 'Activate'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ColorSwatch({
  color,
  variant = 'filled',
}: {
  color: string | null;
  /** `filled` — solid dot (use for parent categories; strong anchor).
   *  `ring`   — hollow outline (use for child services; lighter so long
   *  child lists don't feel visually heavy). Both use the same service
   *  color so the relationship to the parent stays readable. */
  variant?: 'filled' | 'ring';
}) {
  const c = color || '#cbd5e1';
  return variant === 'filled' ? (
    <span
      aria-hidden
      className="inline-block size-3 shrink-0 rounded-full ring-1 ring-inset ring-hairline"
      style={{ backgroundColor: c }}
    />
  ) : (
    <span
      aria-hidden
      className="inline-block size-2.5 shrink-0 rounded-full bg-transparent"
      style={{ boxShadow: `inset 0 0 0 1.5px ${c}` }}
    />
  );
}

function formatPrice(price: number | string): string {
  const n = Number(price);
  if (!Number.isFinite(n) || n === 0) return '—';
  return n.toLocaleString();
}

