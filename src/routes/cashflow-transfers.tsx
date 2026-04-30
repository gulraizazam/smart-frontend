import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  ArrowRightLeft,
  Ban,
  CalendarDays,
  ExternalLink,
  History,
  Pencil,
  Plus,
  Search,
  X,
} from 'lucide-react';
import {
  type CashTransferItem,
  type TransferMethod,
  fetchExpenseFormData,
  fetchTransferAudit,
  fetchTransfers,
  voidTransfer,
} from '@/lib/cashflow-api';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';
import { usePermissions } from '@/lib/permissions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DataTablePagination } from '@/components/ui/data-table-pagination';
import { ErrorBox } from '@/components/ui/error-box';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { FilterPill } from '@/components/filters/filter-pill';
import { DateRangePicker, formatDateRangeLabel } from '@/components/filters/date-range-picker';
import { TransferFormDialog } from '@/components/cashflow/transfer-form-dialog';
import { ReasonPromptDialog } from '@/components/cashflow/reason-prompt-dialog';
import { AuditTrailDialog } from '@/components/cashflow/audit-trail-dialog';

type DialogState =
  | { kind: 'closed' }
  | { kind: 'create' }
  | { kind: 'edit'; transfer: CashTransferItem }
  | { kind: 'void'; transfer: CashTransferItem }
  | { kind: 'audit'; transfer: CashTransferItem };

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

const METHOD_LABEL: Record<TransferMethod, string> = {
  physical_cash: 'Physical cash',
  bank_deposit: 'Bank deposit',
};

