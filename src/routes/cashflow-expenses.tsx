import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Ban,
  CalendarDays,
  CheckCircle2,
  Download,
  Flag,
  History,
  Pencil,
  Plus,
  Receipt,
  RefreshCcw,
  Search,
  X,
  XCircle,
} from 'lucide-react';
import { FilterPill } from '@/components/filters/filter-pill';
import { DateRangePicker, formatDateRangeLabel } from '@/components/filters/date-range-picker';
import { ApiError, downloadBlob } from '@/lib/api';
import {
  type ExpenseListItem,
  type ExpenseStatusCounts,
  type ExpenseStatusFilter,
  approveExpense,
  fetchExpenseAudit,
  fetchExpenseFormData,
  fetchExpenses,
  rejectExpense,
  unflagExpense,
  voidExpense,
} from '@/lib/cashflow-api';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DataTablePagination } from '@/components/ui/data-table-pagination';
import { ErrorBox } from '@/components/ui/error-box';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ExpenseFormDialog } from '@/components/cashflow/expense-form-dialog';
import { ReasonPromptDialog } from '@/components/cashflow/reason-prompt-dialog';
import { AuditTrailDialog } from '@/components/cashflow/audit-trail-dialog';

type DialogState =
  | { kind: 'closed' }
  | { kind: 'create' }
  | { kind: 'edit'; expense: ExpenseListItem }
  | { kind: 'resubmit'; expense: ExpenseListItem }
  | { kind: 'reject'; expense: ExpenseListItem }
  | { kind: 'void'; expense: ExpenseListItem }
  | { kind: 'audit'; expense: ExpenseListItem };

const STATUS_TABS: ReadonlyArray<{ key: ExpenseStatusFilter; label: string }> = [
  { key: '', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'approved', label: 'Approved' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'flagged', label: 'Flagged' },
  { key: 'voided', label: 'Voided' },
];

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

