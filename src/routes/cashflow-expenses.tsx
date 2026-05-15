import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Ban,
  CalendarDays,
  Check,
  Copy,
  Download,
  Flag,
  History,
  Paperclip,
  Plus,
  Receipt,
  RotateCcw,
  Tag,
  Wallet,
  X,
} from 'lucide-react';
import { ComboPicker, FilterPill } from '@/components/filters/filter-pill';
import { DateRangePicker, formatDateRangeLabel } from '@/components/filters/date-range-picker';
import { ListPageHeader } from '@/components/ui/list-page-header';
import { ListSearchInput } from '@/components/ui/list-search-input';
import { PresetChip, type PresetChipTone } from '@/components/ui/preset-chip';
import { ApiError, downloadBlob } from '@/lib/api';
import {
  type ExpenseListItem,
  type ExpenseStatusFilter,
  FLAG_REASONS,
  approveExpense,
  fetchExpenseAudit,
  fetchExpenseById,
  fetchExpenseFormData,
  fetchExpenses,
  rejectExpense,
  unflagExpense,
  voidExpense,
} from '@/lib/cashflow-api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { formatCurrency, formatTableDate } from '@/lib/format';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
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
import { ExpenseViewDialog } from '@/components/cashflow/expense-view-dialog';
import { AttachmentGalleryDialog } from '@/components/cashflow/attachment-gallery-dialog';
import type { ExpenseAttachment } from '@/lib/cashflow-api';

type DialogState =
  | { kind: 'closed' }
  | { kind: 'create' }
  | { kind: 'edit'; expense: ExpenseListItem }
  | { kind: 'unflag'; expense: ExpenseListItem }
  | { kind: 'void'; expense: ExpenseListItem }
  | { kind: 'reject'; expense: ExpenseListItem }
  | { kind: 'audit'; expense: ExpenseListItem }
  | { kind: 'view'; expense: ExpenseListItem }
  | { kind: 'duplicate'; expense: ExpenseListItem };

// Quick-filter presets — matches the Consultations/Treatments pattern:
// no "All" chip (clearing a chip equals all), tones drawn from
// PresetChip's slate/amber/rose/emerald palette.
type Preset = {
  key: Exclude<ExpenseStatusFilter, ''>;
  label: string;
  tone: PresetChipTone;
};
// Generic state chips, then one chip per curated flag rule. The 5
// other rules (Above threshold, Duplicate description, Voided twin,
// Vendor overpaid, Pool negative) still tag rows but live inside the
// per-row flag badge — no top-level chip for them.
//
// Rejected + Pending re-approval (added 2026-05-14) surface both
// sides of the reject/approve cycle: Rejected = sent back to the
// accountant for fixes; Pending re-approval = accountant submitted
// the fix, waiting on admin sign-off.
const STATUS_PRESETS: ReadonlyArray<Preset> = [
  { key: 'flagged', label: 'Flagged', tone: 'amber' },
  { key: 'rejected', label: 'Rejected', tone: 'rose' },
  { key: 'pending', label: 'Pending re-approval', tone: 'amber' },
  { key: 'voided', label: 'Voided', tone: 'slate' },
  ...FLAG_REASONS.map<Preset>((reason) => ({
    key: `flag:${reason}` as const,
    label: reason,
    tone: 'amber',
  })),
];

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

/**
 * Pull the first flag reason out of the server's `;`-separated `flag_reason`
 * string. Backend keeps individual reasons short (e.g. "No invoice",
 * "Duplicate description") so they can be shown inline next to the flag
 * icon. The full multi-reason string still rides along in the cell's
 * `title` attribute for the rare row that fires more than one rule.
 */
function firstFlagReason(raw: string | null | undefined): string {
  if (!raw) return 'Flagged';
  const first = raw.split(';')[0]?.trim();
  return first && first.length > 0 ? first : 'Flagged';
}

/**
 * Count of additional flag reasons beyond the first. 0 for single-reason
 * rows (most common), >=1 only when the backend joined multiple rules.
 * Drives the "+N" badge that hints at hidden reasons.
 */
function extraFlagCount(raw: string | null | undefined): number {
  if (!raw) return 0;
  const parts = raw.split(';').map((s) => s.trim()).filter((s) => s.length > 0);
  return Math.max(0, parts.length - 1);
}

