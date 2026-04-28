import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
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
  UserCheck,
  X,
} from 'lucide-react';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import { FilterPill, ComboPicker, RadioPicker } from '@/components/filters/filter-pill';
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
  useDeleteMembership,
  useMembershipsDatatable,
  useToggleMembershipStatus,
  type MembershipRow,
} from '@/lib/memberships-api';
import { MembershipFormDialog } from '@/components/memberships/membership-form-dialog';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

const STATUS_OPTIONS = [
  { id: 'active', name: 'Active (assigned + valid)' },
  { id: 'inactive', name: 'Inactive (unassigned)' },
  { id: 'expired', name: 'Expired' },
];

const ASSIGNED_OPTIONS = [
  { id: '1', name: 'Assigned' },
  { id: '0', name: 'Unassigned' },
];

/**
 * Memberships — global membership-code catalog.
 *
 * Backend already returns the type **name** under `membership_type_id`
 * for display, plus `_raw` with the FK. Status filter has 3 buckets
 * (active/inactive/expired); assignment filter is a separate boolean
 * (assigned vs unassigned, regardless of expiry). Cancel + student-
 * verification are out of scope for the catalog page; they live next to
 * the patient profile.
 */
export default function MembershipsPage() {
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [assignedFilter, setAssignedFilter] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<string>('');
  const [addOpen, setAddOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [statusTarget, setStatusTarget] = useState<MembershipRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MembershipRow | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, statusFilter, assignedFilter, typeFilter, perPage]);

  const list = useMembershipsDatatable({
    page,
    perpage: perPage,
    code: debouncedSearch || undefined,
    status: statusFilter || undefined,
    assigned: assignedFilter || undefined,
    membership_type_id: typeFilter ? Number(typeFilter) : undefined,
  });

  const toggleStatus = useToggleMembershipStatus();
  const deleteRow = useDeleteMembership();

  const rows = list.data?.data ?? [];
  const total = list.data?.meta?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const perms = list.data?.permissions ?? {};
  const filterValues = list.data?.filter_values ?? {};

  const typeOptions = useMemo(
    () =>
      Object.entries(filterValues.membershipType ?? {}).map(([id, name]) => ({
        id,
        name: String(name),
      })),
    [filterValues.membershipType],
  );

  const hasFilters = !!(debouncedSearch || statusFilter || assignedFilter || typeFilter);

  const clearFilters = () => {
    setSearchInput('');
    setStatusFilter('');
    setAssignedFilter('');
    setTypeFilter('');
  };

  const onConfirmStatus = async () => {
    if (!statusTarget) return;
    const next: 0 | 1 = statusTarget.active ? 0 : 1;
    try {
      await toggleStatus.mutateAsync({ id: statusTarget.id, active: next });
      toast.success(next === 1 ? 'Membership activated.' : 'Membership deactivated.');
      setStatusTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  const onConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteRow.mutateAsync(deleteTarget.id);
      toast.success('Membership deleted.');
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight">Memberships</h1>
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
              <span className="hidden xs:inline">Add membership</span>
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
            placeholder="Search by code…"
            aria-label="Search memberships by code"
            className="h-9 w-full rounded-lg bg-elevated pl-9 pr-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          />
        </div>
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
        <FilterPill
          icon={UserCheck}
          label="Assignment"
          value={ASSIGNED_OPTIONS.find((o) => o.id === assignedFilter)?.name}
          onClear={() => setAssignedFilter('')}
          popover={
            <RadioPicker
              title="Assignment"
              options={ASSIGNED_OPTIONS}
              value={assignedFilter}
              onChange={setAssignedFilter}
            />
          }
        />
        <FilterPill
          icon={Crown}
          label="Type"
          value={typeOptions.find((o) => o.id === typeFilter)?.name}
          onClear={() => setTypeFilter('')}
          popover={
            <ComboPicker
              title="Membership type"
              options={typeOptions}
              value={typeFilter}
              onChange={setTypeFilter}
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
                Code
              </TableHead>
              <TableHead className="h-10 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Type
              </TableHead>
              <TableHead className="h-10 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Patient
              </TableHead>
              <TableHead className="hidden h-10 w-[180px] md:table-cell text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Validity
              </TableHead>
              <TableHead className="h-10 w-[110px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Status
              </TableHead>
              <TableHead className="h-10 w-[150px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading && Array.from({ length: 6 }).map((_, i) => (
              <TableRow key={`sk-${i}`}>
                <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-24" /></TableCell>
                <TableCell className="py-2.5"><Skeleton className="h-4 w-32" /></TableCell>
                <TableCell className="py-2.5"><Skeleton className="h-4 w-40" /></TableCell>
                <TableCell className="hidden py-2.5 md:table-cell"><Skeleton className="h-4 w-32" /></TableCell>
                <TableCell className="py-2.5"><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
                <TableCell />
              </TableRow>
            ))}
            {!list.isLoading && rows.map((row) => {
              const isAssigned = row.patient && row.patient !== 'N/A';
              const expired = isExpired(row.end_date);
              return (
                <TableRow key={row.id} className="transition-colors hover:bg-surface/40">
                  <TableCell className="py-2.5 pl-4">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[12.5px] font-medium text-fg tracking-wide">
                        {row.code}
                      </span>
                      {row.is_student_membership && (
                        <Badge variant="warning">Student</Badge>
                      )}
                    </div>
                    {/* Referral chain shown as a subtitle, not a chip — the
                        legacy admin's addReferral flow inserts referral
                        rows with the SAME code as the parent, so the chip
                        previously read as "every recent membership is a
                        referral" on the first page. The subtitle exposes the
                        relationship only when the parent code is genuinely
                        different from this row's own code, which is the
                        only case where the link is informative. */}
                    {row.parent_membership_code && row.parent_membership_code !== row.code && (
                      <div className="mt-0.5 text-[11.5px] text-fg-subtle">
                        Referred from <span className="font-mono">{row.parent_membership_code}</span>
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="py-2.5 text-[13px] text-fg">
                    <span className="truncate" title={row.membership_type_id}>
                      {row.membership_type_id || '—'}
                    </span>
                  </TableCell>
                  <TableCell className="py-2.5 text-[13px]">
                    {isAssigned ? (
                      <Link
                        to={`/patients/${row.patient_id}`}
                        className="text-fg transition-colors hover:text-accent-cyan-hover hover:underline"
                      >
                        {row.patient}
                      </Link>
                    ) : (
                      <span className="text-fg-subtle">Unassigned</span>
                    )}
                  </TableCell>
                  <TableCell className="hidden py-2.5 text-[12.5px] text-fg-muted md:table-cell">
                    {row.start_date || row.end_date
                      ? `${row.start_date ?? '—'} → ${row.end_date ?? '—'}`
                      : '—'}
                  </TableCell>
                  <TableCell className="py-2.5">
                    {expired && isAssigned ? (
                      <Badge variant="warning">Expired</Badge>
                    ) : row.active ? (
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
              );
            })}
            {!list.isLoading && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="py-10 text-center">
                  <div className="mx-auto flex max-w-md flex-col items-center justify-center text-center">
                    <Crown className="size-5 text-fg-subtle" />
                    <div className="mt-2 text-[13px] font-medium text-fg">
                      {hasFilters ? 'No memberships match your filters.' : 'No memberships yet.'}
                    </div>
                    <div className="mt-1 text-[12px] text-fg-muted">
                      {hasFilters
                        ? 'Try clearing the search or filters.'
                        : 'Create one with the Add membership button.'}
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

      <MembershipFormDialog open={addOpen} onOpenChange={setAddOpen} />
      <MembershipFormDialog
        open={editId != null}
        onOpenChange={(o) => !o && setEditId(null)}
        membershipId={editId}
      />

      {/* Status toggle confirm */}
      <Dialog open={!!statusTarget} onOpenChange={(o) => !o && !toggleStatus.isPending && setStatusTarget(null)}>
        <DialogContent className="max-w-sm p-0 overflow-hidden">
          <DialogHero
            icon={statusTarget?.active ? PowerOff : Power}
            tone={statusTarget?.active ? 'warning' : 'brand'}
            title={statusTarget?.active ? 'Deactivate membership?' : 'Activate membership?'}
            description={
              statusTarget
                ? statusTarget.active
                  ? `Code “${statusTarget.code}” will be marked inactive. The patient (if any) keeps the record but membership privileges are paused.`
                  : `Code “${statusTarget.code}” will be marked active and become usable again.`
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
            title="Delete membership?"
            description={
              deleteTarget
                ? `Code “${deleteTarget.code}” will be permanently removed. This will fail server-side if the code is currently assigned to a patient.`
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

function isExpired(endDate: string | null): boolean {
  if (!endDate) return false;
  const t = Date.parse(endDate);
  if (Number.isNaN(t)) return false;
  return t < Date.now();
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
