import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Crown,
  Loader2,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import { formatCurrency } from '@/lib/format';
import { FilterPill, RadioPicker } from '@/components/filters/filter-pill';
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
  useDeleteMembershipType,
  useMembershipTypesDatatable,
  useToggleMembershipTypeStatus,
  type MembershipTypeRow,
} from '@/lib/membership-types-api';
import { MembershipTypeFormDialog } from '@/components/membership-types/membership-type-form-dialog';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

/**
 * Membership Types — catalog page.
 *
 * Mirrors the Voucher Types layout: search + status filter, paginated
 * table, and a row-icon strip for activate/deactivate, edit, delete.
 * Status toggle and delete both open a confirmation dialog. Delete is
 * gracefully soft — the backend deactivates the type (and any membership
 * rows under it) when the type is in use, otherwise hard-deletes.
 */
export default function MembershipTypesPage() {
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [addOpen, setAddOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [statusTarget, setStatusTarget] = useState<MembershipTypeRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MembershipTypeRow | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, statusFilter, perPage]);

  const list = useMembershipTypesDatatable({
    page,
    perpage: perPage,
    search: debouncedSearch || undefined,
    status: statusFilter || undefined,
  });

  const toggleStatus = useToggleMembershipTypeStatus();
  const deleteRow = useDeleteMembershipType();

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
      toast.success(next === 1 ? 'Membership type activated.' : 'Membership type deactivated.');
      setStatusTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  const onConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteRow.mutateAsync(deleteTarget.id);
      toast.success('Membership type removed.');
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight">Membership Types</h1>
          {total > 0 && (
            <span className="text-[13px] text-fg-subtle nums-tabular">
              <span className="font-medium text-fg-muted">{total.toLocaleString()}</span> total
            </span>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {perms.create !== false && (
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="size-3.5" />
              <span className="hidden xs:inline">Add membership type</span>
              <span className="xs:hidden">Add</span>
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <div className="relative min-w-[220px] flex-1 basis-[260px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by name…"
            aria-label="Search membership types"
            className="h-9 w-full rounded-lg bg-elevated pl-9 pr-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          />
        </div>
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
              <TableHead className="h-10 pl-4 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Name
              </TableHead>
              <TableHead className="hidden h-10 w-[160px] md:table-cell text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Parent
              </TableHead>
              <TableHead className="h-10 w-[110px] text-end text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Period
              </TableHead>
              <TableHead className="h-10 w-[140px] text-end text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Amount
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
                <TableCell className="hidden py-2.5 md:table-cell"><Skeleton className="h-4 w-24" /></TableCell>
                <TableCell className="py-2.5 text-end"><Skeleton className="ml-auto h-4 w-16" /></TableCell>
                <TableCell className="py-2.5 text-end"><Skeleton className="ml-auto h-4 w-16" /></TableCell>
                <TableCell className="py-2.5"><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
                <TableCell />
              </TableRow>
            ))}
            {!list.isLoading && rows.map((row) => (
              <TableRow key={row.id} className="transition-colors hover:bg-surface/40">
                <TableCell className="py-2.5 pl-4">
                  <div className="flex items-center gap-2">
                    <div className="truncate text-[13px] font-medium text-fg">{row.name}</div>
                    {row.has_children && (
                      <Badge variant="brand" title="Other tiers renew into this one.">
                        Has children
                      </Badge>
                    )}
                  </div>
                </TableCell>
                <TableCell className="hidden py-2.5 text-[12.5px] text-fg-muted md:table-cell">
                  {row.parent_name && row.parent_name !== '-' ? row.parent_name : '—'}
                </TableCell>
                <TableCell className="py-2.5 text-end nums-tabular text-[12.5px] text-fg">
                  {row.period} {row.period === 1 ? 'month' : 'months'}
                </TableCell>
                <TableCell className="py-2.5 text-end nums-tabular text-[13px] text-fg">
                  {formatAmount(row.amount)}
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
                <TableCell colSpan={6} className="py-10 text-center">
                  <div className="mx-auto flex max-w-md flex-col items-center justify-center text-center">
                    <Crown className="size-5 text-fg-subtle" />
                    <div className="mt-2 text-[13px] font-medium text-fg">
                      {hasFilters ? 'No membership types match your filters.' : 'No membership types yet.'}
                    </div>
                    <div className="mt-1 text-[12px] text-fg-muted">
                      {hasFilters
                        ? 'Try clearing the search or status filter.'
                        : 'Create one with the Add membership type button.'}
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
      <MembershipTypeFormDialog open={addOpen} onOpenChange={setAddOpen} />
      <MembershipTypeFormDialog
        open={editId != null}
        onOpenChange={(o) => !o && setEditId(null)}
        membershipTypeId={editId}
      />

      {/* Status toggle confirm */}
      <Dialog open={!!statusTarget} onOpenChange={(o) => !o && !toggleStatus.isPending && setStatusTarget(null)}>
        <DialogContent className="max-w-sm p-0 overflow-hidden">
          <DialogHero
            icon={statusTarget?.active ? PowerOff : Power}
            tone={statusTarget?.active ? 'warning' : 'brand'}
            title={statusTarget?.active ? 'Deactivate membership type?' : 'Activate membership type?'}
            description={
              statusTarget
                ? statusTarget.active
                  ? `“${statusTarget.name}” will be hidden from the assignment dropdowns and any active memberships of this tier will be deactivated.`
                  : `“${statusTarget.name}” will appear in the assignment dropdowns and become available again.`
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
            title="Delete membership type?"
            description={
              deleteTarget
                ? `“${deleteTarget.name}” will be removed. If any patient already holds this membership, the tier is deactivated instead — patients keep their record but it goes inactive.`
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

function formatAmount(v: string | number | null | undefined): string {
  if (v == null || v === '') return '—';
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return String(v);
  return formatCurrency(n);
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
