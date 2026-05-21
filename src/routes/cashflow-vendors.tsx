import { useEffect, useMemo, useState } from 'react';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  ArrowRightLeft,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  History,
  Inbox,
  Pencil,
  Plus,
  Receipt,
  Store,
  Trash2,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { ApiError } from '@/lib/api';
import {
  type CashFlowVendor,
  type VendorLedgerResponse,
  type VendorRequest,
  type VendorTransaction,
  deleteVendorTransaction,
  fetchAllVendorTransactions,
  fetchVendorLedger,
  fetchVendorRequests,
  fetchVendorTransactionAudit,
  getVendorTransactionAttachmentSignedUrl,
  fetchVendors,
  toggleVendorActive,
} from '@/lib/cashflow-api';
import { cn } from '@/lib/cn';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { CurrencyFigure } from '@/components/ui/currency-figure';
import { DateTimeCell } from '@/components/ui/date-time-cell';
import { DataTablePagination } from '@/components/ui/data-table-pagination';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
  DialogSheet,
  DialogTitle,
} from '@/components/ui/dialog';
import { ErrorBox } from '@/components/ui/error-box';
import { ExportCsvButton } from '@/components/ui/export-csv-button';
import { ListPageHeader } from '@/components/ui/list-page-header';
import { ListSearchInput } from '@/components/ui/list-search-input';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { StatusToggle } from '@/components/ui/status-toggle';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { FilterPill } from '@/components/filters/filter-pill';
import { PresetChip } from '@/components/ui/preset-chip';
import { DateRangePicker, formatDateRangeLabel } from '@/components/filters/date-range-picker';
import { VendorFormDialog } from '@/components/cashflow/vendor-form-dialog';
import { VendorPurchaseDialog } from '@/components/cashflow/vendor-purchase-dialog';
import { VendorDeliverDialog } from '@/components/cashflow/vendor-deliver-dialog';
import { VendorRequestReviewDialog } from '@/components/cashflow/vendor-request-review-dialog';
import { AuditTrailTimeline } from '@/components/cashflow/audit-trail-timeline';
import { AttachmentOpenButton } from '@/components/cashflow/attachment-open-button';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];


type ListSort = 'name' | 'outstanding_desc' | 'outstanding_asc';

type VendorDialog =
  | { kind: 'closed' }
  | { kind: 'create-vendor' }
  | { kind: 'edit-vendor'; vendor: CashFlowVendor }
  | { kind: 'create-purchase'; vendor: CashFlowVendor | null }
  | { kind: 'edit-purchase'; vendor: CashFlowVendor; tx: VendorTransaction }
  | { kind: 'deliver'; vendor: CashFlowVendor; tx: VendorTransaction }
  | { kind: 'delete-tx'; vendor: CashFlowVendor; tx: VendorTransaction }
  | { kind: 'request' }
  | { kind: 'review-request'; req: VendorRequest };

/** One sign + colour convention everywhere (replaces the Type column): a
 *  purchase increases what we owe — shown "+" / danger; a payment reduces
 *  it — shown "-" / success. The sign keeps the distinction legible
 *  without relying on colour alone. */
function txTone(tx: VendorTransaction): string {
  return tx.type === 'purchase' ? 'text-danger' : 'text-success';
}
function txSign(tx: VendorTransaction): string {
  return tx.type === 'purchase' ? '+' : '-';
}
/** User-facing label for the transaction type. The DB value stays
 *  `purchase`; the product name for it is "Order" (payments unchanged). */
function txTypeLabel(tx: VendorTransaction): string {
  return tx.type === 'purchase' ? 'Order' : 'Payment';
}
/** The description shown (and searched) everywhere: the source
 *  expense's own text for expense-linked rows, else the row's own
 *  description (boilerplate "Payment via expense #N" for those rows).
 *  Single source for the table, the drawer, and the panel search. */
function txDescription(tx: VendorTransaction): string | null {
  return tx.expense?.description?.trim() ? tx.expense.description : tx.description;
}

