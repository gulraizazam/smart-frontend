import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ChevronDown,
  Eye,
  Layers,
  ListOrdered,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Search,
  Tag,
  Trash2,
} from 'lucide-react';
import { ComboPicker, FilterPill, RadioPicker } from '@/components/filters/filter-pill';
import { api } from '@/lib/api';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { useDataTable } from '@/lib/use-data-table';
import { usePermissions } from '@/lib/permissions';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorBox } from '@/components/ui/error-box';
import { Spinner } from '@/components/ui/spinner';
import { RowIconAction } from '@/components/ui/row-icon-action';
import { RowActionsMenu } from '@/components/ui/row-actions-menu';
import { DataTablePagination } from '@/components/ui/data-table-pagination';
import { DataTableToolbar } from '@/components/ui/data-table-toolbar';
import { PresetChip } from '@/components/ui/preset-chip';
import { TableSkeleton } from '@/components/ui/table-skeleton';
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
import { BundleFormDialog } from '@/components/bundles/bundle-form-dialog';
import { BundleSortDialog } from '@/components/bundles/bundle-sort-dialog';
import { BundleBulkCreateDialog } from '@/components/bundles/bundle-bulk-create-dialog';
import { BundleDetailDialog } from '@/components/bundles/bundle-detail-dialog';

/**
 * `ServiceBundleDatatableResource` rows — the simple "1 service × N
 * sessions" catalog (legacy `/admin/service-bundles`). The backend
 * intersperses category-header rows (`is_category: true`) between
 * groups for the legacy collapsible UI; the SPA filters those out and
 * just shows a flat bundle list. Re-add header rendering if/when the
 * user wants category grouping back.
 *
 * Names render as `{sessions}x {service.name}` server-side — the model
 * has no `name` column. There is no tax treatment, date window,
 * apply-discount flag, or per-row services list — the older
 * multi-service catalog at SPA `/packages` carries those.
 */
type BundleRow = {
  is_category?: boolean;
  id: number;
  name: string;
  service_name?: string;
  category_name?: string;
  sessions: number;
  regular_price: string;
  price: string;
  you_save: string;
  active: number;
  created_at?: string;
};

type BundlePermissions = {
  edit?: boolean;
  delete?: boolean;
  active?: boolean;
  inactive?: boolean;
};

/** Shape of `filter_values` on the datatable response. Backend's
 * `ServiceBundleHelper::getFilterValues()` returns `categories` as
 * `[{id, name, sort_no}, ...]` and `services` for the create/bulk
 * dropdowns. Status options are a flat enum dictionary. */
type BundleFilterValues = {
  status?: Record<string, string>;
  categories?: Array<{ id: number; name: string; sort_no?: number }>;
  services?: unknown;
};

