import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  CalendarCheck,
  CalendarX,
  ChevronLeft,
  ChevronRight,
  Eye,
  Loader2,
  Search,
  Tag,
  X,
} from 'lucide-react';
import { FilterPill, RadioPicker } from '@/components/filters/filter-pill';
import { DateRangePicker, formatDateRangeLabel } from '@/components/filters/date-range-picker';
import { AddFilterMenu } from '@/components/filters/add-filter-menu';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { LeaveDetailDialog } from '@/components/hr/leave-detail-dialog';
import { LeaveRejectDialog } from '@/components/hr/leave-reject-dialog';
import type { LeaveDatatableResponse } from '@/components/hr/leave-types';
import { useAppDispatch, useAppSelector } from '@/store';
import {
  clearFilters,
  closeDialog,
  openDialog,
  setDateRange,
  setFilter,
  setPage,
  setPerPage,
  setSort,
  type HrLeaveStatus,
} from '@/store/hr-leaves-slice';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

type SecondaryKey = 'employeeName' | 'dateRange';

export default function HrLeavesPage() {
  const qc = useQueryClient();
  const dispatch = useAppDispatch();
  const { filters, page, perPage, sort, dialog } = useAppSelector((s) => s.hrLeaves);
  const { has } = usePermissions();

  const [nameInput, setNameInput] = useState(filters.employeeName);
  useEffect(() => {
    const t = setTimeout(() => {
      if (nameInput !== filters.employeeName) {
        dispatch(setFilter({ key: 'employeeName', value: nameInput.trim() }));
      }
    }, 300);
    return () => clearTimeout(t);
  }, [nameInput, filters.employeeName, dispatch]);

  // Which secondary pills are visible — local state, not enough to merit a
  // slice field since the leaves page has only two secondaries.
  const [revealed, setRevealed] = useState<SecondaryKey[]>(() => {
    const out: SecondaryKey[] = [];
    if (filters.employeeName) out.push('employeeName');
    if (filters.dateFrom || filters.dateTo) out.push('dateRange');
    return out;
  });

  const query = useQuery({
    queryKey: [
      'hr-leaves',
      'datatable',
      page,
      perPage,
      filters.employeeName,
      filters.status,
      filters.leaveTypeId,
      filters.dateFrom,
      filters.dateTo,
      sort.field,
      sort.dir,
    ],
    placeholderData: keepPreviousData,
    queryFn: () =>
      api.post<LeaveDatatableResponse>(
        '/api/hr/leave-applications/datatable',
        {
          pagination: { page, perpage: perPage },
          sort: { field: sort.field, sort: sort.dir },
          query: {
            search: {
              ...(filters.employeeName ? { employee_name: filters.employeeName } : {}),
              ...(filters.status ? { status: filters.status } : {}),
              ...(filters.leaveTypeId ? { leave_type_id: filters.leaveTypeId } : {}),
              ...(filters.dateFrom && filters.dateTo
                ? { date_from: filters.dateFrom, date_to: filters.dateTo }
                : {}),
            },
          },
        },
        { raw: true },
      ),
  });

  const rows = query.data?.data ?? [];
  const meta = query.data?.meta;
  const total = meta?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const perms = query.data?.permissions ?? {};
  const filterValues = query.data?.filter_values;

  const canApprove = has('hr_leave_approve') && perms.approve !== false;

  const statusOptions = useMemo(() => {
    const raw = filterValues?.statuses ?? {
      pending: 'Pending',
      approved: 'Approved',
      rejected: 'Rejected',
      cancelled: 'Cancelled',
    };
    return (Object.entries(raw) as Array<[HrLeaveStatus, string]>).map(([id, name]) => ({
      id,
      name,
    }));
  }, [filterValues?.statuses]);

  const statusLabel = statusOptions.find((o) => o.id === filters.status)?.name;

  const hasFilters =
    !!filters.employeeName ||
    !!filters.status ||
    !!filters.leaveTypeId ||
    !!filters.dateFrom ||
    !!filters.dateTo;

  const cancelMut = useMutation({
    mutationFn: (id: number) => api.post(`/api/hr/leave-applications/${id}/cancel`, {}),
    onSuccess: () => {
      toast.error('Leave cancelled');
      dispatch(closeDialog());
      qc.invalidateQueries({ queryKey: ['hr-leaves', 'datatable'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not cancel'),
  });

  const onSort = (field: typeof sort.field) => {
    if (sort.field === field) {
      dispatch(setSort({ field, dir: sort.dir === 'asc' ? 'desc' : 'asc' }));
    } else {
      dispatch(setSort({ field, dir: 'asc' }));
    }
  };

  const clearAll = () => {
    setNameInput('');
    dispatch(clearFilters());
    setRevealed([]);
  };

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight">Leave Applications</h1>
          {total > 0 && (
            <span className="text-[13px] text-fg-subtle nums-tabular">
              <span className="font-medium text-fg-muted">{total.toLocaleString()}</span> total
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <FilterPill
          icon={Tag}
          label="Status"
          value={statusLabel}
          onClear={() => dispatch(setFilter({ key: 'status', value: '' }))}
          popover={
            <RadioPicker
              title="Status"
              options={statusOptions}
              value={filters.status}
              onChange={(v) => dispatch(setFilter({ key: 'status', value: (v || '') as '' | HrLeaveStatus }))}
            />
          }
        />
        {revealed.includes('employeeName') && (
          <div className="relative min-w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
            <input
              type="search"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Employee name…"
              aria-label="Filter by employee"
              className="h-8 w-full rounded-lg bg-elevated pl-9 pr-8 text-[12.5px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            />
            <button
              type="button"
              aria-label="Remove filter"
              onClick={() => {
                setNameInput('');
                dispatch(setFilter({ key: 'employeeName', value: '' }));
                setRevealed((prev) => prev.filter((k) => k !== 'employeeName'));
              }}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-5 items-center justify-center rounded text-fg-subtle hover:bg-surface hover:text-fg"
            >
              <X className="size-3" />
            </button>
          </div>
        )}
        {revealed.includes('dateRange') && (
          <FilterPill
            icon={Calendar}
            label="Applies between"
            value={formatDateRangeLabel(filters.dateFrom, filters.dateTo)}
            removable
            onRemove={() => {
              dispatch(setDateRange({ from: '', to: '' }));
              setRevealed((prev) => prev.filter((k) => k !== 'dateRange'));
            }}
            onClear={() => dispatch(setDateRange({ from: '', to: '' }))}
            popoverWidth="w-[300px]"
            popover={
              <DateRangePicker
                from={filters.dateFrom}
                to={filters.dateTo}
                presets={['today', 'yesterday', 'last7days', 'thisweek', 'thismonth', 'lastmonth']}
                onChange={(from, to) => dispatch(setDateRange({ from, to }))}
              />
            }
          />
        )}
        <AddFilterMenu
          items={[
            { key: 'employeeName', label: 'Employee name', icon: Search },
            { key: 'dateRange', label: 'Applies between', icon: Calendar },
          ]}
          revealed={revealed}
          onAdd={(k) => setRevealed((prev) => (prev.includes(k) ? prev : [...prev, k]))}
        />
        {hasFilters && (
          <button
            type="button"
            onClick={clearAll}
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
              <TableHead className="w-[22%] pl-4">
                <SortHeader label="Employee" field="employee_name" current={sort.field} dir={sort.dir} onSort={onSort} />
              </TableHead>
              <TableHead className="w-[18%]">
                <SortHeader label="Leave type" field="leave_type" current={sort.field} dir={sort.dir} onSort={onSort} />
              </TableHead>
              <TableHead className="w-[12%]">
                <SortHeader label="Start" field="start_date" current={sort.field} dir={sort.dir} onSort={onSort} />
              </TableHead>
              <TableHead className="w-[12%]">
                <SortHeader label="End" field="end_date" current={sort.field} dir={sort.dir} onSort={onSort} />
              </TableHead>
              <TableHead className="w-[10%]">Days</TableHead>
              <TableHead className="w-[10%]">
                <SortHeader label="Status" field="status" current={sort.field} dir={sort.dir} onSort={onSort} />
              </TableHead>
              <TableHead className="w-[140px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.isLoading &&
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-6 w-40" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-28" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-20" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-20" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-10" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
            {!query.isLoading &&
              rows.map((r) => {
                const isPending = r.status === 'pending';
                const isApproved = r.status === 'approved';
                const canCancelRow = (isPending && canApprove) || isApproved ? canApprove : isPending;
                const canApproveRow = canApprove && isPending;
                return (
                  <TableRow key={r.id} className="group">
                    <TableCell className="py-2.5 pl-4">
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => dispatch(openDialog({ kind: 'detail', applicationId: r.id }))}
                          className="block max-w-full truncate text-start text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan focus-visible:outline-none focus-visible:underline"
                        >
                          {r.employee_name}
                        </button>
                        {r.designation && (
                          <div className="truncate text-[11px] text-fg-subtle">{r.designation}</div>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
                      <span className="truncate">{r.leave_type}</span>
                      {r.duration_type && (
                        <div className="text-[11px] text-fg-subtle">{r.duration_type}</div>
                      )}
                    </TableCell>
                    <TableCell className="py-2.5 text-[12.5px] text-fg-muted">{r.start_date}</TableCell>
                    <TableCell className="py-2.5 text-[12.5px] text-fg-muted">{r.end_date}</TableCell>
                    <TableCell className="py-2.5 text-[12.5px] text-fg-muted nums-tabular">
                      {r.total_days}
                      {r.hours_display && <span className="ml-1 text-[11px] text-fg-subtle">· {r.hours_display}</span>}
                    </TableCell>
                    <TableCell className="py-2.5">
                      <StatusBadge status={r.status} />
                    </TableCell>
                    <TableCell className="py-2.5 pr-3 text-end">
                      <div className="flex items-center justify-end gap-0.5">
                        <RowIconAction
                          icon={Eye}
                          label="View"
                          onClick={() => dispatch(openDialog({ kind: 'detail', applicationId: r.id }))}
                        />
                        {canApproveRow && (
                          <RowIconAction
                            icon={CalendarCheck}
                            label="Approve"
                            onClick={() => dispatch(openDialog({ kind: 'detail', applicationId: r.id }))}
                          />
                        )}
                        {canApproveRow && (
                          <RowIconAction
                            icon={CalendarX}
                            label="Reject"
                            destructive
                            onClick={() =>
                              dispatch(openDialog({ kind: 'reject', applicationId: r.id, employeeName: r.employee_name }))
                            }
                          />
                        )}
                        {canCancelRow && (
                          <RowIconAction
                            icon={X}
                            label="Cancel"
                            destructive
                            onClick={() =>
                              dispatch(
                                openDialog({
                                  kind: 'cancel',
                                  applicationId: r.id,
                                  employeeName: r.employee_name,
                                  status: r.status,
                                }),
                              )
                            }
                          />
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
          </TableBody>
        </Table>

        {!query.isLoading && rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <Calendar className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">
              {hasFilters ? 'No applications match your filters' : 'No leave applications yet'}
            </h3>
          </div>
        )}

        {query.error && (
          <div className="border-t border-hairline bg-danger-soft px-4 py-3 text-[12.5px] text-danger">
            Couldn't load leaves: {(query.error as Error).message}
          </div>
        )}

        {!!meta && rows.length > 0 && (
          <div className="flex flex-col items-center justify-between gap-3 border-t border-hairline px-4 py-3 sm:flex-row">
            <div className="flex items-center gap-2 text-[12.5px] text-fg-muted">
              <span>Rows per page</span>
              <Select
                value={String(perPage)}
                onChange={(e) => dispatch(setPerPage(Number(e.target.value)))}
                className="h-8 w-20"
              >
                {PAGE_SIZE_OPTIONS.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </Select>
              <span className="ml-2">
                {(page - 1) * perPage + 1}–{Math.min(page * perPage, total)} of {total.toLocaleString()}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <Button variant="secondary" size="sm" disabled={page <= 1 || query.isFetching} onClick={() => dispatch(setPage(page - 1))}>
                <ChevronLeft className="size-3.5" /> Prev
              </Button>
              <div className="px-2 text-[12.5px] text-fg-muted">
                Page <span className="font-medium text-fg">{page}</span> of {totalPages}
              </div>
              <Button variant="secondary" size="sm" disabled={page >= totalPages || query.isFetching} onClick={() => dispatch(setPage(page + 1))}>
                Next <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        )}
      </Card>

      {dialog.kind === 'detail' && (
        <LeaveDetailDialog
          applicationId={dialog.applicationId}
          open
          onOpenChange={(o) => !o && dispatch(closeDialog())}
          canApprove={canApprove}
          onRejectRequested={(name) =>
            dispatch(openDialog({ kind: 'reject', applicationId: dialog.applicationId, employeeName: name }))
          }
          onCancelRequested={(name, status) =>
            dispatch(openDialog({ kind: 'cancel', applicationId: dialog.applicationId, employeeName: name, status }))
          }
        />
      )}
      {dialog.kind === 'reject' && (
        <LeaveRejectDialog
          applicationId={dialog.applicationId}
          employeeName={dialog.employeeName}
          open
          onOpenChange={(o) => !o && dispatch(closeDialog())}
        />
      )}

      {/* Cancel confirm */}
      <Dialog
        open={dialog.kind === 'cancel'}
        onOpenChange={(o) => !o && !cancelMut.isPending && dispatch(closeDialog())}
      >
        <DialogContent className="max-w-md">
          {dialog.kind === 'cancel' && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <span className="flex size-8 items-center justify-center rounded-full bg-warning-soft text-warning">
                    <AlertTriangle className="size-4" />
                  </span>
                  Cancel leave?
                </DialogTitle>
                <DialogDescription>
                  <span className="font-medium text-fg">{dialog.employeeName}</span>'s leave will be marked
                  cancelled.{' '}
                  {dialog.status === 'approved' && (
                    <>The leave balance consumed by this application will be restored.</>
                  )}
                </DialogDescription>
              </DialogHeader>
              {cancelMut.error && (
                <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
                  {(cancelMut.error as ApiError).message}
                </div>
              )}
              <DialogFooter>
                <Button variant="secondary" size="sm" onClick={() => dispatch(closeDialog())} disabled={cancelMut.isPending}>
                  Keep leave
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => cancelMut.mutate(dialog.applicationId)}
                  disabled={cancelMut.isPending}
                >
                  {cancelMut.isPending && <Loader2 className="size-4 animate-spin" />}
                  Cancel leave
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function StatusBadge({ status }: { status: HrLeaveStatus }) {
  switch (status) {
    case 'approved':
      return <Badge variant="success" dot>Approved</Badge>;
    case 'rejected':
      return <Badge variant="danger" dot>Rejected</Badge>;
    case 'cancelled':
      return <Badge variant="neutral" dot>Cancelled</Badge>;
    case 'pending':
    default:
      return <Badge variant="warning" dot>Pending</Badge>;
  }
}

function SortHeader({
  label,
  field,
  current,
  dir,
  onSort,
}: {
  label: string;
  field: 'employee_name' | 'leave_type' | 'start_date' | 'end_date' | 'status' | 'created_at';
  current: 'employee_name' | 'leave_type' | 'start_date' | 'end_date' | 'status' | 'created_at';
  dir: 'asc' | 'desc';
  onSort: (f: 'employee_name' | 'leave_type' | 'start_date' | 'end_date' | 'status' | 'created_at') => void;
}) {
  const active = current === field;
  const Icon = !active ? ArrowUpDown : dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => onSort(field)}
      className={cn(
        'group/sort -mx-1 inline-flex items-center gap-1 rounded px-1 py-0.5 transition-colors',
        'hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue',
        active ? 'text-fg' : 'text-fg-subtle',
      )}
    >
      <span className="text-[11px] font-semibold uppercase tracking-wide">{label}</span>
      <Icon className={cn('size-3 transition-opacity', active ? 'opacity-100' : 'opacity-0 group-hover/sort:opacity-60')} />
    </button>
  );
}

function RowIconAction({
  icon: Icon,
  label,
  onClick,
  destructive,
}: {
  icon: typeof Eye;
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