export default function CashFlowVendorsPage() {
  const { has } = usePermissions();
  const canView = has('cashflow.vendor.view') || has('cashflow.vendor.manage') || has('cashflow.manage');
  const canCreate = has('cashflow.vendor.create');
  const canEdit = has('cashflow.vendor.edit');
  const canToggle = has('cashflow.vendor.toggle');
  const canTransaction = has('cashflow.vendor.transaction.create');
  const canDeliver = has('cashflow.vendor.deliver');
  const canTransactionEdit = has('cashflow.vendor.transaction.edit');
  const canTransactionDelete = has('cashflow.vendor.transaction.delete');
  const canManage = has('cashflow.vendor.manage');
  const canRequest = has('cashflow.vendor.request');
  const canAudit = has('cashflow.audit.view');
  const canExport = has('cashflow.vendor.ledger.export');

  const [searchParams, setSearchParams] = useSearchParams();
  const vendorParam = searchParams.get('vendor');
  const selectedVendorId = vendorParam ? Number(vendorParam) : null;

  const selectVendor = (id: number | null) => {
    const next = new URLSearchParams(searchParams);
    if (id == null) next.delete('vendor');
    else next.set('vendor', String(id));
    setSearchParams(next, { replace: true });
  };

  const [dialog, setDialog] = useState<VendorDialog>({ kind: 'closed' });
  // Right-side detail drawer (mirrors the Cash Movements detail sheet).
  const [selectedTx, setSelectedTx] = useState<VendorTransaction | null>(null);

  // Right-panel filters. Search/type/status are per-vendor drill-downs
  // and reset on vendor switch; the date range is a cross-vendor lens
  // (compare the same period vendor-to-vendor) and intentionally
  // persists across switches.
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'' | 'purchase' | 'payment'>('');
  const [statusFilter, setStatusFilter] = useState<'' | 'ordered' | 'delivered'>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);

  const vendorKey = selectedVendorId == null ? 'all' : String(selectedVendorId);
  useEffect(() => {
    // NB: dateFrom/dateTo are deliberately NOT reset here — the date
    // range sticks across vendor navigation so the user can check each
    // vendor's records within the same period.
    setSearch('');
    setTypeFilter('');
    setStatusFilter('');
    setPage(1);
    setSelectedTx(null);
  }, [vendorKey]);
  useEffect(() => setPage(1), [typeFilter, statusFilter, dateFrom, dateTo, perPage]);

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Vendors</h1>
          <p className="mt-2 text-[13px] text-fg-muted">You don't have permission to view vendors.</p>
        </Card>
      </div>
    );
  }

  const hasFilters = !!search || !!typeFilter || !!statusFilter || !!dateFrom || !!dateTo;
  // Per-vendor uses the ledger export; "All vendors" uses the unified
  // cross-vendor export (exportVendorLedger(null, …)). Same filter
  // params either way, so the button works on both views.
  const vendorExportUrl = (() => {
    const sp = new URLSearchParams();
    if (typeFilter) sp.set('type', typeFilter);
    if (statusFilter) sp.set('status', statusFilter);
    if (dateFrom) sp.set('date_from', dateFrom);
    if (dateTo) sp.set('date_to', dateTo);
    const qs = sp.toString();
    return selectedVendorId != null
      ? `/api/cashflow/vendors/${selectedVendorId}/ledger/export?${qs}`
      : `/api/cashflow/vendors/transactions/export?${qs}`;
  })();

  const ledger = useQuery({
    queryKey: [
      'cashflow', 'vendor-transactions',
      selectedVendorId, typeFilter, statusFilter, dateFrom, dateTo, page, perPage,
    ] as const,
    queryFn: ({ signal }) => {
      const filters = {
        type: typeFilter || undefined,
        status: statusFilter || undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
        per_page: perPage,
        page,
      };
      return selectedVendorId == null
        ? fetchAllVendorTransactions(filters, signal)
        : fetchVendorLedger(selectedVendorId, filters, signal);
    },
    enabled: canView,
    placeholderData: keepPreviousData,
  });

  const data: VendorLedgerResponse | undefined = ledger.data;
  const vendor = data?.vendor ?? null;

  // Backend has no free-text param on the ledger — filter the loaded
  // page client-side (mirrors the Cash Movements ledger).
  const term = search.trim().toLowerCase();
  const rows = useMemo(() => {
    const all = data?.transactions.data ?? [];
    if (!term) return all;
    return all.filter((t) => {
      const shownDesc = txDescription(t) ?? '';
      return (
        shownDesc.toLowerCase().includes(term) ||
        (t.reference_no ?? '').toLowerCase().includes(term) ||
        (t.vendor?.name ?? '').toLowerCase().includes(term) ||
        String(t.amount).includes(term)
      );
    });
  }, [data, term]);

  const openVendorPurchase = (v: CashFlowVendor | null) =>
    setDialog({ kind: 'create-purchase', vendor: v });

  return (
    <div className="mx-auto flex h-[calc(100vh-3.5rem)] max-w-[1500px] flex-col space-y-3 overflow-hidden px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader
        title="Vendors"
        actions={
          <div className="flex items-center gap-2">
            {canExport && (
              <ExportCsvButton
                url={vendorExportUrl}
                confirm={{
                  description:
                    'Downloads the vendor transactions for the current filters and period as a CSV file.',
                }}
              />
            )}
            {canTransaction && (
              <Button size="sm" onClick={() => openVendorPurchase(vendor)}>
                <Plus className="size-3.5" /> New order
              </Button>
            )}
          </div>
        }
      />

      {/* Master–detail workspace: shared <Card>, square corners, two panes
          each owning its own scroll (same as Cash Movements). */}
      <Card className="flex min-h-0 flex-1 rounded-none">
        <div className="hidden w-[300px] shrink-0 border-r border-hairline lg:flex">
          <VendorRail
            selectedVendorId={selectedVendorId}
            onSelect={selectVendor}
            canManage={canManage}
            canCreate={canCreate}
            canRequest={canRequest}
            onCreateVendor={() => setDialog({ kind: 'create-vendor' })}
            onAddRequest={() => setDialog({ kind: 'request' })}
            onReviewRequest={(req) => setDialog({ kind: 'review-request', req })}
          />
        </div>

        {/* Right pane: pinned contextual filter bar over a scroll region. */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-col gap-1.5 px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
            <ListSearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search this view…"
              ariaLabel="Search records"
            />
            <FilterPill
              icon={CalendarDays}
              label="Date range"
              value={formatDateRangeLabel(dateFrom, dateTo)}
              // The ledger silently defaults to month-to-date when no
              // range is set; surface that resolved window here so the
              // pill is the single source of "what period is this?"
              // (replaces the old caption inside the KPI strip).
              resolvedValue={formatDateRangeLabel(data?.date_from ?? '', data?.date_to ?? '')}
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
            </div>
            {/* Quick filters — single labelled row (standard across the
                cash-flow pages). Order conveys the sense: Orders followed
                by its own statuses (Status applies to Orders only), then
                Payments. No "All" chip / no global Clear: an active chip
                toggles off. */}
            <div
              data-testid="quick-filters"
              className="flex flex-wrap items-center gap-1.5"
            >
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-fg-subtle">
                Quick filters
              </span>
              <PresetChip
                label="Orders"
                tone="rose"
                active={typeFilter === 'purchase'}
                onToggle={() => setTypeFilter(typeFilter === 'purchase' ? '' : 'purchase')}
              />
              <PresetChip
                label="Awaiting delivery"
                tone="amber"
                active={statusFilter === 'ordered'}
                onToggle={() => setStatusFilter(statusFilter === 'ordered' ? '' : 'ordered')}
              />
              <PresetChip
                label="Delivered"
                tone="emerald"
                active={statusFilter === 'delivered'}
                onToggle={() => setStatusFilter(statusFilter === 'delivered' ? '' : 'delivered')}
              />
              <PresetChip
                label="Payments"
                tone="emerald"
                active={typeFilter === 'payment'}
                onToggle={() => setTypeFilter(typeFilter === 'payment' ? '' : 'payment')}
              />
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            <VendorPanelHeader
              vendor={vendor}
              data={data}
              loading={ledger.isLoading}
              permissions={{ editVendor: canEdit, toggle: canToggle }}
              onEditVendor={(v) => setDialog({ kind: 'edit-vendor', vendor: v })}
            />

            {ledger.error ? (
              <ErrorBox className="m-4">
                Couldn't load vendor transactions: {(ledger.error as Error).message}
              </ErrorBox>
            ) : (
              <VendorTxTable
                rows={rows}
                unified={selectedVendorId == null}
                loading={ledger.isLoading}
                anyFilter={hasFilters}
                onOpen={setSelectedTx}
              />
            )}

            {data && data.transactions.total > 0 && (
              <DataTablePagination
                page={data.transactions.current_page}
                perPage={perPage}
                total={data.transactions.total}
                totalPages={data.transactions.last_page}
                onPageChange={setPage}
                onPerPageChange={setPerPage}
                isFetching={ledger.isFetching}
                pageSizeOptions={PAGE_SIZE_OPTIONS}
              />
            )}
          </div>
        </div>
      </Card>

      {/* Dialogs */}
      <VendorFormDialog
        mode="create"
        open={dialog.kind === 'create-vendor'}
        onOpenChange={(o) => !o && setDialog({ kind: 'closed' })}
        onSaved={(v) => selectVendor(v.id)}
      />
      {dialog.kind === 'edit-vendor' && (
        <VendorFormDialog
          mode="edit"
          vendor={dialog.vendor}
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'closed' })}
        />
      )}
      {dialog.kind === 'create-purchase' && (
        <VendorPurchaseDialog
          mode="create"
          vendor={dialog.vendor ?? undefined}
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'closed' })}
        />
      )}
      {dialog.kind === 'edit-purchase' && (
        <VendorPurchaseDialog
          mode="edit"
          vendor={dialog.vendor}
          transaction={dialog.tx}
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'closed' })}
        />
      )}
      <VendorDeliverDialog
        open={dialog.kind === 'deliver'}
        onOpenChange={(o) => !o && setDialog({ kind: 'closed' })}
        vendorId={dialog.kind === 'deliver' ? dialog.vendor.id : 0}
        transaction={dialog.kind === 'deliver' ? dialog.tx : null}
      />
      <DeleteTransactionDialog
        open={dialog.kind === 'delete-tx'}
        onClose={() => setDialog({ kind: 'closed' })}
        vendorId={dialog.kind === 'delete-tx' ? dialog.vendor.id : 0}
        transaction={dialog.kind === 'delete-tx' ? dialog.tx : null}
      />
      {/* Transaction detail — right-side slide-over, same pattern as the
          Cash Movements detail sheet: clicking a row opens it; the audit
          trail renders inline at the bottom and the actions live in the
          footer, so the table needs no per-row action column. */}
      <Dialog open={selectedTx != null} onOpenChange={(o) => !o && setSelectedTx(null)}>
        <DialogSheet aria-describedby={undefined}>
          <DialogTitle className="sr-only">Vendor transaction detail</DialogTitle>
          {selectedTx && (
            <VendorTxDetailContent
              tx={selectedTx}
              canAudit={canAudit}
              permissions={{
                deliver: canDeliver,
                editTx: canTransactionEdit,
                deleteTx: canTransactionDelete,
              }}
              onAction={(kind) => {
                const t = selectedTx;
                const v = {
                  id: t.vendor_id,
                  name: t.vendor?.name ?? vendor?.name ?? '',
                } as CashFlowVendor;
                setSelectedTx(null);
                if (kind === 'deliver') setDialog({ kind: 'deliver', vendor: v, tx: t });
                else if (kind === 'edit') setDialog({ kind: 'edit-purchase', vendor: v, tx: t });
                else setDialog({ kind: 'delete-tx', vendor: v, tx: t });
              }}
            />
          )}
        </DialogSheet>
      </Dialog>
      {dialog.kind === 'request' && (
        <VendorFormDialog
          mode="request"
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'closed' })}
        />
      )}
      <VendorRequestReviewDialog
        open={dialog.kind === 'review-request'}
        onClose={() => setDialog({ kind: 'closed' })}
        request={dialog.kind === 'review-request' ? dialog.req : null}
        canManage={canManage}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Left rail — its own filter over a flat vendors list + pending requests.