export default function BundlesPage() {
  const qc = useQueryClient();
  const { has } = usePermissions();
  // Bundles uses the dedicated `bundles.*` catalog (introduced in
  // 2026_05_29_120000). It used to share `packages_*` perms with the
  // multi-service Packages page — splitting them gives ops independent
  // control per module. Page-entry gate (`bundles.list.view`) is enforced
  // server-side too; the no-permission card below just gives a clean UX.
  const canView = has('bundles.list.view');
  const canViewInactive = has('bundles.list.view_inactive');
  const canEditCatalog = has('bundles.sort');
  const canCreate = has('bundles.create');
  const canBulkCreate = has('bundles.bulk_create');
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput.trim(), 300);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [addOpen, setAddOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [sortOpen, setSortOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<BundleRow | null>(null);
  /* Activate/deactivate goes through a confirm modal rather than a
     one-click toggle — flipping a bundle on/off cascades to bookings,
     pricing visibility, etc., so the operator should confirm first.
     Mirrors the Services screen. */
  const [statusTarget, setStatusTarget] = useState<BundleRow | null>(null);
  const [collapsedCats, setCollapsedCats] = useState<Set<number>>(new Set());

  const toggleCat = (catId: number) =>
    setCollapsedCats((prev) => {
      const next = new Set(prev);
      if (next.has(catId)) next.delete(catId);
      else next.add(catId);
      return next;
    });

  const dt = useDataTable<BundleRow, BundlePermissions, BundleFilterValues>({
    feature: 'service-bundles',
    endpoint: '/api/service-bundles/datatable',
    search: {
      name: debouncedSearch || undefined,
      status: statusFilter || undefined,
      // Backend filter key is `category` — `ServiceBundleService::
      // buildBaseQuery:397` reads `$filters['category']` and applies
      // `where('parent_id', $value)` on the joined services row.
      category: categoryFilter || undefined,
    },
    filterDeps: [debouncedSearch, statusFilter, categoryFilter],
  });
  const { rows, total, totalPages, page, perPage, setPage, setPerPage, isLoading } = dt;
  // Filter bundle rows out from under collapsed category headers. The
  // backend response interleaves `is_category` markers in display order,
  // so we walk forward and skip every bundle row that follows a
  // collapsed header until the next header (or end of list).
  const visibleRows = useMemo(() => {
    const out: BundleRow[] = [];
    let skip = false;
    for (const r of rows) {
      if (r.is_category) {
        skip = collapsedCats.has(r.id);
        out.push(r);
      } else if (!skip) {
        out.push(r);
      }
    }
    return out;
  }, [rows, collapsedCats]);

  // Total displayed in the page header should count only bundles, not
  // the synthesised category headers.
  const bundleCount = useMemo(() => rows.filter((r) => !r.is_category).length, [rows]);
  const list = dt.query;
  const perms = dt.permissions ?? {};
  const filterValues = dt.filterValues;
  const categoryOptions = useMemo(
    () => (filterValues?.categories ?? []).map((c) => ({ id: String(c.id), name: c.name })),
    [filterValues?.categories],
  );
  const categoryLabel = categoryOptions.find((o) => o.id === categoryFilter)?.name;
  const hasFilters = !!(debouncedSearch || statusFilter || categoryFilter);

  const toggleStatus = useMutation({
    mutationFn: ({ id, active }: { id: number; active: 0 | 1 }) =>
      api.post('/api/service-bundles/status', { id, status: active }),
    onSuccess: () => {
      setStatusTarget(null);
      qc.invalidateQueries({ queryKey: ['service-bundles', 'datatable'] });
    },
  });

  const deleteRow = useMutation({
    mutationFn: (id: number) => api.delete(`/api/service-bundles/${id}`),
    onSuccess: () => {
      setDeleteTarget(null);
      qc.invalidateQueries({ queryKey: ['service-bundles', 'datatable'] });
    },
  });

  const clearFilters = () => {
    setSearchInput('');
    setStatusFilter('');
    setCategoryFilter('');
  };

  // Quick-filter presets — one-click status scans over the existing
  // `statusFilter` state, so toggling a chip (or changing the Status
  // pill) keeps the two in sync and auto-deactivates the chip. Mirrors
  // the PresetChip row on Treatments / Invoices. Only meaningful when
  // the operator can see inactive rows (same gate as the Status pill).
  const presetActive = statusFilter === '1';
  const presetInactive = statusFilter === '0';
  const togglePresetActive = () =>
    setStatusFilter((s) => (s === '1' ? '' : '1'));
  const togglePresetInactive = () =>
    setStatusFilter((s) => (s === '0' ? '' : '0'));

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Bundles</h1>
          <p className="mt-2 text-13 text-fg-muted">
            You don't have permission to view bundles.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight">Bundles</h1>
          {bundleCount > 0 && (
            <span className="text-13 text-fg-subtle nums-tabular">
              <span className="font-medium text-fg-muted">{bundleCount.toLocaleString()}</span> total
            </span>
          )}
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          {canEditCatalog && (
            <>
              <Button variant="secondary" size="sm" onClick={() => setSortOpen(true)} className="hidden sm:inline-flex">
                <ListOrdered className="size-3.5" /> Reorder
              </Button>
              <Button variant="secondary" size="icon" aria-label="Reorder" className="sm:hidden" onClick={() => setSortOpen(true)}>
                <ListOrdered className="size-4" />
              </Button>
            </>
          )}
          {canBulkCreate && (
            <>
              <Button variant="secondary" size="sm" onClick={() => setBulkOpen(true)} className="hidden sm:inline-flex">
                <Layers className="size-3.5" /> Bulk create
              </Button>
              <Button variant="secondary" size="icon" aria-label="Bulk create" className="sm:hidden" onClick={() => setBulkOpen(true)}>
                <Layers className="size-4" />
              </Button>
            </>
          )}
          {canCreate && (
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="size-3.5" />
              <span className="hidden xs:inline sm:inline">Add bundle</span>
              <span className="xs:hidden sm:hidden">Add</span>
            </Button>
          )}
        </div>
      </div>

      <DataTableToolbar
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        searchPlaceholder="Search by name…"
        searchAriaLabel="Search bundles"
        hasFilters={hasFilters}
        onClearFilters={clearFilters}
      >
        <FilterPill
          icon={Tag}
          label="Category"
          value={categoryLabel}
          onClear={() => setCategoryFilter('')}
          popover={
            <ComboPicker
              title="Category"
              options={categoryOptions}
              value={categoryFilter}
              onChange={setCategoryFilter}
            />
          }
        />
        {/* Status pill is only rendered when the operator can see
            inactive bundles (`bundles.list.view_inactive`); otherwise
            picking "Inactive" is a no-op for them — the backend filters
            inactive rows out. */}
        {canViewInactive && (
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
        )}
      </DataTableToolbar>

      {/* Quick-filter preset chips — one-click status scans operators
          would otherwise reach for via the Status pill. Pure derived
          state on `statusFilter`. Gated behind bundles.list.view_inactive
          like the Status pill (status filtering is a no-op without it). */}
      {canViewInactive && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-11 font-semibold uppercase tracking-[0.08em] text-fg-subtle">
            Quick filters
          </span>
          <PresetChip
            label="Active"
            active={presetActive}
            onToggle={togglePresetActive}
            tone="emerald"
            title="Only active bundles"
          />
          <PresetChip
            label="Inactive"
            active={presetInactive}
            onToggle={togglePresetInactive}
            tone="slate"
            title="Only inactive bundles"
          />
        </div>
      )}

      <Card className="overflow-hidden">
        <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow className="border-b border-hairline">
                <TableHead className="pl-4 text-11 font-semibold uppercase tracking-wide text-fg-subtle">Bundle</TableHead>
                <TableHead className="w-[90px] text-11 font-semibold uppercase tracking-wide text-fg-subtle text-right">Sessions</TableHead>
                <TableHead className="hidden w-[130px] text-11 font-semibold uppercase tracking-wide text-fg-subtle text-right lg:table-cell">Regular</TableHead>
                <TableHead className="w-[130px] text-11 font-semibold uppercase tracking-wide text-fg-subtle text-right">Price</TableHead>
                <TableHead className="hidden w-[110px] text-11 font-semibold uppercase tracking-wide text-fg-subtle text-right xl:table-cell">You save</TableHead>
                <TableHead className="w-[110px] pl-2 text-11 font-semibold uppercase tracking-wide text-fg-subtle">Status</TableHead>
                <TableHead className="w-[140px] pr-3 text-end" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && (
                <TableSkeleton
                  columns={7}
                  columnWidths={[
                    'w-full max-w-[280px]',
                    'w-10',
                    'w-20',
                    'w-20',
                    'w-16',
                    'w-20 rounded-full h-5',
                    'w-0',
                  ]}
                  columnAlignments={['left', 'right', 'right', 'right', 'right', 'left', 'left']}
                />
              )}
              {!isLoading && visibleRows.map((row) => {
                if (row.is_category) {
                  // Synthesised category header — clickable, mirrors
                  // legacy `service-bundles.js` collapse-by-category UX.
                  // Backend stamps `bundle_count` on each header so we
                  // don't have to count the children client-side.
                  const isCollapsed = collapsedCats.has(row.id);
                  const childCount = (row as unknown as { bundle_count?: number }).bundle_count ?? 0;
                  return (
                    <TableRow
                      key={`cat-${row.id}`}
                      className="cursor-pointer bg-surface/50 hover:bg-surface"
                      onClick={() => toggleCat(row.id)}
                    >
                      <TableCell className="py-2 pl-4" colSpan={7}>
                        <div className="flex items-center gap-2">
                          <ChevronDown
                            className={'size-3.5 text-fg-subtle transition-transform ' + (isCollapsed ? '-rotate-90' : '')}
                          />
                          <span className="text-12 font-semibold uppercase tracking-wider text-fg">
                            {row.name}
                          </span>
                          <span className="text-11p5 text-fg-subtle">
                            · {childCount} {childCount === 1 ? 'bundle' : 'bundles'}
                          </span>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                }
                return (
                <TableRow key={row.id}>
                  <TableCell className="py-2.5 pl-4">
                    <div className="min-w-0 pl-5">
                      <span className="truncate text-13 font-medium text-fg">{row.name}</span>
                    </div>
                  </TableCell>
                  <TableCell className="py-2.5 text-right nums-tabular text-12p5 text-fg-muted">
                    {row.sessions}
                  </TableCell>
                  <TableCell className="hidden py-2.5 text-right nums-tabular text-12p5 text-fg-subtle line-through lg:table-cell">
                    {row.regular_price}
                  </TableCell>
                  <TableCell className="py-2.5 text-right nums-tabular text-13 font-medium text-fg">
                    {row.price}
                  </TableCell>
                  <TableCell className="hidden py-2.5 text-right nums-tabular text-12p5 text-success xl:table-cell">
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
                    <RowActionsMenu
                      label={`Actions for ${row.name ?? 'row'}`}
                      actions={[
                        {
                          icon: Eye,
                          label: 'View',
                          onClick: () => setDetailId(row.id),
                        },
                        {
                          icon: row.active ? PowerOff : Power,
                          label: row.active ? 'Deactivate' : 'Activate',
                          hidden: !(perms.active || perms.inactive),
                          onClick: () => setStatusTarget(row),
                        },
                        {
                          icon: Pencil,
                          label: 'Edit',
                          hidden: perms.edit === false,
                          onClick: () => setEditId(row.id),
                        },
                        {
                          icon: Trash2,
                          label: 'Delete',
                          destructive: true,
                          hidden: perms.delete === false,
                          onClick: () => setDeleteTarget(row),
                        },
                      ]}
                    />
                  </TableCell>
                </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        <div className="divide-y divide-hairline/70 md:hidden">
          {isLoading && Array.from({ length: 4 }).map((_, i) => (
            <div key={`m-sk-${i}`} className="p-4"><Skeleton className="h-14 w-full" /></div>
          ))}
          {!isLoading && visibleRows.map((row) => {
            if (row.is_category) {
              const isCollapsed = collapsedCats.has(row.id);
              const childCount = (row as unknown as { bundle_count?: number }).bundle_count ?? 0;
              return (
                <button
                  key={`cat-${row.id}`}
                  type="button"
                  onClick={() => toggleCat(row.id)}
                  className="flex w-full items-center gap-2 bg-surface/50 px-4 py-2 text-left hover:bg-surface"
                >
                  <ChevronDown
                    className={'size-3.5 text-fg-subtle transition-transform ' + (isCollapsed ? '-rotate-90' : '')}
                  />
                  <span className="text-12 font-semibold uppercase tracking-wider text-fg">
                    {row.name}
                  </span>
                  <span className="text-11p5 text-fg-subtle">
                    · {childCount} {childCount === 1 ? 'bundle' : 'bundles'}
                  </span>
                </button>
              );
            }
            return (
            <div key={row.id} className="p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-14 font-medium text-fg">{row.name}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-12 text-fg-subtle">
                    <span>{row.sessions} sessions</span>
                    <span className="nums-tabular line-through">{row.regular_price}</span>
                    <span className="nums-tabular font-medium text-fg">{row.price}</span>
                    {row.you_save && (
                      <span className="nums-tabular text-success">save {row.you_save}</span>
                    )}
                    <span>{row.active ? 'Active' : 'Inactive'}</span>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <RowIconAction icon={Eye} label="View" onClick={() => setDetailId(row.id)} />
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
                    <RowIconAction icon={Trash2} label="Delete" destructive onClick={() => setDeleteTarget(row)} />
                  )}
                </div>
              </div>
            </div>
            );
          })}
        </div>

        {!isLoading && bundleCount === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <Search className="size-5" />
            </div>
            <h3 className="mt-4 text-14 font-medium text-fg">
              {hasFilters ? 'No bundles match your filters' : 'No bundles yet'}
            </h3>
            <p className="mt-1 max-w-xs text-12p5 text-fg-muted">
              {hasFilters
                ? 'Try clearing filters or adjusting your search.'
                : 'Bundle multiple services at a discounted price to offer as a package.'}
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
            Couldn’t load bundles: {(list.error as Error).message}
          </ErrorBox>
        )}

        {bundleCount > 0 && (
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

      <BundleFormDialog open={addOpen} onOpenChange={setAddOpen} />
      <BundleFormDialog
        bundleId={editId ?? undefined}
        open={editId !== null}
        onOpenChange={(o) => !o && setEditId(null)}
      />
      <BundleBulkCreateDialog open={bulkOpen} onOpenChange={setBulkOpen} />
      <BundleDetailDialog
        bundleId={detailId}
        open={detailId !== null}
        onOpenChange={(o) => !o && setDetailId(null)}
      />
      <BundleSortDialog open={sortOpen} onOpenChange={setSortOpen} />

      <Dialog open={deleteTarget !== null} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="max-w-md p-0 overflow-hidden">
          <DialogHero
            icon={Trash2}
            tone="danger"
            title="Delete bundle?"
            description={deleteTarget
              ? <>This will permanently remove <span className="font-medium text-fg">{deleteTarget.name}</span>. The server blocks deletion if any package or appointment still references this bundle.</>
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
          directions — copy + tone flip on the target's current state.
          Mirrors the Services screen. */}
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
            title={statusTarget?.active ? 'Deactivate bundle?' : 'Activate bundle?'}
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

