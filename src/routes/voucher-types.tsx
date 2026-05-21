import { useEffect, useState } from 'react';
import { keepPreviousData } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Tag,
  Ticket,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import { usePermissions } from '@/lib/permissions';
import { FilterPill, RadioPicker } from '@/components/filters/filter-pill';
import { ListPageHeader } from '@/components/ui/list-page-header';
import { ListSearchInput } from '@/components/ui/list-search-input';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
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
  useDeleteVoucherType,
  useToggleVoucherTypeStatus,
  useVoucherTypesDatatable,
  type VoucherTypeRow,
} from '@/lib/voucher-types-api';
import { VoucherTypeFormDialog } from '@/components/voucher-types/voucher-type-form-dialog';
import { VoucherTypeAllocationsDialog } from '@/components/voucher-types/voucher-type-allocations-dialog';
import { UserVoucherCreateDialog } from '@/components/vouchers/user-voucher-create-dialog';

/**
 * Voucher Types — paginated catalog. The action column hosts edit /
 * allocations / status toggle / delete. Status toggle is optimistic via
 * the dedicated /status endpoint; delete is blocked server-side when the
 * type is already issued to any patient.
 */

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

export default function VoucherTypesPage() {
  // Page-entry gate. Datatable and writes are also server-enforced; this
  // turns the API 403 into a clean no-permission card.
  const { has: hasPermission } = usePermissions();
  const canView = hasPermission('voucher_types.list.view');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [addOpen, setAddOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [allocateId, setAllocateId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VoucherTypeRow | null>(null);
  const [statusTarget, setStatusTarget] = useState<VoucherTypeRow | null>(null);
  const [issueTarget, setIssueTarget] = useState<VoucherTypeRow | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, statusFilter, perPage]);

  const list = useVoucherTypesDatatable({
    page,
    perpage: perPage,
    search: debouncedSearch || undefined,
    status: statusFilter || undefined,
  });
  // keepPreviousData smooths pagination/filter changes.
  // We attach via useQuery option indirectly — done in the hook.
  void keepPreviousData;

  const toggleStatus = useToggleVoucherTypeStatus();
  const deleteRow = useDeleteVoucherType();

  const rows = list.data?.data ?? [];
  const meta = list.data?.meta;
  const total = meta?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const perms = list.data?.permissions ?? {};
  const hasFilters = !!(debouncedSearch || statusFilter);

  const clearFilters = () => {
    setSearchInput('');
    setStatusFilter('');
  };

  const onConfirmStatus = async () => {
    if (!statusTarget) return;
    const next: 0 | 1 = statusTarget.active ? 0 : 1;
    try {
      await toggleStatus.mutateAsync({ id: statusTarget.id, active: next });
      toast.success(next === 1 ? 'Voucher type activated.' : 'Voucher type deactivated.');
      setStatusTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  const onDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteRow.mutateAsync(deleteTarget.id);
      toast.success('Voucher type deleted.');
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Voucher Types</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to view voucher types.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader
        title="Voucher Types"
        total={total}
        actions={
          perms.create !== false ? (
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="size-3.5" />
              <span className="hidden xs:inline">Add voucher type</span>
              <span className="xs:hidden">Add</span>
            </Button>
          ) : null
        }
      />

      <div className="flex flex-wrap items-center gap-1.5">
        <ListSearchInput
          value={searchInput}
          onChange={setSearchInput}
          placeholder="Search by name…"
          ariaLabel="Search voucher types"
        />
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

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="pl-4">Name</TableHead>
              <TableHead className="w-[140px] text-end">Default amount</TableHead>
              <TableHead className="hidden w-[220px] lg:table-cell">Validity</TableHead>
              <TableHead className="w-[110px]">Status</TableHead>
              <TableHead className="w-[210px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading && Array.from({ length: 6 }).map((_, i) => (
              <TableRow key={`sk-${i}`}>
                <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-full max-w-[280px]" /></TableCell>
                <TableCell className="py-2.5 text-end"><Skeleton className="ml-auto h-4 w-16" /></TableCell>
                <TableCell className="hidden py-2.5 lg:table-cell"><Skeleton className="h-4 w-32" /></TableCell>
                <TableCell className="py-2.5"><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
                <TableCell />
              </TableRow>
            ))}
            {!list.isLoading && rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="py-2.5 pl-4">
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
                    <div className="truncate text-[13px] font-medium text-fg">{row.name}</div>
                  )}
                </TableCell>
                <TableCell className="py-2.5 text-end nums-tabular text-[13px] text-fg">
                  {formatAmount(row)}
                </TableCell>
                <TableCell className="hidden py-2.5 text-[12.5px] text-fg-muted lg:table-cell">
                  {(row.start || row.end) ? `${row.start ?? '—'} → ${row.end ?? '—'}` : '—'}
                </TableCell>
                <TableCell className="py-2.5">
                  {row.active ? (
                    <Badge variant="success" dot>Active</Badge>
                  ) : (
                    <Badge variant="neutral">Inactive</Badge>
                  )}
                </TableCell>
                <TableCell className="py-2.5 pr-3 text-end">
                  <div className="flex items-center justify-end gap-0.5">
                    {(row.active ? perms.inactive : perms.active) !== false && (
                      <RowIconAction
                        icon={row.active ? PowerOff : Power}
                        label={row.active ? 'Deactivate' : 'Activate'}
                        onClick={() => setStatusTarget(row)}
                      />
                    )}
                    {row.active && perms.assign !== false && (
                      <RowIconAction
                        icon={UserPlus}
                        label="Issue to patient"
                        onClick={() => setIssueTarget(row)}
                      />
                    )}
                    {perms.allocate !== false && (
                      <RowIconAction
                        icon={Layers}
                        label="Allocations"
                        onClick={() => setAllocateId(row.id)}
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
            ))}
            {!list.isLoading && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="py-10 text-center">
                  <div className="mx-auto flex max-w-md flex-col items-center justify-center text-center">
                    <Ticket className="size-5 text-fg-subtle" />
                    <div className="mt-2 text-[13px] font-medium text-fg">
                      {hasFilters ? 'No voucher types match your filters.' : 'No voucher types yet.'}
                    </div>
                    <div className="mt-1 text-[12px] text-fg-muted">
                      {hasFilters
                        ? 'Try clearing the search or status filter.'
                        : 'Create one with the Add voucher type button.'}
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
      <VoucherTypeFormDialog open={addOpen} onOpenChange={setAddOpen} />
      <VoucherTypeFormDialog
        open={editId != null}
        onOpenChange={(o) => !o && setEditId(null)}
        voucherId={editId}
      />
      <UserVoucherCreateDialog
        open={issueTarget != null}
        onOpenChange={(o) => !o && setIssueTarget(null)}
        voucherType={
          issueTarget
            ? {
                id: issueTarget.id,
                name: issueTarget.name,
                amount:
                  issueTarget.amount != null && issueTarget.amount !== ''
                    ? Number(issueTarget.amount)
                    : null,
              }
            : undefined
        }
      />
      <VoucherTypeAllocationsDialog
        open={allocateId != null}
        onOpenChange={(o) => !o && setAllocateId(null)}
        voucherId={allocateId}
      />

      {/* Status toggle confirm */}
      <Dialog open={!!statusTarget} onOpenChange={(o) => !o && !toggleStatus.isPending && setStatusTarget(null)}>
        <DialogContent className="max-w-sm p-0 overflow-hidden">
          <DialogHero
            icon={statusTarget?.active ? PowerOff : Power}
            tone={statusTarget?.active ? 'warning' : 'brand'}
            title={statusTarget?.active ? 'Deactivate voucher type?' : 'Activate voucher type?'}
            description={
              statusTarget
                ? statusTarget.active
                  ? `“${statusTarget.name}” will be hidden from the issue dropdown and can no longer be assigned to patients. Existing issued vouchers stay intact.`
                  : `“${statusTarget.name}” will appear in the issue dropdown and operators can assign it to patients again.`
                : 'Confirm to continue.'
            }
          />
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button variant="secondary" size="sm" onClick={() => setStatusTarget(null)} disabled={toggleStatus.isPending}>
              Cancel
            </Button>
            <Button
              variant={statusTarget?.active ? 'secondary' : 'primary'}
              size="sm"
              onClick={onConfirmStatus}
              disabled={toggleStatus.isPending}
              className={statusTarget?.active ? 'text-danger' : undefined}
            >
              {toggleStatus.isPending && <Loader2 className="size-3.5 animate-spin" />}
              {statusTarget?.active ? 'Deactivate' : 'Activate'}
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
            title="Delete voucher type?"
            description={
              deleteTarget
                ? `“${deleteTarget.name}” will be removed. This is blocked if the type is already issued to any patient.`
                : 'Confirm to delete.'
            }
          />
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button variant="secondary" size="sm" onClick={() => setDeleteTarget(null)} disabled={deleteRow.isPending}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={onDelete} disabled={deleteRow.isPending}>
              {deleteRow.isPending && <Loader2 className="size-3.5 animate-spin" />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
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

function formatAmount(row: VoucherTypeRow): string {
  if (row.amount == null || row.amount === '') return '—';
  const n = Number(row.amount);
  if (!Number.isFinite(n)) return String(row.amount);
  if (n === 0) return '—';
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