// ---------------------------------------------------------------------------

function VendorRail({
  selectedVendorId,
  onSelect,
  canManage,
  canCreate,
  canRequest,
  onCreateVendor,
  onAddRequest,
  onReviewRequest,
}: {
  selectedVendorId: number | null;
  onSelect: (id: number | null) => void;
  canManage: boolean;
  canCreate: boolean;
  canRequest: boolean;
  onCreateVendor: () => void;
  onAddRequest: () => void;
  onReviewRequest: (req: VendorRequest) => void;
}) {
  const [railFilter, setRailFilter] = useState('');
  const [debounced, setDebounced] = useState('');
  const [sort, setSort] = useState<ListSort>('name');

  useEffect(() => {
    const t = setTimeout(() => setDebounced(railFilter.trim()), 250);
    return () => clearTimeout(t);
  }, [railFilter]);

  const vendorsQuery = useQuery({
    queryKey: ['cashflow', 'vendors', 'rail', debounced, sort] as const,
    queryFn: ({ signal }) =>
      fetchVendors(
        { search: debounced || undefined, sort },
        1,
        100,
        signal,
      ),
    placeholderData: keepPreviousData,
  });

  const requestsQuery = useQuery({
    queryKey: ['cashflow', 'vendor-requests', 'pending'] as const,
    queryFn: ({ signal }) => fetchVendorRequests('pending', signal),
  });

  const vendors = vendorsQuery.data?.data ?? [];
  const requests = requestsQuery.data?.data ?? [];

  return (
    <aside data-testid="vendor-rail" className="flex h-full w-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="px-3 pb-1.5 pt-2">
        <ListSearchInput
          value={railFilter}
          onChange={setRailFilter}
          placeholder="Filter vendors…"
          ariaLabel="Filter vendors"
        />
      </div>
      {/* Sort — single-select segmented chips (always one active; a sort
          can't be "cleared"). No label: the rail is only 300px wide. */}
      <div className="flex items-center justify-end gap-3 px-3 pb-2">
        {(
          [
            ['name', 'A–Z'],
            ['outstanding_desc', 'Owed ↓'],
            ['outstanding_asc', 'Owed ↑'],
          ] as const
        ).map(([id, label]) => {
          const active = sort === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              onClick={() => setSort(id)}
              className={cn(
                'text-[11.5px] transition-colors focus:outline-none focus-visible:underline',
                active
                  ? 'font-semibold text-accent-cyan'
                  : 'text-fg-subtle hover:text-fg',
              )}
            >
              {label}
            </button>
          );
        })}
      </div>

      <div className="py-1">
        <button
          type="button"
          onClick={() => onSelect(null)}
          aria-current={selectedVendorId == null ? 'true' : undefined}
          data-testid="rail-all-vendors"
          className={cn(
            'group flex w-full cursor-pointer items-center gap-2 border-l-2 px-3 py-2 text-left text-[12.5px] font-medium transition-colors',
            selectedVendorId == null
              ? 'border-accent-cyan bg-accent-cyan/10 text-fg'
              : 'border-transparent text-fg hover:bg-surface',
            'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-cyan/40',
          )}
        >
          <ArrowRightLeft
            className={cn('size-3.5 shrink-0', selectedVendorId == null ? 'text-accent-cyan' : 'text-fg-subtle')}
          />
          All vendors
          <ChevronRight
            aria-hidden
            className={cn(
              'ml-auto size-4 shrink-0 transition-all',
              selectedVendorId == null
                ? 'translate-x-0.5 text-accent-cyan'
                : 'text-fg-subtle/40 group-hover:text-fg-subtle',
            )}
          />
        </button>

        {vendorsQuery.isLoading && (
          <div className="space-y-1 px-3 py-2">
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-full" />
          </div>
        )}

        {!vendorsQuery.isLoading && vendors.length > 0 && (
          <div className="mt-1">
            <div className="px-3 py-1">
              <h4 className="text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
                Vendors
              </h4>
            </div>
            <div className="flex flex-col divide-y divide-hairline">
              {vendors.map((v) => {
                const selected = v.id === selectedVendorId;
                return (
                  <div
                    key={v.id}
                    role="button"
                    tabIndex={0}
                    aria-current={selected ? 'true' : undefined}
                    data-testid={`vendor-rail-row-${v.id}`}
                    onClick={() => onSelect(v.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelect(v.id);
                      }
                    }}
                    className={cn(
                      'group flex w-full cursor-pointer items-center gap-2 border-l-2 px-3 py-2 text-left transition-colors',
                      selected ? 'border-accent-cyan bg-accent-cyan/10' : 'border-transparent hover:bg-surface',
                      'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-cyan/40',
                    )}
                  >
                    <Store className={cn('size-3.5 shrink-0', selected ? 'text-accent-cyan' : 'text-fg-subtle')} />
                    <span className="flex min-w-0 flex-1 items-center gap-1.5">
                      <span className="min-w-0 truncate text-[12.5px] font-medium text-fg">{v.name}</span>
                      {!v.is_active && <Badge variant="neutral" className="text-[9.5px]">inactive</Badge>}
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <CurrencyFigure
                        amount={Number(v.cached_balance ?? 0)}
                        className="justify-end"
                        symbolClassName="text-[10px]"
                        valueClassName={cn(
                          'text-[12px]',
                          Number(v.cached_balance ?? 0) > 0 ? 'text-danger' : 'text-fg-muted',
                        )}
                      />
                      {/* Master-detail affordance — same chevron as the
                          Cash Movements rail: every row signals "opens the
                          detail on the right"; selected = accent caret. */}
                      <ChevronRight
                        aria-hidden
                        className={cn(
                          'size-4 shrink-0 transition-all',
                          selected
                            ? 'translate-x-0.5 text-accent-cyan'
                            : 'text-fg-subtle/40 group-hover:text-fg-subtle',
                        )}
                      />
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {!vendorsQuery.isLoading && vendors.length === 0 && (
          <p className="px-3 py-6 text-center text-[12px] text-fg-subtle">No vendors match.</p>
        )}

        {requests.length > 0 && (
          <div className="mt-2 border-t border-hairline pt-2">
            <div className="flex items-center justify-between px-3 py-1">
              <h4 className="text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
                Pending requests
                <span className="ml-1 text-fg-subtle/70">{requests.length}</span>
              </h4>
              {canRequest && (
                <button
                  type="button"
                  onClick={onAddRequest}
                  className="text-[11px] font-medium text-accent-cyan hover:underline"
                >
                  + Request
                </button>
              )}
            </div>
            <div className="flex flex-col divide-y divide-hairline">
              {requests.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onReviewRequest(r)}
                  data-testid={`vendor-request-row-${r.id}`}
                  className="group flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-cyan/40"
                >
                  <Inbox className="size-3.5 shrink-0 text-fg-subtle" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="min-w-0 truncate text-[12.5px] font-medium text-fg">{r.name}</span>
                    <span className="truncate text-[11px] text-fg-subtle">
                      by {r.requester?.name ?? '—'}
                    </span>
                  </span>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-fg-subtle/40 group-hover:text-fg-subtle" />
                </button>
              ))}
            </div>
            {!canManage && (
              <p className="px-3 py-1 text-[10.5px] text-fg-subtle">Review-only — an admin approves these.</p>
            )}
          </div>
        )}
      </div>
      </div>
      {(canCreate || canRequest) && (
        <div className="sticky bottom-0 shrink-0 border-t border-hairline bg-surface/95 p-2 backdrop-blur">
          <Button
            size="sm"
            variant={canCreate ? 'primary' : 'secondary'}
            className="w-full justify-center"
            onClick={canCreate ? onCreateVendor : onAddRequest}
          >
            <Plus className="size-3.5" /> {canCreate ? 'New vendor' : 'Request vendor'}
          </Button>
        </div>
      )}
    </aside>
  );
}

// ---------------------------------------------------------------------------
// Right-panel header: KPI strip + (when a vendor is selected) its identity.
// ---------------------------------------------------------------------------

/** One labelled figure in the KPI flow strip. */
function KpiStat({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('min-w-0', className)}>
      <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-subtle">
        {label}
      </div>
      <div className="mt-0.5">{children}</div>
    </div>
  );
}