/**
 * Compact a pool name for the list cell. Pool names are templated like
 * "CUTERA Johar Town Lahore Cash" or "Cutera HBL Bank Account" — the
 * "CUTERA " prefix is redundant (every row has it) and the Cash / Bank
 * Account suffix is noise once the row already shows a payment method.
 * The full name still lives in the cell's `title` attribute on hover.
 */
function shortPoolName(name: string): string {
  return name
    .replace(/^cutera\s+/i, '')
    .replace(/\s+cash$/i, '')
    .replace(/\s+bank\s+account$/i, '')
    .trim();
}

export default function CashFlowExpensesPage() {
  const qc = useQueryClient();
  const { has } = usePermissions();

  // Permissions are intentionally permissive on the read side — the server
  // will block writes if the user lacks the corresponding gate. We still
  // hide buttons we know they can't use to keep the UI calm.
  const canView = has('cashflow_expense_view') || has('cashflow_manage');
  const canCreate = has('cashflow_expense_create');
  const canEdit = has('cashflow_expense_edit');
  const { user } = useAuth();
  const currentUserId = typeof user?.id === 'number' ? user.id : null;
  // Creator escape hatch (2026-05-14): the row's creator can edit
  // their own rejected payment even without the global edit slug.
  // Pending rows (after the creator's first fix, awaiting admin
  // approval) stay editable by the creator too — in case they spot
  // something else before the admin reviews. Mirrors the backend's
  // `UpdateExpenseRequest::authorize`.
  const canEditExpense = (e: ExpenseListItem): boolean => {
    if (canEdit) return true;
    if (e.status !== 'rejected' && e.status !== 'pending') return false;
    return currentUserId !== null && e.creator?.id === currentUserId;
  };
  const canVoid = has('cashflow_expense_void');
  const canUnflag = has('cashflow_expense_unflag');
  const canReject = has('cashflow_expense_reject');
  const canApprove = has('cashflow_expense_approve');

  // Approve action — fires immediately, no reason prompt. Keep optimistic
  // simple: invalidate the list query so the row re-renders with the
  // new Approved status + pool balance.
  const approve = useMutation({
    mutationFn: (id: number) => approveExpense(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['cashflow', 'expenses'] });
      qc.invalidateQueries({ queryKey: ['cashflow', 'settings'] });
      toast.success('Payment approved.');
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Could not approve';
      toast.error(msg);
    },
  });
  const canExport = has('cashflow_expense_export');
  const canViewAudit = has('cashflow_audit_view');
  const canDuplicate = has('cashflow_expense_duplicate');

  const [statusFilter, setStatusFilter] = useState<ExpenseStatusFilter>('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [pool, setPool] = useState<string>('');
  const [category, setCategory] = useState<string>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [dialog, setDialog] = useState<DialogState>({ kind: 'closed' });
  // Unified preview state — `AttachmentGalleryDialog` handles both
  // uploaded multi-file attachments and the legacy Drive `attachment_url`,
  // so we only need one source of truth here.
  const [preview, setPreview] = useState<
    { kind: 'attachments'; attachments: ExpenseAttachment[]; initialIndex?: number }
    | { kind: 'legacy'; url: string }
    | null
  >(null);

  // Drill-down support: `/cashflow/expenses?focus=<id>` (used by the Vendors
  // ledger to jump to a source expense). When focus is set we scroll the
  // matching row into view and surface a subtle highlight ring.
  const [searchParams] = useSearchParams();
  const focusId = searchParams.get('focus');
  const focusedRef = useRef<HTMLTableRowElement | null>(null);

  useEffect(() => {
    // Only trim the leading edge — a trailing space is meaningful: it's the
    // user's "I'm done with this token" signal that triggers backend
    // word-boundary search (so "pens " no longer matches "Dispenser"). The
    // backend trims the value before using it as a LIKE pattern.
    const t = setTimeout(() => setDebouncedSearch(search.trimStart()), 300);
    return () => clearTimeout(t);
  }, [search]);

  // Reset to page 1 whenever a filter changes.
  useEffect(() => {
    setPage(1);
  }, [statusFilter, debouncedSearch, pool, category, dateFrom, dateTo, perPage]);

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

  // Scroll the `?focus=<id>` row into view once the list data has resolved.
  useEffect(() => {
    if (!focusId) return;
    requestAnimationFrame(() => {
      focusedRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }, [focusId, list.data]);

  const unflag = useMutation({
    mutationFn: (id: number) => unflagExpense(id),
    onSuccess: () => {
      toast.success('Payment unflagged.');
      qc.invalidateQueries({ queryKey: ['cashflow', 'expenses'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not unflag'),
  });

  const exportMut = useMutation({
    mutationFn: () => {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (pool) params.set('pool_id', pool);
      if (category) params.set('category_id', category);
      if (dateFrom) params.set('date_from', dateFrom);
      if (dateTo) params.set('date_to', dateTo);
      return downloadBlob('GET', `/api/cashflow/expenses/export?${params.toString()}`);
    },
    onError: (err) => toast.error((err as ApiError).message || 'Export failed'),
  });

  const clearAll = () => {
    setSearch('');
    setPool('');
    setCategory('');
    setDateFrom('');
    setDateTo('');
  };

  const hasFilters =
    !!debouncedSearch || !!pool || !!category || !!dateFrom || !!dateTo;

  // ComboPicker options + active-value labels for the Pool / Category pills.
  const poolOptions = (formData.data?.pools ?? []).map((p) => ({
    id: String(p.id),
    name: p.name,
  }));
  const categoryOptions = (formData.data?.categories ?? []).map((c) => ({
    id: String(c.id),
    name: c.name,
  }));
  const poolLabel = pool ? poolOptions.find((o) => o.id === pool)?.name : undefined;
  const categoryLabel = category
    ? categoryOptions.find((o) => o.id === category)?.name
    : undefined;

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Payments</h1>
          <p className="mt-2 text-[13px] text-fg-muted">You don't have permission to view payments.</p>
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
      <ListPageHeader
        title="Payments"
        total={total}
        actions={
          <>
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
                <Plus className="size-3.5" /> New payment
              </Button>
            )}
          </>
        }
      />

      {/* Filter row — same shell primitives as Consultations / Treatments
          (ListSearchInput + FilterPill+ComboPicker) so the page reads as
          part of the same admin, not a bespoke screen. */}
      <div className="flex flex-wrap items-center gap-1.5">
        <ListSearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search description, ref, category, pool, vendor, staff, creator, amount, notes…"
          ariaLabel="Search payments"
        />
        <FilterPill
          icon={Wallet}
          label="Pool"
          value={poolLabel}
          onClear={() => setPool('')}
          popover={
            <ComboPicker
              title="Pool"
              options={poolOptions}
              value={pool}
              onChange={setPool}
            />
          }
        />
        <FilterPill
          icon={Tag}
          label="Category"
          value={categoryLabel}
          onClear={() => setCategory('')}
          popover={
            <ComboPicker
              title="Category"
              options={categoryOptions}
              value={category}
              onChange={setCategory}
            />
          }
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

      {/* Quick filters — sits BELOW the filter row to match the
          Consultations / Treatments page layout. Clicking an active chip
          toggles it off (= show all). */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-fg-subtle">
          Quick filters
        </span>
        {STATUS_PRESETS.map((p) => {
          const active = statusFilter === p.key;
          return (
            <PresetChip
              key={p.key}
              label={p.label}
              tone={p.tone}
              active={active}
              onToggle={() => setStatusFilter(active ? '' : p.key)}
            />
          );
        })}
      </div>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[9%] pl-4">Date</TableHead>
              <TableHead className="w-[42%]">Description</TableHead>
              <TableHead className="w-[14%]">Category</TableHead>
              <TableHead className="w-[9%]">Pool</TableHead>
              <TableHead className="w-[11%] pr-6 text-end">Amount</TableHead>
              <TableHead className="w-[15%] pr-3 text-end" />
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
                  isFocused={focusId != null && Number(focusId) === e.id}
                  focusedRef={focusedRef}
                  permissions={{
                    void: canVoid,
                    unflag: canUnflag,
                    reject: canReject,
                    approve: canApprove,
                    audit: canViewAudit,
                    // Server enforces `cashflow_expense_create` on the
                    // resulting POST /store; the slug above is purely a UX
                    // gate so the Copy icon doesn't show for users who
                    // can't actually persist the duplicate.
                    duplicate: canDuplicate && canCreate,
                  }}
                  busyId={unflag.isPending ? unflag.variables ?? null : null}
                  onUnflag={() => setDialog({ kind: 'unflag', expense: e })}
                  onVoid={() => setDialog({ kind: 'void', expense: e })}
                  onReject={() => setDialog({ kind: 'reject', expense: e })}
                  onApprove={() => approve.mutate(e.id)}
                  onAudit={() => setDialog({ kind: 'audit', expense: e })}
                  onView={() => setDialog({ kind: 'view', expense: e })}
                  onPreviewAttachment={(url) => setPreview({ kind: 'legacy', url })}
                  onPreviewAttachments={(atts) => setPreview({ kind: 'attachments', attachments: atts })}
                  onDuplicate={() => setDialog({ kind: 'duplicate', expense: e })}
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
              {hasFilters || statusFilter ? 'No payments match these filters' : 'No payments recorded yet'}
            </h3>
            {!hasFilters && !statusFilter && canCreate && (
              <Button size="sm" className="mt-3" onClick={() => setDialog({ kind: 'create' })}>
                <Plus className="size-3.5" /> Record your first payment
              </Button>
            )}
          </div>
        )}

        {list.error && (
          <ErrorBox className="rounded-none border-t border-hairline">
            Couldn't load payments: {(list.error as Error).message}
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
      {dialog.kind === 'duplicate' && (
        <ExpenseFormDialog
          mode="create"
          prefillFrom={dialog.expense}
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'closed' })}
        />
      )}
      {dialog.kind === 'edit' && (
        <ExpenseFormDialog
          mode="edit"
          expense={dialog.expense}
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'closed' })}
        />
      )}
      {dialog.kind === 'unflag' && (
        <UnflagConfirmDialog
          expense={dialog.expense}
          busy={unflag.isPending}
          onClose={() => setDialog({ kind: 'closed' })}
          onConfirm={() => {
            unflag.mutate(dialog.expense.id, {
              onSuccess: () => setDialog({ kind: 'closed' }),
            });
          }}
        />
      )}
      <ReasonPromptDialog
        open={dialog.kind === 'void'}
        onClose={() => setDialog({ kind: 'closed' })}
        icon={Ban}
        title="Void payment?"
        description="Voiding reverses any pool debit. The entry stays visible in audit logs."
        mutate={(reason) => voidExpense((dialog as { expense: ExpenseListItem }).expense?.id ?? 0, reason)}
        successMessage="Payment voided."
        // Void rewinds the pool deduction, so Settings page pool balances
        // need to refresh alongside the expense list.
        invalidateKey={[['cashflow', 'expenses'], ['cashflow', 'settings']]}
        submitLabel="Void"
        minLength={10}
      />
      <ReasonPromptDialog
        open={dialog.kind === 'reject'}
        onClose={() => setDialog({ kind: 'closed' })}
        icon={RotateCcw}
        title="Reject — send back to creator?"
        description="The creator can edit this row to apply your fixes (even without the global edit permission). When they save, it moves to Pending for your re-approval. Pool balance is unchanged — use Void to actually reverse the cash event."
        mutate={(reason) => rejectExpense((dialog as { expense: ExpenseListItem }).expense?.id ?? 0, reason)}
        successMessage="Payment rejected — sent back for revision."
        invalidateKey={[['cashflow', 'expenses']]}
        submitLabel="Reject"
        minLength={5}
      />
      {dialog.kind === 'audit' && (
        <AuditTrailDialog
          open
          onClose={() => setDialog({ kind: 'closed' })}
          title={`Audit trail · ${dialog.expense.description}`}
          description={
            <>
              {formatCurrency(Number(dialog.expense.amount))} · {formatTableDate(dialog.expense.expense_date).date}
            </>
          }
          queryKey={['cashflow', 'expenses', 'audit', dialog.expense.id]}
          fetcher={(signal) => fetchExpenseAudit(dialog.expense.id, signal)}
        />
      )}
      {dialog.kind === 'view' && (
        <ExpenseViewDialog
          open
          onClose={() => setDialog({ kind: 'closed' })}
          expense={dialog.expense}
          onPreviewAttachment={(url) => setPreview({ kind: 'legacy', url })}
          /* Click an uploaded attachment in the body → open the gallery
             with that file focused. Same modal as the row's paperclip,
             so the preview flow is unified across the page. */
          onPreviewAttachments={(atts, idx) =>
            setPreview({ kind: 'attachments', attachments: atts, initialIndex: idx })
          }
          /* Edit is gated by permission AND row-state. Voided rows are
             immutable. The creator can edit their own rejected row
             even without `cashflow_expense_edit` (escape hatch). */
          onRequestEdit={
            canEditExpense(dialog.expense) && !dialog.expense.voided_at
              ? () => setDialog({ kind: 'edit', expense: dialog.expense })
              : undefined
          }
          /* Click-through for Reused-receipt #IDs. Fetches the target row
             through the existing list endpoint (server applies account
             scoping) and swaps it into the open drawer, so the user can
             investigate the conflict without unmounting the dialog. */
          onOpenExpense={async (id) => {
            try {
              const row = await fetchExpenseById(id);
              if (row) {
                setDialog({ kind: 'view', expense: row });
              } else {
                toast.error(`Payment #${id} is no longer available.`);
              }
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Could not open payment';
              toast.error(msg);
            }
          }}
        />
      )}
      {preview && (
        <AttachmentGalleryDialog
          open
          onClose={() => setPreview(null)}
          {...(preview.kind === 'attachments'
            ? { attachments: preview.attachments, initialIndex: preview.initialIndex }
            : { legacyUrl: preview.url })}
        />
      )}
    </div>
  );
}

