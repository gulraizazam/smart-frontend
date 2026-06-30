import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpDown,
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
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { useDataTable } from '@/lib/use-data-table';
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
import { LeadStatusFormDialog } from '@/components/lead-statuses/lead-status-form-dialog';
import { LeadStatusesSortDialog } from '@/components/lead-statuses/lead-statuses-sort-dialog';

/** LeadStatusResource → datatable row shape. Booleans and parent_id are
 *  pre-transformed for display ("Yes"/"No" and parent name). The edit
 *  endpoint uses LeadStatusFormResource with raw values, so the dialog
 *  handles its own deserialisation — this type is for the list only. */
type LeadStatusRow = {
  id: number;
  name: string;
  parent_id: string; // parent NAME (or "-")
  is_default: 'Yes' | 'No';
  is_booked?: 'Yes' | 'No';
  is_arrived: 'Yes' | 'No';
  is_converted: 'Yes' | 'No';
  is_junk: 'Yes' | 'No';
  is_comment: 'Yes' | 'No';
  sort_no: number;
  active: boolean | number;
};

type LeadStatusPermissions = {
  create?: boolean;
  edit?: boolean;
  delete?: boolean;
  active?: boolean;
  inactive?: boolean;
  sort?: boolean;
};

export default function LeadStatusesPage() {
  const qc = useQueryClient();
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput.trim(), 300);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [addOpen, setAddOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<LeadStatusRow | null>(null);
  const [toggleTarget, setToggleTarget] = useState<LeadStatusRow | null>(null);
  const [sortOpen, setSortOpen] = useState(false);

  const dt = useDataTable<LeadStatusRow, LeadStatusPermissions>({
    feature: 'lead-statuses',
    endpoint: '/api/lead_statuses/datatable',
    search: {
      name: debouncedSearch || undefined,
      status: statusFilter || undefined,
    },
    filterDeps: [debouncedSearch, statusFilter],
  });
  const { rows, total, totalPages, page, perPage, setPage, setPerPage, isLoading } = dt;
  const list = dt.query;
  const perms = dt.permissions ?? {};
  const hasFilters = !!(debouncedSearch || statusFilter);

  // Optimistic toggle — flip the row's active flag in every cached page
  // before the request lands so the UI feels instant. Snapshot every
  // matching page in case the server rejects the change and we need to
  // rollback. onSettled re-validates against the server in the
  // background so any drift (e.g. server-side audit-trail-driven side
  // effects) reconciles.
  const toggleStatus = useMutation({
    mutationFn: ({ id, active }: { id: number; active: 0 | 1 }) =>
      api.post('/api/lead_statuses/status', { id, status: active }),
    onMutate: async ({ id, active }) => {
      await qc.cancelQueries({ queryKey: ['lead-statuses', 'datatable'] });
      const snapshots = qc.getQueriesData<{ data: LeadStatusRow[] }>({
        queryKey: ['lead-statuses', 'datatable'],
      });
      qc.setQueriesData<{ data: LeadStatusRow[] }>(
        { queryKey: ['lead-statuses', 'datatable'] },
        (prev) =>
          prev
            ? { ...prev, data: prev.data.map((r) => (r.id === id ? { ...r, active } : r)) }
            : prev,
      );
      return { snapshots };
    },
    onError: (_err, _vars, ctx) => {
      ctx?.snapshots.forEach(([key, value]) => {
        qc.setQueryData(key, value);
      });
    },
    onSuccess: () => {
      setToggleTarget(null);
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['lead-statuses', 'datatable'] });
    },
  });

  const deleteRow = useMutation({
    mutationFn: (id: number) => api.delete(`/api/lead_statuses/${id}`),
    onSuccess: () => {
      setDeleteTarget(null);
      qc.invalidateQueries({ queryKey: ['lead-statuses', 'datatable'] });
    },
  });

  const clearFilters = () => {
    setSearchInput('');
    setStatusFilter('');
  };

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight">Lead Statuses</h1>
          {total > 0 && (
            <span className="text-13 text-fg-subtle nums-tabular">
              <span className="font-medium text-fg-muted">{total.toLocaleString()}</span> total
            </span>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {perms.sort !== false && (
            <Button variant="secondary" size="sm" onClick={() => setSortOpen(true)}>
              <ArrowUpDown className="size-3.5" /> Reorder
            </Button>
          )}
          {perms.create !== false && (
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="size-3.5" />
              <span className="hidden xs:inline sm:inline">Add status</span>
              <span className="xs:hidden sm:hidden">Add</span>
            </Button>
          )}
        </div>
      </div>

      <DataTableToolbar
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        searchPlaceholder="Search by name…"
        searchAriaLabel="Search lead statuses"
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
              <TableRow className="border-b border-hairline">
                <TableHead className="w-[26%] pl-4 text-11 font-semibold uppercase tracking-wide text-fg-subtle">Name</TableHead>
                <TableHead className="hidden w-[18%] text-11 font-semibold uppercase tracking-wide text-fg-subtle lg:table-cell">Parent</TableHead>
                <TableHead className="w-[36%] text-11 font-semibold uppercase tracking-wide text-fg-subtle">Flags</TableHead>
                <TableHead className="w-[12%] text-11 font-semibold uppercase tracking-wide text-fg-subtle">Status</TableHead>
                <TableHead className="w-[140px] pr-3 text-end" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-full max-w-[200px]" /></TableCell>
                  <TableCell className="hidden py-2.5 lg:table-cell"><Skeleton className="h-4 w-20" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-full max-w-[200px]" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
              {!isLoading && rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="py-2.5 pl-4">
                    <div className="text-13 font-medium text-fg">{row.name}</div>
                  </TableCell>
                  <TableCell className="hidden py-2.5 text-12p5 text-fg-muted lg:table-cell">
                    {row.parent_id}
                  </TableCell>
                  <TableCell className="py-2.5">
                    <FlagBadges row={row} />
                  </TableCell>
                  <TableCell className="py-2.5">
                    {row.active ? (
                      <Badge variant="success" dot>Active</Badge>
                    ) : (
                      <Badge variant="neutral" dot>Inactive</Badge>
                    )}
                  </TableCell>
                  <TableCell className="py-2.5 pr-3 text-end">
                    <RowActionsMenu
                      label={`Actions for ${row.name ?? 'lead status'}`}
                      actions={[
                        {
                          icon: row.active ? PowerOff : Power,
                          label: row.active ? 'Deactivate' : 'Activate',
                          hidden: !(perms.active || perms.inactive),
                          onClick: () => setToggleTarget(row),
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
              ))}
            </TableBody>
          </Table>
        </div>

        <div className="divide-y divide-hairline/70 md:hidden">
          {isLoading && Array.from({ length: 4 }).map((_, i) => (
            <div key={`m-sk-${i}`} className="p-4"><Skeleton className="h-12 w-full" /></div>
          ))}
          {!isLoading && rows.map((row) => (
            <div key={row.id} className="p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-14 font-medium text-fg">{row.name}</div>
                  <div className="mt-0.5 text-11p5 text-fg-subtle">Parent: {row.parent_id}</div>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <RowIconAction
                    icon={row.active ? PowerOff : Power}
                    label={row.active ? 'Deactivate' : 'Activate'}
                    onClick={() => setToggleTarget(row)}
                  />
                  <RowIconAction icon={Pencil} label="Edit" onClick={() => setEditId(row.id)} />
                  <RowIconAction icon={Trash2} label="Delete" destructive onClick={() => setDeleteTarget(row)} />
                </div>
              </div>
              <div className="mt-2">
                <FlagBadges row={row} />
              </div>
            </div>
          ))}
        </div>

        {!isLoading && rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <Search className="size-5" />
            </div>
            <h3 className="mt-4 text-14 font-medium text-fg">
              {hasFilters ? 'No lead statuses match your filters' : 'No lead statuses yet'}
            </h3>
            <p className="mt-1 max-w-xs text-12p5 text-fg-muted">
              {hasFilters
                ? 'Try clearing filters or adjusting your search.'
                : 'Add your first lead status to start tracking lead lifecycle stages.'}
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
            Couldn’t load lead statuses: {list.error.message}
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

      <LeadStatusesSortDialog open={sortOpen} onOpenChange={setSortOpen} />
      <LeadStatusFormDialog mode="create" open={addOpen} onOpenChange={setAddOpen} />
      <LeadStatusFormDialog
        mode="edit"
        statusId={editId ?? undefined}
        open={editId !== null}
        onOpenChange={(o) => !o && setEditId(null)}
      />

      <Dialog
        open={toggleTarget !== null}
        onOpenChange={(o) => !o && !toggleStatus.isPending && setToggleTarget(null)}
      >
        <DialogContent className="max-w-sm p-0 overflow-hidden">
          <DialogHero
            icon={toggleTarget?.active ? PowerOff : Power}
            tone={toggleTarget?.active ? 'warning' : 'brand'}
            title={toggleTarget?.active ? 'Deactivate lead status?' : 'Activate lead status?'}
            description={toggleTarget
              ? (
                <>
                  <span className="font-medium text-fg">{toggleTarget.name}</span>{' '}
                  will be {toggleTarget.active ? 'deactivated' : 'activated'}.
                  {toggleTarget.active
                    ? ' Existing leads keep their current status, but operators will no longer be able to assign it to new leads.'
                    : ' Operators will be able to assign it to leads again.'}
                </>
              )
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
              onClick={() => setToggleTarget(null)}
              disabled={toggleStatus.isPending}
            >
              Cancel
            </Button>
            <Button
              variant={toggleTarget?.active ? 'danger' : 'primary'}
              size="sm"
              onClick={() =>
                toggleTarget &&
                toggleStatus.mutate({ id: toggleTarget.id, active: toggleTarget.active ? 0 : 1 })
              }
              disabled={toggleStatus.isPending}
            >
              {toggleStatus.isPending && <Spinner />}
              {toggleTarget?.active ? 'Deactivate' : 'Activate'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteTarget !== null} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="max-w-sm p-0 overflow-hidden">
          <DialogHero
            icon={Trash2}
            tone="danger"
            title="Delete lead status?"
            description={deleteTarget
              ? <>This will permanently remove <span className="font-medium text-fg">{deleteTarget.name}</span>. The server blocks deletion if any child statuses reference this one as their parent.</>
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

function FlagBadges({ row }: { row: LeadStatusRow }) {
  const flags: Array<{ key: string; label: string; on: boolean; tone: 'brand' | 'success' | 'warning' | 'danger' | 'neutral' }> = [
    { key: 'is_default', label: 'Default', on: row.is_default === 'Yes', tone: 'brand' },
    { key: 'is_booked', label: 'Booked', on: row.is_booked === 'Yes', tone: 'warning' },
    { key: 'is_arrived', label: 'Arrived', on: row.is_arrived === 'Yes', tone: 'warning' },
    { key: 'is_converted', label: 'Converted', on: row.is_converted === 'Yes', tone: 'success' },
    { key: 'is_junk', label: 'Junk', on: row.is_junk === 'Yes', tone: 'danger' },
  ];
  const active = flags.filter((f) => f.on);
  if (active.length === 0) {
    return <span className="text-12 text-fg-subtle">—</span>;
  }
  return (
    <div className="flex flex-wrap gap-1">
      {active.map((f) => (
        <Badge key={f.key} variant={f.tone}>{f.label}</Badge>
      ))}
    </div>
  );
}