export default function CashFlowExpensesPage() {
  const qc = useQueryClient();
  const { has } = usePermissions();

  // Permissions are intentionally permissive on the read side — the server
  // will block writes if the user lacks the corresponding gate. We still
  // hide buttons we know they can't use to keep the UI calm.
  const canView = has('cashflow_expense_view') || has('cashflow_manage');
  const canCreate = has('cashflow_expense_create');
  const canApprove = has('cashflow_expense_approve');
  const canReject = has('cashflow_expense_reject');
  const canEdit = has('cashflow_expense_edit');
  const canResubmit = has('cashflow_expense_resubmit');
  const canVoid = has('cashflow_expense_void');
  const canUnflag = has('cashflow_expense_unflag');
  const canExport = has('cashflow_expense_export');
  const canViewAudit = has('cashflow_audit_view');

  const [statusFilter, setStatusFilter] = useState<ExpenseStatusFilter>('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [branch, setBranch] = useState<string>('');
  const [pool, setPool] = useState<string>('');
  const [category, setCategory] = useState<string>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [dialog, setDialog] = useState<DialogState>({ kind: 'closed' });

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  // Reset to page 1 whenever a filter changes.
  useEffect(() => {
    setPage(1);
  }, [statusFilter, debouncedSearch, branch, pool, category, dateFrom, dateTo, perPage]);

  // Form-data drives the filter dropdowns too — same payload as the
  // create-expense form. Cached for a minute, refetched on focus.
  const formData = useQuery({
    queryKey: ['cashflow', 'expense-form-data'],
    queryFn: ({ signal }) => fetchExpenseFormData(signal),
    enabled: canView,
    staleTime: 60_000,
  });

  const list = useQuery({
    queryKey: [
      'cashflow',
      'expenses',
      statusFilter,
      debouncedSearch,
      branch,
      pool,
      category,
      dateFrom,
      dateTo,
      page,
      perPage,
    ] as const,
    queryFn: ({ signal }) =>
      fetchExpenses(
        {
          status: statusFilter || undefined,
          search: debouncedSearch || undefined,
          branch_id: branch === 'general' ? 'general' : branch ? Number(branch) : undefined,
          pool_id: pool ? Number(pool) : undefined,
          category_id: category ? Number(category) : undefined,
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
        },
        page,
        perPage,
        signal,
      ),
    enabled: canView,
    placeholderData: keepPreviousData,
  });

  const counts: ExpenseStatusCounts = list.data?.status_counts ?? {
    pending: 0,
    approved: 0,
    rejected: 0,
    flagged: 0,
  };

  const approve = useMutation({
    mutationFn: (id: number) => approveExpense(id),
    onSuccess: () => {
      toast.success('Expense approved.');
      qc.invalidateQueries({ queryKey: ['cashflow', 'expenses'] });
      qc.invalidateQueries({ queryKey: ['cashflow', 'settings'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not approve'),
  });

  const unflag = useMutation({
    mutationFn: (id: number) => unflagExpense(id),
    onSuccess: () => {
      toast.success('Expense unflagged.');
      qc.invalidateQueries({ queryKey: ['cashflow', 'expenses'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not unflag'),
  });

  const exportMut = useMutation({
    mutationFn: () => {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (branch) params.set('branch_id', branch);
      if (category) params.set('category_id', category);
      if (dateFrom) params.set('date_from', dateFrom);
      if (dateTo) params.set('date_to', dateTo);
      return downloadBlob('GET', `/api/cashflow/expenses/export?${params.toString()}`);
    },
    onError: (err) => toast.error((err as ApiError).message || 'Export failed'),
  });

  const clearAll = () => {
    setSearch('');
    setBranch('');
    setPool('');
    setCategory('');
    setDateFrom('');
    setDateTo('');
  };

  const hasFilters =
    !!debouncedSearch || !!branch || !!pool || !!category || !!dateFrom || !!dateTo;

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Expenses</h1>
          <p className="mt-2 text-[13px] text-fg-muted">You don't have permission to view expenses.</p>
        </Card>
      </div>
    );
  }

  const rows = list.data?.data ?? [];
  const meta = list.data?.meta;
  const total = meta?.total ?? 0;

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      {/* Header + KPI tiles */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight">Expenses</h1>
          {total > 0 && (
            <span className="text-[13px] text-fg-subtle nums-tabular">
              <span className="font-medium text-fg-muted">{total.toLocaleString()}</span> total
            </span>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {canExport && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => exportMut.mutate()}
              disabled={exportMut.isPending}
            >
              {exportMut.isPending ? <Spinner /> : <Download className="size-3.5" />} Export CSV
            </Button>
          )}
          {canCreate && (
            <Button size="sm" onClick={() => setDialog({ kind: 'create' })}>
              <Plus className="size-3.5" /> New expense
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <KpiTile label="Pending" count={counts.pending} tone="warning" />
        <KpiTile label="Approved" count={counts.approved} tone="success" />
        <KpiTile label="Rejected" count={counts.rejected} tone="danger" />
        <KpiTile label="Flagged" count={counts.flagged} tone="warning" />
      </div>

      {/* Status tabs */}
      <div className="flex flex-wrap items-center gap-1 border-b border-hairline">
        {STATUS_TABS.map((tab) => {
          const active = statusFilter === tab.key;
          return (
            <button
              key={tab.key || 'all'}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={cn(
                '-mb-px border-b-2 px-3 py-2 text-[12.5px] font-medium transition-colors',
                active
                  ? 'border-accent-cyan text-fg'
                  : 'border-transparent text-fg-muted hover:text-fg',
              )}
            >
              {tab.label}
              {tab.key && tab.key in counts && (
                <span className="ml-1.5 rounded-full bg-surface px-1.5 py-px text-[10.5px] tabular-nums text-fg-subtle">
                  {(counts as Record<string, number | undefined>)[tab.key] ?? 0}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Filter row */}
      <div className="flex flex-wrap items-center gap-1.5">
        <div className="relative min-w-[260px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search description, ref no, vendor, amount…"
            aria-label="Search expenses"
            className="h-8 w-full rounded-lg bg-elevated pl-9 pr-8 text-[12.5px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          />
          {search && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setSearch('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-5 items-center justify-center rounded text-fg-subtle hover:bg-surface hover:text-fg"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
        <FilterSelect
          label="Branch"
          value={branch}
          onChange={setBranch}
          options={[
            { value: 'general', label: 'General / Company-wide' },
            ...(formData.data?.branches ?? []).map((b) => ({ value: String(b.id), label: b.name })),
          ]}
        />
        <FilterSelect
          label="Pool"
          value={pool}
          onChange={setPool}
          options={(formData.data?.pools ?? []).map((p) => ({ value: String(p.id), label: p.name }))}
        />
        <FilterSelect
          label="Category"
          value={category}
          onChange={setCategory}
          options={(formData.data?.categories ?? []).map((c) => ({ value: String(c.id), label: c.name }))}
        />
        <FilterPill
          icon={CalendarDays}
          label="Date range"
          value={formatDateRangeLabel(dateFrom, dateTo)}
          onClear={() => {
            setDateFrom('');
            setDateTo('');
          }}
          popoverWidth="w-[300px]"
          popover={
            <DateRangePicker
              from={dateFrom}
              to={dateTo}
              presets={['today', 'last7days', 'thisweek', 'thismonth', 'lastmonth']}
              onChange={(from, to) => {
                setDateFrom(from);
                setDateTo(to);
              }}
            />
          }
        />
        {hasFilters && (
          <button
            type="button"
            onClick={clearAll}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[12.5px] font-medium text-fg-muted transition-colors hover:bg-surface hover:text-fg"
          >
            <X className="size-3.5" /> Clear
          </button>
        )}
      </div>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[10%] pl-4">Date</TableHead>
              <TableHead className="w-[26%]">Description</TableHead>
              <TableHead className="w-[12%]">Category</TableHead>
              <TableHead className="w-[14%]">Branch / Pool</TableHead>
              <TableHead className="w-[10%] text-end">Amount</TableHead>
              <TableHead className="w-[10%]">Status</TableHead>
              <TableHead className="w-[18%] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading &&
              Array.from({ length: 8 }).map((_, i) => (
                <TableRow key={`exp-sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-20" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-72" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-32" /></TableCell>
                  <TableCell className="text-end"><Skeleton className="ml-auto h-4 w-20" /></TableCell>
                  <TableCell><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}

            {!list.isLoading &&
              rows.map((e) => (
                <ExpenseRow
                  key={e.id}
                  expense={e}
                  permissions={{
                    approve: canApprove,
                    reject: canReject,
                    edit: canEdit,
                    resubmit: canResubmit,
                    void: canVoid,
                    unflag: canUnflag,
                    audit: canViewAudit,
                  }}
                  busyId={
                    approve.isPending ? approve.variables ?? null :
                    unflag.isPending ? unflag.variables ?? null : null
                  }
                  onApprove={() => approve.mutate(e.id)}
                  onUnflag={() => unflag.mutate(e.id)}
                  onReject={() => setDialog({ kind: 'reject', expense: e })}
                  onEdit={() => setDialog({ kind: 'edit', expense: e })}
                  onResubmit={() => setDialog({ kind: 'resubmit', expense: e })}
                  onVoid={() => setDialog({ kind: 'void', expense: e })}
                  onAudit={() => setDialog({ kind: 'audit', expense: e })}
                />
              ))}
          </TableBody>
        </Table>

        {!list.isLoading && rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <Receipt className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">
              {hasFilters || statusFilter ? 'No expenses match these filters' : 'No expenses recorded yet'}
            </h3>
            {!hasFilters && !statusFilter && canCreate && (
              <Button size="sm" className="mt-3" onClick={() => setDialog({ kind: 'create' })}>
                <Plus className="size-3.5" /> Record your first expense
              </Button>
            )}
          </div>
        )}

        {list.error && (
          <ErrorBox className="rounded-none border-t border-hairline">
            Couldn't load expenses: {(list.error as Error).message}
          </ErrorBox>
        )}

        {meta && rows.length > 0 && (
          <DataTablePagination
            page={page}
            perPage={perPage}
            total={total}
            totalPages={meta.last_page}
            onPageChange={setPage}
            onPerPageChange={setPerPage}
            isFetching={list.isFetching}
            pageSizeOptions={PAGE_SIZE_OPTIONS}
          />
        )}
      </Card>

      {/* Dialogs */}
      <ExpenseFormDialog
        mode="create"
        open={dialog.kind === 'create'}
        onOpenChange={(o) => !o && setDialog({ kind: 'closed' })}
      />
      {dialog.kind === 'edit' && (
        <ExpenseFormDialog
          mode="edit"
          expense={dialog.expense}
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'closed' })}
        />
      )}
      {dialog.kind === 'resubmit' && (
        <ExpenseFormDialog
          mode="resubmit"
          expense={dialog.expense}
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'closed' })}
        />
      )}
      <ReasonPromptDialog
        open={dialog.kind === 'reject'}
        onClose={() => setDialog({ kind: 'closed' })}
        icon={XCircle}
        title="Reject expense?"
        description="The submitter will see your reason and can resubmit a corrected entry."
        mutate={(reason) => rejectExpense((dialog as { expense: ExpenseListItem }).expense?.id ?? 0, reason)}
        successMessage="Expense rejected."
        invalidateKey={['cashflow', 'expenses']}
        submitLabel="Reject"
      />
      <ReasonPromptDialog
        open={dialog.kind === 'void'}
        onClose={() => setDialog({ kind: 'closed' })}
        icon={Ban}
        title="Void expense?"
        description="Voiding reverses any pool debit. The entry stays visible in audit logs."
        mutate={(reason) => voidExpense((dialog as { expense: ExpenseListItem }).expense?.id ?? 0, reason)}
        successMessage="Expense voided."
        invalidateKey={['cashflow', 'expenses']}
        submitLabel="Void"
      />
      {dialog.kind === 'audit' && (
        <AuditTrailDialog
          open
          onClose={() => setDialog({ kind: 'closed' })}
          title={`Audit trail · ${dialog.expense.description}`}
          description={
            <>
              {formatCurrency(Number(dialog.expense.amount))} · {dialog.expense.expense_date.slice(0, 10)}
            </>
          }
          queryKey={['cashflow', 'expenses', 'audit', dialog.expense.id]}
          fetcher={(signal) => fetchExpenseAudit(dialog.expense.id, signal)}
        />
      )}
    </div>
  );
}

function KpiTile({
  label,
  count,
  tone,
}: {
  label: string;
  count: number;
  tone: 'success' | 'warning' | 'danger';
}) {
  const dotClass =
    tone === 'success'
      ? 'bg-success'
      : tone === 'warning'
        ? 'bg-accent-amber'
        : 'bg-danger';
  return (
    <div className="rounded-lg border border-hairline bg-elevated px-3 py-2.5">
      <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
        <span className={cn('inline-block size-1.5 rounded-full', dotClass)} aria-hidden />
        {label}
      </div>
      <div className="mt-0.5 text-[20px] font-semibold tabular-nums text-fg">
        {count.toLocaleString()}
      </div>
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="inline-flex h-8 items-center gap-1 rounded-lg bg-elevated px-2 text-[12.5px] text-fg-muted shadow-xs ring-1 ring-inset ring-hairline">
      <span className="text-[11px] font-medium text-fg-subtle">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="bg-transparent pr-1 text-fg focus:outline-none"
      >
        <option value="">All</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function ExpenseRow({
  expense: e,
  permissions,
  busyId,
  onApprove,
  onUnflag,
  onReject,
  onEdit,
  onResubmit,
  onVoid,
  onAudit,
}: {
  expense: ExpenseListItem;
  permissions: {
    approve: boolean;
    reject: boolean;
    edit: boolean;
    resubmit: boolean;
    void: boolean;
    unflag: boolean;
    audit: boolean;
  };
  busyId: number | null;
  onApprove: () => void;
  onUnflag: () => void;
  onReject: () => void;
  onEdit: () => void;
  onResubmit: () => void;
  onVoid: () => void;
  onAudit: () => void;
}) {
  const voided = !!e.voided_at;
  const flagged = !!e.is_flagged && !voided;
  const branch = e.forBranch ?? e.for_branch;
  const pool = e.paidFromPool ?? e.paid_from_pool;
  const branchLabel = e.is_for_general ? 'General' : branch?.name ?? '—';
  const poolLabel = pool?.name ?? (e.staff?.name ? `Staff: ${e.staff.name}` : '—');
  const isBusy = busyId === e.id;

  return (
    <TableRow className={cn('group', voided && 'opacity-70')}>
      <TableCell className="py-2.5 pl-4 text-[12.5px] text-fg-muted nums-tabular">
        {e.expense_date.slice(0, 10)}
      </TableCell>
      <TableCell>
        <div className="flex items-start gap-2">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent-cyan/10 text-accent-cyan">
            <Receipt className="size-3.5" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-[13px] font-medium text-fg">{e.description}</div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-fg-subtle">
              {e.reference_no && <span className="truncate">Ref: {e.reference_no}</span>}
              {e.vendor?.name && (
                <>
                  <span aria-hidden>·</span>
                  <span className="truncate">{e.vendor.name}</span>
                </>
              )}
              {e.creator?.name && (
                <>
                  <span aria-hidden>·</span>
                  <span className="truncate">by {e.creator.name}</span>
                </>
              )}
            </div>
          </div>
        </div>
      </TableCell>
      <TableCell className="text-[12.5px] text-fg-muted">
        <span className="truncate">{e.category?.name ?? '—'}</span>
      </TableCell>
      <TableCell className="text-[12.5px] text-fg-muted">
        <div className="truncate">{branchLabel}</div>
        <div className="truncate text-[11px] text-fg-subtle">{poolLabel}</div>
      </TableCell>
      <TableCell className="text-end text-[13px] font-medium tabular-nums text-fg">
        {formatCurrency(Number(e.amount))}
      </TableCell>
      <TableCell>
        <div className="flex flex-wrap items-center gap-1">
          {voided ? (
            <Badge variant="neutral" dot>Voided</Badge>
          ) : (
            <StatusBadge status={e.status} />
          )}
          {flagged && (
            <Badge variant="warning" dot title={e.flag_reason ?? undefined}>
              <Flag className="mr-1 inline size-3" /> Flagged
            </Badge>
          )}
          {e.edit_reason && !voided && (
            <Badge variant="neutral" title={`Edited: ${e.edit_reason}`}>edited</Badge>
          )}
        </div>
      </TableCell>
      <TableCell className="pr-3 text-end">
        <div className="flex items-center justify-end gap-0.5">
          {!voided && permissions.approve && e.status === 'pending' && (
            <RowAction
              icon={CheckCircle2}
              label="Approve"
              tone="success"
              busy={isBusy}
              onClick={onApprove}
            />
          )}
          {!voided && permissions.reject && e.status === 'pending' && (
            <RowAction icon={XCircle} label="Reject" tone="danger" onClick={onReject} />
          )}
          {!voided && flagged && permissions.unflag && (
            <RowAction icon={AlertTriangle} label="Unflag" busy={isBusy} onClick={onUnflag} />
          )}
          {!voided && e.status === 'rejected' && permissions.resubmit && (
            <RowAction
              icon={RefreshCcw}
              label="Edit & resubmit"
              tone="success"
              onClick={onResubmit}
            />
          )}
          {!voided && permissions.edit && (
            <RowAction icon={Pencil} label="Edit" onClick={onEdit} />
          )}
          {!voided && permissions.void && (
            <RowAction icon={Ban} label="Void" tone="danger" onClick={onVoid} />
          )}
          {permissions.audit && (
            <RowAction icon={History} label="Audit trail" onClick={onAudit} />
          )}
        </div>
      </TableCell>
    </TableRow>
  );
}

function StatusBadge({ status }: { status: ExpenseListItem['status'] }) {
  switch (status) {
    case 'approved':
      return <Badge variant="success" dot>Approved</Badge>;
    case 'rejected':
      return <Badge variant="danger" dot>Rejected</Badge>;
    case 'pending':
    default:
      return <Badge variant="warning" dot>Pending</Badge>;
  }
}

function RowAction({
  icon: Icon,
  label,
  tone,
  busy,
  onClick,
}: {
  icon: typeof Pencil;
  label: string;
  tone?: 'success' | 'danger';
  busy?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={busy}
      className={cn(
        'inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors',
        'hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
        tone === 'success' && 'hover:text-success',
        tone === 'danger' && 'hover:text-danger',
        !tone && 'hover:text-fg',
        busy && 'opacity-60',
      )}
    >
      {busy ? <Spinner className="size-3.5" /> : <Icon className="size-3.5" />}
    </button>
  );
}