function ExpenseRow({
  expense: e,
  permissions,
  busyId,
  isFocused,
  focusedRef,
  onUnflag,
  onVoid,
  onReject,
  onApprove,
  onAudit,
  onView,
  onPreviewAttachment,
  onPreviewAttachments,
  onDuplicate,
}: {
  expense: ExpenseListItem;
  permissions: {
    void: boolean;
    unflag: boolean;
    reject: boolean;
    approve: boolean;
    audit: boolean;
    duplicate: boolean;
  };
  busyId: number | null;
  /** True when this row matches the `?focus=<id>` query param. Drives a
   *  ring highlight + scroll-into-view via the parent's ref callback. */
  isFocused: boolean;
  focusedRef: React.RefObject<HTMLTableRowElement | null>;
  onUnflag: () => void;
  onVoid: () => void;
  onReject: () => void;
  onApprove: () => void;
  onAudit: () => void;
  onView: () => void;
  onPreviewAttachment: (url: string) => void;
  /** Multi-file gallery for uploaded `expense_attachments`. Distinct from
   *  the legacy single-URL preview so the row can choose between them. */
  onPreviewAttachments: (attachments: ExpenseAttachment[]) => void;
  onDuplicate: () => void;
}) {
  const voided = !!e.voided_at;
  const flagged = !!e.is_flagged && !voided;
  const pool = e.paidFromPool ?? e.paid_from_pool;
  const poolFullLabel = pool?.name ?? (e.staff?.name ? `Staff: ${e.staff.name}` : '—');
  // Compact the visible label but keep the original on hover via `title`.
  const poolLabel = pool?.name ? shortPoolName(pool.name) : poolFullLabel;
  const isBusy = busyId === e.id;

  return (
    <TableRow
      ref={isFocused ? focusedRef : undefined}
      className={cn(
        'group',
        voided && 'opacity-70',
        // Status-driven left border. Voided takes priority since it implies
        // both the row is no longer actionable AND any flag is stale.
        voided
          ? 'border-l-2 border-l-fg-subtle/40'
          : flagged
            ? 'border-l-2 border-l-warning'
            : e.status === 'rejected'
              ? 'border-l-2 border-l-danger'
              : null,
        // Soft highlight when this row matches the `?focus=<id>` drill-down.
        isFocused && 'bg-accent-cyan/10 ring-1 ring-inset ring-accent-cyan/30',
      )}
    >
      <TableCell className="py-2.5 pl-4 text-[12.5px] text-fg-muted nums-tabular whitespace-nowrap">
        {formatTableDate(e.expense_date).date}
      </TableCell>
      <TableCell>
        <div className="flex items-start gap-2">
          {/* Payment marker — tight inline chip pairing the Receipt
              icon (visual identity) with `#<id>` (the actual info).
              No ring, minimal padding, half the prior height — the
              chip should read as "row metadata" not "header card".
              `select-all` scoped to the number so double-click copies
              `#234` without the icon. Mirrors the `#234` syntax used
              by Reused-receipt matches and the view-drawer kicker. */}
          <span
            className="inline-flex h-5 shrink-0 items-center gap-0.5 self-center rounded-md bg-accent-cyan/10 pl-1 pr-1.5 leading-none text-accent-cyan-hover"
            title={`Payment #${e.id}`}
          >
            <Receipt className="size-3 shrink-0" aria-hidden />
            <span className="select-all font-mono text-[10px] font-semibold tabular-nums">
              {e.id}
            </span>
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              {/* Description text is the primary click target for opening
                  the View dialog — the standalone Eye icon in the row's
                  action column was retired 2026-05-13 in favour of this
                  click affordance. */}
              <button
                type="button"
                onClick={onView}
                title="View payment details"
                className="cursor-pointer truncate text-left text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan focus:outline-none focus-visible:underline"
              >
                {e.description}
              </button>
              {/* Status chip — only shown for attention states (Approved is
                  the silent default). Sits inline with the description so
                  the Status column can be retired entirely. */}
              {voided ? (
                <Badge variant="neutral" dot>Voided</Badge>
              ) : e.status === 'approved' ? null : (
                <StatusBadge status={e.status} />
              )}
              {/* Attachment chip — paperclip + file count, cyan-tinted
                  pill. Count covers uploaded files (preferred) or the
                  legacy URL as a single item. Clicking opens the unified
                  gallery (gallery mode for uploads, Drive iframe for
                  the legacy link). Flag status follows below; edit
                  status lives in the audit-trail action. */}
              {(() => {
                const uploaded = e.attachments?.length ?? 0;
                const count = uploaded > 0 ? uploaded : (e.attachment_url ? 1 : 0);
                if (count === 0) return null;
                const label = `${count} file${count === 1 ? '' : 's'} — preview`;
                return (
                  <button
                    type="button"
                    aria-label={label}
                    title={label}
                    className="inline-flex shrink-0 items-center gap-0.5 rounded-md px-1 py-0.5 text-[11px] font-medium text-fg-subtle transition-colors hover:bg-surface hover:text-accent-cyan focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      // Gallery wins when uploads exist (carries more
                      // files); legacy URL only fires when there are
                      // no uploads at all.
                      if (uploaded > 0 && e.attachments) {
                        onPreviewAttachments(e.attachments);
                      } else if (e.attachment_url) {
                        onPreviewAttachment(e.attachment_url);
                      }
                    }}
                  >
                    <Paperclip className="size-3" aria-hidden />
                    <span className="tabular-nums">{count}</span>
                  </button>
                );
              })()}
              {flagged && (
                <span
                  tabIndex={0}
                  aria-label={`Flagged: ${e.flag_reason ?? 'reason unavailable'}`}
                  title={e.flag_reason ?? 'Flagged'}
                  className="inline-flex shrink-0 cursor-help items-center gap-0.5 rounded text-[11px] font-medium text-warning focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                >
                  <Flag className="size-3" aria-hidden />
                  <span className="truncate">{firstFlagReason(e.flag_reason)}</span>
                  {extraFlagCount(e.flag_reason) > 0 && (
                    <span
                      aria-hidden
                      className="ml-0.5 rounded-full bg-warning/15 px-1 py-px text-[10px] font-semibold leading-none text-warning"
                    >
                      +{extraFlagCount(e.flag_reason)}
                    </span>
                  )}
                </span>
              )}
            </div>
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
        <div className="line-clamp-2 break-words" title={e.category?.name ?? undefined}>
          {e.category?.name ?? '—'}
        </div>
      </TableCell>
      <TableCell className="text-[12.5px] text-fg-muted">
        <div className="line-clamp-2 break-words" title={poolFullLabel}>
          {poolLabel}
        </div>
      </TableCell>
      <TableCell className="pr-6 text-end text-[13px] font-medium tabular-nums text-fg">
        {formatCurrency(Number(e.amount))}
      </TableCell>
      <TableCell className="pr-3 text-end">
        <div className="flex items-center justify-end gap-0.5">
          {/* View action retired 2026-05-13 — click the description text
              in the row instead. */}
          {!voided && flagged && permissions.unflag && (
            <RowAction icon={AlertTriangle} label="Unflag" busy={isBusy} onClick={onUnflag} />
          )}
          {/* Edit action moved into the View dialog footer 2026-05-13.
              The row's description button opens View; the dialog then
              gates the Edit button on cashflow_expense_edit. */}
          {/* Approve — visible on both Pending AND Rejected rows.
              Pending = accountant's fix is ready for sign-off.
              Rejected = admin is overriding their own reject (undoing
              the mistake, or re-approving without the accountant
              cycle). Both transitions re-debit the pool on save. */}
          {!voided && (e.status === 'pending' || e.status === 'rejected') && permissions.approve && (
            <RowAction icon={Check} label="Approve" tone="success" onClick={onApprove} />
          )}
          {/* Reject = "send back to the creator for revisions". Available
              on Approved + Pending rows; hidden on already-Rejected and
              voided rows. */}
          {!voided && (e.status === 'approved' || e.status === 'pending') && permissions.reject && (
            <RowAction icon={RotateCcw} label="Reject — send back" onClick={onReject} />
          )}
          {!voided && permissions.void && (
            <RowAction icon={Ban} label="Void" tone="danger" onClick={onVoid} />
          )}
          {voided && permissions.duplicate && (
            <RowAction icon={Copy} label="Duplicate as new" onClick={onDuplicate} />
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
  // Approved is the silent default and renders nothing.
  // Rejected = admin sent the row back to the creator for fixes
  //   (pool refunded, row not counted in books).
  // Pending = accountant submitted the fix; awaiting admin re-approval
  //   (pool still refunded — re-debits when admin clicks Approve).
  switch (status) {
    case 'rejected':
      return <Badge variant="danger" dot>Rejected</Badge>;
    case 'pending':
      return <Badge variant="warning" dot>Pending re-approval</Badge>;
    case 'approved':
    default:
      return null;
  }
}

function RowAction({
  icon: Icon,
  label,
  tone,
  busy,
  disabled,
  title,
  onClick,
}: {
  icon: typeof Ban;
  label: string;
  tone?: 'success' | 'danger';
  busy?: boolean;
  disabled?: boolean;
  title?: string;
  onClick: () => void;
}) {
  const isDisabled = busy || disabled;
  return (
    <button
      type="button"
      aria-label={label}
      title={title ?? label}
      onClick={onClick}
      disabled={isDisabled}
      className={cn(
        'inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors',
        'hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
        tone === 'success' && 'hover:text-success',
        tone === 'danger' && 'hover:text-danger',
        !tone && 'hover:text-fg',
        isDisabled && 'cursor-not-allowed opacity-50 hover:bg-transparent',
        busy && 'opacity-60',
      )}
    >
      {busy ? <Spinner className="size-3.5" /> : <Icon className="size-3.5" />}
    </button>
  );
}

/**
 * Confirm dialog for the Unflag row action. Surfaces the row's current
 * flag reasons so the admin sees exactly what they're dismissing before
 * the flag state is cleared (the audit trail still preserves the prior
 * reason — see CashFlowExpensesController::expensesUnflag).
 */
function UnflagConfirmDialog({
  expense,
  busy,
  onClose,
  onConfirm,
}: {
  expense: ExpenseListItem;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const reasons = (expense.flag_reason ?? '')
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  return (
    <Dialog open onOpenChange={(next) => !busy && !next && onClose()}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={AlertTriangle}
          tone="warning"
          title="Clear flag on this payment?"
          description={
            <>
              <span className="font-medium text-fg">{expense.description}</span> · {formatCurrency(Number(expense.amount))}
              <br />
              The flag will be removed from the row. The prior reason stays in the audit trail.
            </>
          }
        />
        <div className="px-5 pt-3 pb-1">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
            Current flag {reasons.length === 1 ? 'reason' : 'reasons'}
          </div>
          {reasons.length > 0 ? (
            <ul className="mt-1.5 space-y-1">
              {reasons.map((r, i) => (
                <li
                  key={`${r}-${i}`}
                  className="flex items-start gap-1.5 rounded-md bg-warning-soft/40 px-2.5 py-1.5 text-[12.5px] text-fg ring-1 ring-inset ring-warning/20"
                >
                  <Flag className="mt-0.5 size-3 shrink-0 text-warning" aria-hidden />
                  <span>{r}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-1.5 text-[12.5px] text-fg-subtle">No reason recorded.</div>
          )}
        </div>
        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button size="sm" onClick={onConfirm} disabled={busy}>
            {busy && <Spinner />}
            Clear flag
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