/** The +/-/= glyphs that make the Opening→Outstanding math explicit. */
function KpiOp({ children }: { children: React.ReactNode }) {
  return (
    <span aria-hidden className="self-end pb-1 text-[15px] font-medium text-fg-subtle/60">
      {children}
    </span>
  );
}

function VendorPanelHeader({
  vendor,
  data,
  loading,
  permissions,
  onEditVendor,
}: {
  vendor: CashFlowVendor | null;
  data: VendorLedgerResponse | undefined;
  loading: boolean;
  permissions: { editVendor: boolean; toggle: boolean };
  onEditVendor: (v: CashFlowVendor) => void;
}) {
  const qc = useQueryClient();
  // Vendor edit + activate/deactivate live here (the detail that opens
  // on click), not as per-row controls in the rail.
  const toggle = useMutation({
    mutationFn: (id: number) => toggleVendorActive(id),
    onSuccess: (v) => {
      toast.success(v.is_active ? 'Vendor activated.' : 'Vendor deactivated.');
      qc.invalidateQueries({ queryKey: ['cashflow', 'vendors'] });
      qc.invalidateQueries({ queryKey: ['cashflow', 'vendor-transactions'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not toggle vendor'),
  });


  return (
    <div className="border-b border-hairline px-4 py-3">
      {vendor && (
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent-cyan/10 text-accent-cyan">
                <Store className="size-5" />
              </span>
              <div className="min-w-0">
                <h2 className="truncate text-lg font-semibold tracking-tight">{vendor.name}</h2>
                <p className="mt-0.5 flex flex-wrap gap-x-3 truncate text-[11.5px] text-fg-subtle">
                  {vendor.contact_person && <span>{vendor.contact_person}</span>}
                  {vendor.phone && <span>{vendor.phone}</span>}
                  {vendor.payment_terms && (
                    <span className="capitalize">Terms: {vendor.payment_terms.replace(/_/g, ' ')}</span>
                  )}
                  {!vendor.is_active && <Badge variant="neutral" className="text-[10px]">Inactive</Badge>}
                </p>
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {permissions.toggle && (
              <StatusToggle
                active={!!vendor.is_active}
                pending={toggle.isPending}
                onToggle={() => toggle.mutate(vendor.id)}
                label={vendor.is_active ? 'Deactivate vendor' : 'Activate vendor'}
              />
            )}
            {permissions.editVendor && (
              <Button
                size="sm"
                variant="secondary"
                aria-label="Edit vendor"
                onClick={() => onEditVendor(vendor)}
              >
                <Pencil className="size-3.5" /> Edit
              </Button>
            )}
          </div>
        </div>
      )}

      {/* KPI flow strip — the figures read as the equation they are:
          Opening (+) Orders (-) Payments (=) Outstanding. The window
          these cover ("what period is this?") is owned by the Date
          range pill above, which surfaces the resolved month-to-date
          default — no redundant caption here. Signs/tones match the
          table convention. */}
      <Card className="px-3 py-2.5">
        {loading || !data ? (
          <Skeleton className="h-9 w-full max-w-xl" />
        ) : (
          <div className="flex flex-wrap items-end gap-x-2 gap-y-2">
            <KpiStat label="Opening balance">
              <CurrencyFigure
                amount={Number(data.opening_balance ?? 0)}
                symbolClassName="text-[11px]"
                valueClassName="text-[16px] text-fg-muted"
              />
            </KpiStat>
            <KpiOp>+</KpiOp>
            <KpiStat label="Period orders">
              <span className="inline-flex items-baseline text-danger">
                <span className="mr-0.5 text-[13px]">+</span>
                <CurrencyFigure
                  amount={Number(data.period_stats.total_purchases ?? 0)}
                  symbolClassName="text-[11px]"
                  valueClassName="text-[16px] text-danger"
                />
              </span>
            </KpiStat>
            <KpiOp>−</KpiOp>
            <KpiStat label="Period payments">
              <span className="inline-flex items-baseline text-success">
                <span className="mr-0.5 text-[13px]">−</span>
                <CurrencyFigure
                  amount={Number(data.period_stats.total_payments ?? 0)}
                  symbolClassName="text-[11px]"
                  valueClassName="text-[16px] text-success"
                />
              </span>
            </KpiStat>
            <KpiOp>=</KpiOp>
            <KpiStat
              label="Outstanding"
              className="rounded-md bg-accent-cyan/5 px-3 py-1.5 ring-1 ring-inset ring-accent-cyan/15"
            >
              <CurrencyFigure
                amount={Number(data.closing_balance ?? 0)}
                symbolClassName="text-[12px]"
                valueClassName="text-[22px] font-bold text-fg"
              />
            </KpiStat>
          </div>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Unified / per-vendor transactions table (one component, two modes).
// ---------------------------------------------------------------------------

function VendorTxTable({
  rows,
  unified,
  loading,
  anyFilter,
  onOpen,
}: {
  rows: VendorTransaction[];
  unified: boolean;
  loading: boolean;
  anyFilter: boolean;
  /** The whole row opens the detail drawer — no per-row action column
   *  (mirrors Cash Movements; reclaims the screen width). */
  onOpen: (tx: VendorTransaction) => void;
}) {
  // unified: Date · Vendor · Description · Status · Amount          (5)
  // ledger : Date · Description · Status · Branch · Amount · Balance (6)
  // Type (purchase/payment) is encoded on Amount via sign + colour
  // (txSign/txTone) and stated in the legend — no dedicated column.
  // Status (ordered/delivered) is purchase-only; payments show "—".
  const cols = unified ? 5 : 6;

  return (
    <>
      <Table>
        <TableHeader>
          <TableRow className="border-b border-hairline">
            {/* Date is fixed-size, nowrap content under table-fixed —
                keep 12% so a 2-digit-day date ("May 17, 26") can't
                overflow into Vendor. Vendor's extra width comes from
                Description (the only column that truncates), never from
                a fixed-content column. */}
            <TableHead className="h-10 w-[12%] pl-5 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Date</TableHead>
            {unified && (
              <TableHead className="h-10 w-[20%] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Vendor</TableHead>
            )}
            <TableHead className="h-10 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Description</TableHead>
            <TableHead className="h-10 w-[10%] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Status</TableHead>
            {!unified && (
              <TableHead className="h-10 w-[11%] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Branch</TableHead>
            )}
            <TableHead className={cn('h-10 text-end whitespace-nowrap text-[11px] font-semibold uppercase tracking-wide text-fg-subtle', unified ? 'w-[15%]' : 'w-[13%]')}>Amount</TableHead>
            {!unified && (
              <TableHead className="h-10 w-[14%] pr-5 text-end text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Balance</TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading &&
            Array.from({ length: 6 }).map((_, i) => (
              <TableRow key={`sk-${i}`}>
                <TableCell colSpan={cols} className="py-3 pl-5">
                  <Skeleton className="h-4 w-full" />
                </TableCell>
              </TableRow>
            ))}

          {!loading && rows.length === 0 && (
            <TableRow>
              <TableCell colSpan={cols} className="py-12 text-center text-[12.5px] text-fg-muted">
                {anyFilter ? 'No transactions match these filters.' : 'No vendor transactions yet.'}
              </TableCell>
            </TableRow>
          )}

          {!loading &&
            rows.map((tx) => {
              const isPurchase = tx.type === 'purchase';
              const branch = tx.forBranch ?? tx.for_branch;
              const branchLabel = tx.is_for_general ? 'General' : branch?.name ?? '—';
              const tone = txTone(tx);
              const sign = txSign(tx);
              const expense = tx.expense ?? null;
              const primaryDesc = txDescription(tx);
              return (
                <TableRow
                  key={tx.id}
                  data-testid={`vendor-tx-${tx.id}`}
                  onClick={() => onOpen(tx)}
                  tabIndex={0}
                  aria-label={`Open transaction detail: ${primaryDesc ?? 'transaction'}`}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpen(tx);
                    }
                  }}
                  className="group cursor-pointer transition-colors hover:bg-surface focus:outline-none focus-visible:bg-surface focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent-cyan/40"
                >
                  <TableCell className="py-2.5 pl-5 text-fg-muted">
                    <DateTimeCell value={tx.transaction_date} dateOnly />
                  </TableCell>
                  {unified && (
                    <TableCell className="text-[12.5px] font-medium text-fg">
                      {/* Wider column + hard 2-line clamp keeps every row
                          the same height; long names ellipsize with the
                          full value on hover (matches the patient tables'
                          line-clamp idiom). */}
                      <span
                        className="line-clamp-2 break-words"
                        title={tx.vendor?.name ?? undefined}
                      >
                        {tx.vendor?.name ?? '—'}
                      </span>
                    </TableCell>
                  )}
                  <TableCell>
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-medium text-fg">{primaryDesc}</div>
                      <div className="truncate text-[11px] text-fg-subtle">
                        {expense
                          ? `Payment #${tx.expense_id}`
                          : tx.reference_no && `Ref: ${tx.reference_no}`}
                        {tx.creator?.name &&
                          (expense || tx.reference_no
                            ? ` · by ${tx.creator.name}`
                            : `by ${tx.creator.name}`)}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    {isPurchase ? (
                      <Badge
                        variant={tx.status === 'delivered' ? 'success' : 'warning'}
                        className="text-[10.5px]"
                      >
                        {tx.status === 'delivered' ? 'Delivered' : 'Awaiting delivery'}
                      </Badge>
                    ) : (
                      <span className="text-[12px] text-fg-subtle">—</span>
                    )}
                  </TableCell>
                  {!unified && (
                    <TableCell className="text-[12px] text-fg-muted">{branchLabel}</TableCell>
                  )}
                  <TableCell className={cn('whitespace-nowrap text-end tabular-nums', unified && 'pr-5')}>
                    <span className="sr-only">{txTypeLabel(tx)}</span>
                    <span className={cn('inline-flex items-baseline justify-end', tone)}>
                      <span className="mr-px text-[12px]" aria-hidden>
                        {sign}
                      </span>
                      <CurrencyFigure
                        amount={Number(tx.amount)}
                        symbolClassName="text-[10px]"
                        valueClassName={cn('text-[13px]', tone)}
                      />
                    </span>
                  </TableCell>
                  {!unified && (
                    <TableCell className="pr-5 text-end text-[12.5px] tabular-nums text-fg-muted">
                      {tx.running_balance != null ? (
                        <CurrencyFigure
                          amount={Number(tx.running_balance)}
                          className="justify-end"
                          symbolClassName="text-[10px]"
                          valueClassName={cn(
                            'text-[12.5px]',
                            Number(tx.running_balance) > 0 ? 'text-warning' : 'text-fg-muted',
                          )}
                        />
                      ) : (
                        <span
                          className="text-fg-subtle"
                          title="Orders not yet delivered don't affect the balance"
                        >
                          —
                        </span>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
        </TableBody>
      </Table>
      {!loading && rows.length > 0 && (
        <p className="px-5 py-2 text-[11px] text-fg-subtle">
          <span className="text-danger">+</span> order (increases what we owe) ·{' '}
          <span className="text-success">-</span> payment
          {!unified &&
            ' · Balance = amount owed to the vendor (positive). “—” = an order not yet delivered.'}
        </p>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// VendorTxDetailContent — right-side slide-over body, same layout as the
// Cash Movements detail sheet: header, scrollable body with the source-
// expense link, the audit trail inline at the bottom, and the actions in
// the footer (so the table needs no per-row action column).
// ---------------------------------------------------------------------------

function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[120px_1fr] items-start gap-2">
      <dt className="text-[11.5px] font-medium uppercase tracking-wide text-fg-subtle">{label}</dt>
      <dd className="text-[13px] text-fg">{value}</dd>
    </div>
  );
}

function VendorTxDetailContent({
  tx,
  canAudit,
  permissions,
  onAction,
}: {
  tx: VendorTransaction;
  canAudit: boolean;
  permissions: { deliver: boolean; editTx: boolean; deleteTx: boolean };
  onAction: (kind: 'deliver' | 'edit' | 'delete') => void;
}) {
  const isPurchase = tx.type === 'purchase';
  const branch = tx.forBranch ?? tx.for_branch;
  const branchLabel = tx.is_for_general ? 'General' : branch?.name ?? '—';
  const expenseLinked = tx.expense_id != null;
  const primaryDesc = txDescription(tx);
  const showDeliver = isPurchase && tx.status === 'ordered' && permissions.deliver;
  const showEdit = isPurchase && !expenseLinked && permissions.editTx;
  const showDelete = isPurchase && !expenseLinked && permissions.deleteTx;

  return (
    <>
      <div className="border-b border-hairline px-6 py-4">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-accent-cyan-hover">
            {txTypeLabel(tx)}
          </span>
        </div>
        <h2 className="mt-1 text-lg font-semibold tracking-tight">{tx.vendor?.name ?? 'Vendor'}</h2>
        <div className="mt-1">
          <CurrencyFigure
            amount={Number(tx.amount)}
            valueClassName={cn('text-[15px] font-semibold', txTone(tx))}
          />
        </div>
        {/* The type is already the eyebrow above (txTypeLabel → "Order"
            / "Payment"), so no redundant raw-type badge. Purchases have
            a lifecycle: show the transition once delivered ("Ordered →
            Delivered"), else the pending state. Payments are atomic —
            no status badge. */}
        {isPurchase && (
          <div className="mt-2 flex items-center gap-2">
            <Badge variant={tx.status === 'delivered' ? 'success' : 'warning'} dot>
              {tx.status === 'delivered' ? 'Ordered → Delivered' : 'Awaiting delivery'}
            </Badge>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-5">
        <dl className="space-y-4">
          <DetailRow label="Date" value={<DateTimeCell value={tx.transaction_date} dateOnly />} />
          <DetailRow label="Vendor" value={tx.vendor?.name ?? '—'} />
          <DetailRow label="Type" value={<span>{txTypeLabel(tx)}</span>} />
          {isPurchase && (
            <DetailRow
              label="Status"
              value={<span>{tx.status === 'delivered' ? 'Delivered' : 'Awaiting delivery'}</span>}
            />
          )}
          <DetailRow
            label="Amount"
            value={<CurrencyFigure amount={Number(tx.amount)} valueClassName="font-medium" />}
          />
          <DetailRow label="Branch" value={branchLabel} />
          {tx.reference_no && <DetailRow label="Reference no." value={tx.reference_no} />}
          <DetailRow
            label="Description"
            value={
              primaryDesc ? (
                <span className="whitespace-pre-wrap">{primaryDesc}</span>
              ) : (
                <span className="text-fg-subtle">—</span>
              )
            }
          />
          {expenseLinked && (
            <DetailRow
              label="Source payment"
              value={
                <Link
                  to={`/cashflow/expenses?focus=${tx.expense_id}`}
                  className="inline-flex items-center gap-1.5 rounded-md bg-surface px-2 py-1 text-[12px] font-medium text-fg transition-colors hover:text-accent-cyan"
                >
                  <Receipt className="size-3.5" /> Payment #{tx.expense_id} — manage it there
                </Link>
              }
            />
          )}
          <DetailRow
            label="Attachments"
            value={
              tx.attachment_url || (tx.attachments && tx.attachments.length > 0) ? (
                <div className="flex flex-wrap items-center gap-2">
                  {tx.attachment_url && (
                    <a
                      href={tx.attachment_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-md bg-surface px-2 py-1 text-[12px] font-medium text-fg transition-colors hover:text-accent-cyan"
                    >
                      <ExternalLink className="size-3.5" /> Drive link
                    </a>
                  )}
                  {tx.attachments && tx.attachments.length > 0 && (
                    <span className="inline-flex items-center gap-1.5 rounded-md bg-surface px-1 py-0.5">
                      <AttachmentOpenButton
                        attachmentIds={tx.attachments.map((a) => a.id)}
                        count={tx.attachments.length}
                        fetchSignedUrl={getVendorTransactionAttachmentSignedUrl}
                      />
                      <span className="pr-1 text-[12px] text-fg-muted">
                        {tx.attachments.length} file{tx.attachments.length === 1 ? '' : 's'}
                      </span>
                    </span>
                  )}
                </div>
              ) : (
                <span className="text-fg-subtle">None</span>
              )
            }
          />
          <DetailRow
            label="Recorded by"
            value={
              <span>
                {tx.creator?.name ?? '—'}
                {tx.created_at && (
                  <span className="ml-1 text-fg-subtle">
                    · <DateTimeCell value={tx.created_at} dateOnly inline />
                  </span>
                )}
              </span>
            }
          />
        </dl>

        {canAudit && (
          <div className="mt-6 border-t border-hairline pt-4">
            <h3 className="mb-3 flex items-center gap-2 text-[12.5px] font-semibold text-fg">
              <History className="size-3.5 text-fg-muted" /> Audit trail
            </h3>
            <AuditTrailTimeline
              queryKey={['cashflow', 'vendor-tx-audit', tx.vendor_id, tx.id]}
              fetcher={(signal) => fetchVendorTransactionAudit(tx.vendor_id, tx.id, signal)}
              enabled={canAudit}
            />
          </div>
        )}
      </div>

      {(showDeliver || showEdit || showDelete) && (
        <div className="flex items-center gap-2 border-t border-hairline px-6 py-3">
          {showDeliver && (
            <Button size="sm" onClick={() => onAction('deliver')}>
              <CheckCircle2 className="size-3.5" /> Mark delivered
            </Button>
          )}
          {showEdit && (
            <Button size="sm" variant="secondary" onClick={() => onAction('edit')}>
              <Pencil className="size-3.5" /> Edit
            </Button>
          )}
          {showDelete && (
            <Button size="sm" variant="danger" onClick={() => onAction('delete')}>
              <Trash2 className="size-3.5" /> Delete
            </Button>
          )}
        </div>
      )}
    </>
  );
}


// ---------------------------------------------------------------------------
// Delete-transaction confirm (unchanged behaviour; reused).
// ---------------------------------------------------------------------------

function DeleteTransactionDialog({
  open,
  onClose,
  vendorId,
  transaction,
}: {
  open: boolean;
  onClose: () => void;
  vendorId: number;
  transaction: VendorTransaction | null;
}) {
  const qc = useQueryClient();
  const mut = useMutation({
    mutationFn: () => deleteVendorTransaction(vendorId, transaction!.id),
    onSuccess: () => {
      toast.success('Transaction deleted.');
      qc.invalidateQueries({ queryKey: ['cashflow', 'vendor-transactions'] });
      qc.invalidateQueries({ queryKey: ['cashflow', 'vendors'] });
      qc.invalidateQueries({ queryKey: ['cashflow', 'settings'] });
      onClose();
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not delete'),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !mut.isPending && onClose()}>
      <DialogContent className="max-w-md overflow-hidden p-0">
        {transaction && (
          <>
            <DialogHero
              icon={Trash2}
              tone="danger"
              title="Delete transaction?"
              description={
                <>
                  <span className="font-medium text-fg">{transaction.description}</span> (
                  {<CurrencyFigure amount={Number(transaction.amount)} />}) will be removed and the
                  vendor balance updated.
                </>
              }
            />
            <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
              <Button variant="secondary" size="sm" onClick={onClose} disabled={mut.isPending}>
                Cancel
              </Button>
              <Button variant="danger" size="sm" onClick={() => mut.mutate()} disabled={mut.isPending}>
                {mut.isPending && <Spinner />} Delete
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
