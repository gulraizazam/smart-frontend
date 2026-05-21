import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  History,
  Loader2,
  Pencil,
  Plus,
  Tag,
  Ticket,
  Trash2,
  X,
} from 'lucide-react';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import { usePermissions } from '@/lib/permissions';
import { formatCurrency, initials } from '@/lib/format';
import { FilterPill, RadioPicker } from '@/components/filters/filter-pill';
import { ListSearchInput } from '@/components/ui/list-search-input';
import { DateRangePicker, formatDateRangeLabel } from '@/components/filters/date-range-picker';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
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
  useDeleteUserVoucher,
  useUserVouchersDatatable,
  type UserVoucherRow,
} from '@/lib/user-vouchers-api';
import { UserVoucherCreateDialog } from '@/components/vouchers/user-voucher-create-dialog';
import { UserVoucherEditDialog } from '@/components/vouchers/user-voucher-edit-dialog';
import { PatientVoucherHistoryDialog } from '@/components/patients/patient-voucher-history-dialog';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

/**
 * Vouchers — global list of every voucher issued to any patient.
 *
 * Backed by `POST /api/vouchers/datatable`. Visual parity with the
 * Consultations list: gradient avatar in the patient column, uppercase
 * column headers, hover-highlight rows, phone search + voucher type filter.
 */