export default function CashFlowTransfersPage() {
  const { has } = usePermissions();
  const canView = has('cashflow_transfer_view') || has('cashflow_manage');
  const canCreate = has('cashflow_transfer_create');
  const canEdit = has('cashflow_transfer_edit');
  const canVoid = has('cashflow_transfer_void');
  const canAudit = has('cashflow_audit_view');

  const [poolId, setPoolId] = useState<string>('');
  const [method, setMethod] = useState<string>('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [dialog, setDialog] = useState<DialogState>({ kind: 'closed' });

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [poolId, method, debouncedSearch, dateFrom, dateTo, perPage]);

  const formData = useQuery({
    queryKey: ['cashflow', 'expense-form-data'],
    queryFn: ({ signal }) => fetchExpenseFormData(signal),
    enabled: canView,
    staleTime: 60_000,
  });

  const list = useQuery({
    queryKey: ['cashflow', 'transfers', poolId, method, debouncedSearch, dateFrom, dateTo, page, perPage] as const,
    queryFn: ({ signal }) =>
      fetchTransfers(
        {
          pool_id: poolId ? Number(poolId) : undefined,
          method: (method as TransferMethod) || undefined,
          search: debouncedSearch || undefined,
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

  const clearAll = () => {
    setSearch('');
    setPoolId('');
    setMethod('');
    setDateFrom('');
    setDateTo('');
  };

  const hasFilters =
    !!debouncedSearch || !!poolId || !!method || !!dateFrom || !!dateTo;

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Transfers</h1>
          <p className="mt-2 text-[13px] text-fg-muted">You don't have permission to view transfers.</p>
        </Card>
      </div>
    );
  }

  const rows = list.data?.data ?? [];
  const meta = list.data?.meta;
  const total = meta?.total ?? 0;

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight">Cash Transfers</h1>
          {total > 0 && (
            <span className="text-[13px] text-fg-subtle nums-tabular">
              <span className="font-medium text-fg-muted">{total.toLocaleString()}</span> total
            </span>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {canCreate && (
            <Button size="sm" onClick={() => setDialog({ kind: 'create' })}>
              <Plus className="size-3.5" /> New transfer
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <div className="relative min-w-[260px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search reference / notes…"
            aria-label="Search transfers"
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
          label="Pool"
          value={poolId}
          onChange={setPoolId}
          options={(formData.data?.pools ?? []).map((p) => ({ value: String(p.id), label: p.name }))}
        />
        <FilterSelect
          label="Method"
          value={method}
          onChange={setMethod}
          options={[
            { value: 'physical_cash', label: 'Physical cash' },
            { value: 'bank_deposit', label: 'Bank deposit' },
          ]}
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
              <TableHead className="w-[22%]">From pool</TableHead>
              <TableHead className="w-[22%]">To pool</TableHead>
              <TableHead className="w-[12%] text-end">Amount</TableHead>
              <TableHead className="w-[12%]">Method</TableHead>
              <TableHead className="w-[12%]">By</TableHead>
              <TableHead className="w-[10%] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading &&
              Array.from({ length: 8 }).map((_, i) => (
                <TableRow key={`tr-sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-20" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-32" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-32" /></TableCell>
                  <TableCell className="text-end"><Skeleton className="ml-auto h-4 w-20" /></TableCell>
                  <TableCell><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-20" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}

            {!list.isLoading &&
              rows.map((t) => (
                <TransferRow
                  key={t.id}
                  transfer={t}
                  permissions={{ edit: canEdit, void: canVoid, audit: canAudit }}
                  onEdit={() => setDialog({ kind: 'edit', transfer: t })}
                  onVoid={() => setDialog({ kind: 'void', transfer: t })}
                  onAudit={() => setDialog({ kind: 'audit', transfer: t })}
                />
              ))}
          </TableBody>
        </Table>

        {!list.isLoading && rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <ArrowRightLeft className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">
              {hasFilters ? 'No transfers match these filters' : 'No cash transfers recorded yet'}
            </h3>
            {!hasFilters && canCreate && (
              <Button size="sm" className="mt-3" onClick={() => setDialog({ kind: 'create' })}>
                <Plus className="size-3.5" /> Record your first transfer
              </Button>
            )}
          </div>
        )}

        {list.error && (
          <ErrorBox className="rounded-none border-t border-hairline">
            Couldn't load transfers: {(list.error as Error).message}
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

      <TransferFormDialog
        mode="create"
        open={dialog.kind === 'create'}
        onOpenChange={(o) => !o && setDialog({ kind: 'closed' })}
      />
      {dialog.kind === 'edit' && (
        <TransferFormDialog
          mode="edit"
          transfer={dialog.transfer}
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'closed' })}
        />
      )}
      <ReasonPromptDialog
        open={dialog.kind === 'void'}
        onClose={() => setDialog({ kind: 'closed' })}
        icon={Ban}
        title="Void transfer?"
        description="The reverse pool credit/debit will be applied. The entry remains in the audit log."
        mutate={(reason) => voidTransfer((dialog as { transfer: CashTransferItem }).transfer?.id ?? 0, reason)}
        successMessage="Transfer voided."
        invalidateKey={['cashflow', 'transfers']}
        submitLabel="Void"
        minLength={5}
        maxLength={100}
      />
      {dialog.kind === 'audit' && (
        <AuditTrailDialog
          open
          onClose={() => setDialog({ kind: 'closed' })}
          title={`Audit trail · transfer #${dialog.transfer.id}`}
          description={
            <>
              {formatCurrency(Number(dialog.transfer.amount))} · {dialog.transfer.transfer_date.slice(0, 10)}
            </>
          }
          queryKey={['cashflow', 'transfers', 'audit', dialog.transfer.id]}
          fetcher={(signal) => fetchTransferAudit(dialog.transfer.id, signal)}
        />
      )}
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

function TransferRow({
  transfer: t,
  permissions,
  onEdit,
  onVoid,
  onAudit,
}: {
  transfer: CashTransferItem;
  permissions: { edit: boolean; void: boolean; audit: boolean };
  onEdit: () => void;
  onVoid: () => void;
  onAudit: () => void;
}) {
  const voided = !!t.voided_at;
  const fromPool = t.fromPool ?? t.from_pool;
  const toPool = t.toPool ?? t.to_pool;

  return (
    <TableRow className={cn('group', voided && 'opacity-70')}>
      <TableCell className="py-2.5 pl-4 text-[12.5px] text-fg-muted nums-tabular">
        {t.transfer_date.slice(0, 10)}
      </TableCell>
      <TableCell>
        <div className="flex items-center gap-2">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent-amber/10 text-accent-amber">
            <ArrowRightLeft className="size-3.5 -scale-x-100" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-[13px] font-medium text-fg">{fromPool?.name ?? '—'}</div>
            {fromPool?.location?.name && (
              <div className="truncate text-[11px] text-fg-subtle">{fromPool.location.name}</div>
            )}
          </div>
        </div>
      </TableCell>
      <TableCell>
        <div className="flex items-center gap-2">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-success-soft text-success">
            <ArrowRightLeft className="size-3.5" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-[13px] font-medium text-fg">{toPool?.name ?? '—'}</div>
            {toPool?.location?.name && (
              <div className="truncate text-[11px] text-fg-subtle">{toPool.location.name}</div>
            )}
          </div>
        </div>
      </TableCell>
      <TableCell className="text-end text-[13px] font-medium tabular-nums text-fg">
        {formatCurrency(Number(t.amount))}
      </TableCell>
      <TableCell>
        <div className="flex flex-wrap items-center gap-1">
          <Badge variant={t.method === 'bank_deposit' ? 'accent' : 'neutral'}>
            {METHOD_LABEL[t.method]}
          </Badge>
          {voided && <Badge variant="neutral" dot>Voided</Badge>}
        </div>
      </TableCell>
      <TableCell className="text-[12.5px] text-fg-muted">
        <span className="truncate">{t.creator?.name ?? '—'}</span>
      </TableCell>
      <TableCell className="pr-3 text-end">
        <div className="flex items-center justify-end gap-0.5">
          {t.attachment_url && (
            <a
              href={t.attachment_url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open attachment"
              title="Open attachment"
              className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            >
              <ExternalLink className="size-3.5" />
            </a>
          )}
          {!voided && permissions.edit && (
            <RowAction icon={Pencil} label="Edit" onClick={onEdit} />
          )}
          {!voided && permissions.void && (
            <RowAction icon={Ban} label="Void" tone="danger" onClick={onVoid} />
          )}
          {permissions.audit && <RowAction icon={History} label="Audit trail" onClick={onAudit} />}
        </div>
      </TableCell>
    </TableRow>
  );
}

function RowAction({
  icon: Icon,
  label,
  tone,
  onClick,
}: {
  icon: typeof Pencil;
  label: string;
  tone?: 'danger';
  onClick: () => void;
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
        tone === 'danger' ? 'hover:text-danger' : 'hover:text-fg',
      )}
    >
      <Icon className="size-3.5" />
    </button>
  );
}