export default function VouchersPage() {
  // Page-entry gate. Datatable and writes are also server-enforced; this
  // turns the API 403 into a clean no-permission card.
  const { has: hasPermission } = usePermissions();
  const canView = hasPermission('vouchers.list.view');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [voucherTypeFilter, setVoucherTypeFilter] = useState<string>('');
  const [issuedFrom, setIssuedFrom] = useState<string>('');
  const [issuedTo, setIssuedTo] = useState<string>('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UserVoucherRow | null>(null);
  const [historyFor, setHistoryFor] = useState<{
    patientId: number;
    userVoucherId: number;
    label: string;
  } | null>(null);

  // Debounce the search box so each keystroke doesn't fire a request.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, voucherTypeFilter, issuedFrom, issuedTo, perPage]);

  const list = useUserVouchersDatatable({
    page,
    perpage: perPage,
    // Unified `q` search — same engine the Patients / Plans / Treatments /
    // Consultations datatables use (PatientSearchService::applyPatientFilter
    // classifies and routes to id / phone_normalized / FT name).
    q: debouncedSearch || undefined,
    voucher_type: voucherTypeFilter ? Number(voucherTypeFilter) : undefined,
    created_from: issuedFrom || undefined,
    created_to: issuedTo || undefined,
  });

  const deleteMut = useDeleteUserVoucher();

  const rows = list.data?.data ?? [];
  const total = list.data?.meta?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const perms = list.data?.permissions ?? {};
  const filterValues = list.data?.filter_values ?? {};
  const voucherTypeOptions =
    filterValues.vouchers?.map((v) => ({ id: String(v.id), name: v.name })) ?? [];
  const hasFilters = !!(debouncedSearch || voucherTypeFilter || issuedFrom || issuedTo);

  const clearFilters = () => {
    setSearchInput('');
    setVoucherTypeFilter('');
    setIssuedFrom('');
    setIssuedTo('');
  };

  const onConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMut.mutateAsync(deleteTarget.id);
      toast.success('Voucher deleted.');
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Vouchers</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to view vouchers.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight">Vouchers</h1>
          {total > 0 && (
            <span className="text-[13px] text-fg-subtle nums-tabular">
              <span className="font-medium text-fg-muted">{total.toLocaleString()}</span> issued
            </span>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {perms.create !== false && (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="size-3.5" />
              <span className="hidden xs:inline">Issue voucher</span>
              <span className="xs:hidden">Issue</span>
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <ListSearchInput
          value={searchInput}
          onChange={setSearchInput}
          placeholder="Search by phone…"
          ariaLabel="Search vouchers by patient phone"
        />

        <FilterPill
          icon={CalendarDays}
          label="Issue date"
          value={formatDateRangeLabel(issuedFrom, issuedTo)}
          onClear={() => {
            setIssuedFrom('');
            setIssuedTo('');
          }}
          popoverWidth="w-[300px]"
          popover={
            <DateRangePicker
              from={issuedFrom}
              to={issuedTo}
              presets={['today', 'yesterday', 'last7days', 'thisweek', 'thismonth', 'lastmonth']}
              onChange={(from, to) => {
                setIssuedFrom(from);
                setIssuedTo(to);
              }}
            />
          }
        />

        <FilterPill
          icon={Tag}
          label="Voucher type"
          value={
            voucherTypeFilter
              ? voucherTypeOptions.find((o) => o.id === voucherTypeFilter)?.name
              : undefined
          }
          onClear={() => setVoucherTypeFilter('')}
          popover={
            <RadioPicker
              title="Voucher type"
              options={voucherTypeOptions}
              value={voucherTypeFilter}
              onChange={setVoucherTypeFilter}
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
                Patient
              </TableHead>
              <TableHead className="h-10 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Voucher type
              </TableHead>
              <TableHead className="h-10 w-[120px] text-end text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Total
              </TableHead>
              <TableHead className="hidden h-10 w-[120px] text-end text-[11px] font-semibold uppercase tracking-wide text-fg-subtle md:table-cell">
                Consumed
              </TableHead>
              <TableHead className="h-10 w-[140px] text-end text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Balance
              </TableHead>
              <TableHead className="hidden h-10 w-[180px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle xl:table-cell">
                Issued
              </TableHead>
              <TableHead className="h-10 w-[150px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading && Array.from({ length: 6 }).map((_, i) => (
              <TableRow key={`sk-${i}`}>
                <TableCell className="py-2.5 pl-4">
                  <div className="flex items-center gap-3">
                    <Skeleton className="size-8 rounded-full" />
                    <Skeleton className="h-4 w-32" />
                  </div>
                </TableCell>
                <TableCell className="py-2.5"><Skeleton className="h-4 w-40" /></TableCell>
                <TableCell className="py-2.5 text-end"><Skeleton className="ml-auto h-4 w-16" /></TableCell>
                <TableCell className="hidden py-2.5 text-end md:table-cell"><Skeleton className="ml-auto h-4 w-16" /></TableCell>
                <TableCell className="py-2.5 text-end"><Skeleton className="ml-auto h-5 w-20 rounded-full" /></TableCell>
                <TableCell className="hidden py-2.5 xl:table-cell"><Skeleton className="h-4 w-32" /></TableCell>
                <TableCell />
              </TableRow>
            ))}
            {!list.isLoading && rows.map((row) => {
              const total = toNumber(row.total_amount) ?? 0;
              const balance = toNumber(row.amount) ?? 0;
              const consumed = Math.max(0, total - balance);
              return (
                <TableRow key={row.id} className="transition-colors hover:bg-surface/40">
                  <TableCell className="py-2.5 pl-4">
                    <div className="flex items-center gap-3">
                      <Avatar className="size-8 shrink-0">
                        <AvatarFallback>{initials(row.name ?? '')}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <Link
                          to={`/patients/${row.patient_id}?tab=vouchers`}
                          className="block truncate text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan-hover hover:underline"
                        >
                          {row.name || `#${row.patient_id}`}
                        </Link>
                        {row.phone && (
                          <div className="mt-0.5 truncate text-[11.5px] text-fg-subtle nums-tabular">
                            {row.phone}
                          </div>
                        )}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="py-2.5 text-[13px] text-fg-muted">
                    <div className="truncate" title={row.voucher_type ?? undefined}>
                      {row.voucher_type || '—'}
                    </div>
                  </TableCell>
                  <TableCell className="py-2.5 text-end text-[12.5px] nums-tabular text-fg">
                    {formatCurrency(total)}
                  </TableCell>
                  <TableCell className="hidden py-2.5 text-end text-[12.5px] nums-tabular md:table-cell">
                    {consumed > 0 ? (
                      <span className="text-fg-muted">{formatCurrency(consumed)}</span>
                    ) : (
                      <span className="text-fg-subtle">—</span>
                    )}
                  </TableCell>
                  <TableCell className="py-2.5 text-end text-[12.5px] nums-tabular">
                    {consumed === 0 ? (
                      <Badge variant="success" dot>{formatCurrency(balance)}</Badge>
                    ) : balance <= 0 ? (
                      <Badge variant="neutral">Used up</Badge>
                    ) : (
                      <span className="font-medium text-fg">{formatCurrency(balance)}</span>
                    )}
                  </TableCell>
                  <TableCell className="hidden py-2.5 text-[12.5px] text-fg-muted xl:table-cell">
                    {row.created_at || '—'}
                  </TableCell>
                  <TableCell className="py-2.5 pr-3 text-end">
                    <div className="inline-flex items-center gap-1">
                      <RowIconAction
                        icon={History}
                        label="History"
                        onClick={() =>
                          setHistoryFor({
                            patientId: row.patient_id,
                            userVoucherId: row.id,
                            label: row.voucher_type || `#${row.id}`,
                          })
                        }
                      />
                      {row.can_edit && perms.edit !== false && (
                        <RowIconAction
                          icon={Pencil}
                          label="Edit"
                          onClick={() => setEditId(row.id)}
                        />
                      )}
                      {row.can_delete && perms.delete !== false && (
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
                <TableCell colSpan={7} className="py-10 text-center">
                  <div className="mx-auto flex max-w-md flex-col items-center justify-center text-center">
                    <Ticket className="size-5 text-fg-subtle" />
                    <div className="mt-2 text-[13px] font-medium text-fg">
                      {hasFilters ? 'No vouchers match your filters.' : 'No vouchers issued yet.'}
                    </div>
                    <div className="mt-1 text-[12px] text-fg-muted">
                      {hasFilters
                        ? 'Try clearing the search or filter.'
                        : 'Issue one with the button above, or assign from a patient profile.'}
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

      <UserVoucherCreateDialog open={createOpen} onOpenChange={setCreateOpen} />
      <UserVoucherEditDialog
        userVoucherId={editId}
        open={editId != null}
        onOpenChange={(o) => !o && setEditId(null)}
      />
      <PatientVoucherHistoryDialog
        patientId={historyFor?.patientId ?? 0}
        userVoucherId={historyFor?.userVoucherId ?? null}
        title={historyFor?.label}
        onClose={() => setHistoryFor(null)}
      />

      <Dialog open={!!deleteTarget} onOpenChange={(o) => !o && !deleteMut.isPending && setDeleteTarget(null)}>
        <DialogContent className="max-w-sm p-0 overflow-hidden">
          <DialogHero
            icon={Trash2}
            tone="danger"
            title="Delete voucher?"
            description={
              deleteTarget
                ? `“${deleteTarget.voucher_type}” for ${deleteTarget.name} will be removed. Blocked if already applied to any package.`
                : 'Confirm to delete.'
            }
          />
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button variant="secondary" size="sm" onClick={() => setDeleteTarget(null)} disabled={deleteMut.isPending}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={onConfirmDelete} disabled={deleteMut.isPending}>
              {deleteMut.isPending && <Loader2 className="size-3.5 animate-spin" />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function toNumber(v: unknown): number | null {
  if (v == null) return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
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
