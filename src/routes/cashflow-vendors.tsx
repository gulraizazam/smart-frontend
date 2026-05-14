import { useEffect, useMemo, useState } from 'react';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  History,
  Inbox,
  Pencil,
  Plus,
  Receipt,
  Search,
  ShoppingCart,
  Store,
  ToggleLeft,
  ToggleRight,
  Trash2,
  X,
} from 'lucide-react';
import { Link } from 'react-router';
import { ApiError, downloadBlob } from '@/lib/api';
import {
  type CashFlowVendor,
  type VendorRequest,
  type VendorTransaction,
  approveVendorRequest,
  deleteVendorTransaction,
  dismissVendorRequest,
  fetchVendorLedger,
  fetchVendorRequests,
  fetchVendorTransactionAudit,
  fetchVendors,
  fetchVendorsOverview,
  toggleVendorActive,
} from '@/lib/cashflow-api';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBox } from '@/components/ui/error-box';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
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
import { VendorFormDialog } from '@/components/cashflow/vendor-form-dialog';
import { VendorPurchaseDialog } from '@/components/cashflow/vendor-purchase-dialog';
import { VendorDeliverDialog } from '@/components/cashflow/vendor-deliver-dialog';
import { AuditTrailDialog } from '@/components/cashflow/audit-trail-dialog';

type VendorDialog =
  | { kind: 'closed' }
  | { kind: 'create-vendor' }
  | { kind: 'edit-vendor'; vendor: CashFlowVendor }
  | { kind: 'create-purchase'; vendor: CashFlowVendor }
  | { kind: 'edit-purchase'; vendor: CashFlowVendor; tx: VendorTransaction }
  | { kind: 'deliver'; vendor: CashFlowVendor; tx: VendorTransaction }
  | { kind: 'delete-tx'; vendor: CashFlowVendor; tx: VendorTransaction }
  | { kind: 'audit-tx'; vendor: CashFlowVendor; tx: VendorTransaction }
  | { kind: 'request' }
  | { kind: 'dismiss-request'; req: VendorRequest };

type ListSort = 'name' | 'outstanding_desc' | 'outstanding_asc';

export default function CashFlowVendorsPage() {
  const { has } = usePermissions();
  const canView = has('cashflow_vendor_view') || has('cashflow_vendor_manage') || has('cashflow_manage');
  const canCreate = has('cashflow_vendor_create');
  const canEdit = has('cashflow_vendor_edit');
  const canToggle = has('cashflow_vendor_toggle');
  const canTransaction = has('cashflow_vendor_transaction');
  const canDeliver = has('cashflow_vendor_deliver');
  const canTransactionEdit = has('cashflow_vendor_transaction_edit');
  const canTransactionDelete = has('cashflow_vendor_transaction_delete');
  const canManage = has('cashflow_vendor_manage');
  const canRequest = has('cashflow_vendor_request');
  const canAudit = has('cashflow_audit_view');
  const canExport = has('cashflow_vendor_ledger_export');

  // Vendor list state
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState<'' | '0' | '1'>('');
  const [sort, setSort] = useState<ListSort>('name');
  const [page, setPage] = useState(1);
  const [perPage] = useState(15);

  // Selection — null means show overview, otherwise show ledger.
  const [selectedVendorId, setSelectedVendorId] = useState<number | null>(null);

  const [dialog, setDialog] = useState<VendorDialog>({ kind: 'closed' });

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => setPage(1), [debouncedSearch, activeFilter, sort]);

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

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Vendor Management</h1>
        <div className="ml-auto flex items-center gap-2">
          {canCreate && (
            <Button size="sm" onClick={() => setDialog({ kind: 'create-vendor' })}>
              <Plus className="size-3.5" /> Add vendor
            </Button>
          )}
          {canRequest && !canCreate && (
            <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: 'request' })}>
              <Plus className="size-3.5" /> Request vendor
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left pane — vendor list + requests */}
        <div className="space-y-4 lg:col-span-4 xl:col-span-3">
          <VendorListCard
            search={search}
            onSearch={setSearch}
            activeFilter={activeFilter}
            onActiveFilterChange={setActiveFilter}
            sort={sort}
            onSortChange={setSort}
            page={page}
            perPage={perPage}
            onPageChange={setPage}
            debouncedSearch={debouncedSearch}
            selectedVendorId={selectedVendorId}
            onSelect={setSelectedVendorId}
            permissions={{ toggle: canToggle, edit: canEdit }}
            onEdit={(v) => setDialog({ kind: 'edit-vendor', vendor: v })}
          />
          <VendorRequestsCard
            canManage={canManage}
            canRequest={canRequest}
            onAdd={() => setDialog({ kind: 'request' })}
            onDismiss={(req) => setDialog({ kind: 'dismiss-request', req })}
          />
        </div>

        {/* Right pane — overview or ledger */}
        <div className="lg:col-span-8 xl:col-span-9">
          {selectedVendorId == null ? (
            <VendorsOverview
              activeVendorsHook={(vendors) => {
                void vendors;
              }}
              permissions={{
                editTx: canTransactionEdit,
                deleteTx: canTransactionDelete,
                deliver: canDeliver,
                audit: canAudit,
              }}
              onEditTx={(vendorRef, tx) =>
                setDialog({ kind: 'edit-purchase', vendor: vendorRef as CashFlowVendor, tx })
              }
              onDeliverTx={(vendorRef, tx) =>
                setDialog({ kind: 'deliver', vendor: vendorRef as CashFlowVendor, tx })
              }
              onDeleteTx={(vendorRef, tx) =>
                setDialog({ kind: 'delete-tx', vendor: vendorRef as CashFlowVendor, tx })
              }
              onAuditTx={(vendorRef, tx) =>
                setDialog({ kind: 'audit-tx', vendor: vendorRef as CashFlowVendor, tx })
              }
            />
          ) : (
            <VendorLedger
              vendorId={selectedVendorId}
              permissions={{
                createPurchase: canTransaction,
                editVendor: canEdit,
                editTx: canTransactionEdit,
                deleteTx: canTransactionDelete,
                deliver: canDeliver,
                audit: canAudit,
                export: canExport,
              }}
              onBack={() => setSelectedVendorId(null)}
              onEditVendor={(v) => setDialog({ kind: 'edit-vendor', vendor: v })}
              onCreatePurchase={(v) => setDialog({ kind: 'create-purchase', vendor: v })}
              onEditTx={(v, tx) => setDialog({ kind: 'edit-purchase', vendor: v, tx })}
              onDeliverTx={(v, tx) => setDialog({ kind: 'deliver', vendor: v, tx })}
              onDeleteTx={(v, tx) => setDialog({ kind: 'delete-tx', vendor: v, tx })}
              onAuditTx={(v, tx) => setDialog({ kind: 'audit-tx', vendor: v, tx })}
            />
          )}
        </div>
      </div>

      {/* Vendor form dialog */}
      <VendorFormDialog
        mode="create"
        open={dialog.kind === 'create-vendor'}
        onOpenChange={(o) => !o && setDialog({ kind: 'closed' })}
        onSaved={(v) => setSelectedVendorId(v.id)}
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
          vendor={dialog.vendor}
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
        onClose={() => setDialog({ kind: 'closed' })}
        vendorId={dialog.kind === 'deliver' ? dialog.vendor.id : 0}
        transaction={dialog.kind === 'deliver' ? dialog.tx : null}
      />
      <DeleteTransactionDialog
        open={dialog.kind === 'delete-tx'}
        onClose={() => setDialog({ kind: 'closed' })}
        vendorId={dialog.kind === 'delete-tx' ? dialog.vendor.id : 0}
        transaction={dialog.kind === 'delete-tx' ? dialog.tx : null}
      />
      {dialog.kind === 'audit-tx' && (
        <AuditTrailDialog
          open
          onClose={() => setDialog({ kind: 'closed' })}
          title={`Audit · ${dialog.tx.description}`}
          description={
            <>
              {formatCurrency(Number(dialog.tx.amount))} · {dialog.tx.transaction_date?.slice(0, 10) ?? '—'}
            </>
          }
          queryKey={['cashflow', 'vendor-tx-audit', dialog.vendor.id, dialog.tx.id]}
          fetcher={(signal) => fetchVendorTransactionAudit(dialog.vendor.id, dialog.tx.id, signal)}
        />
      )}
      {dialog.kind === 'request' && (
        <VendorFormDialog
          mode="request"
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'closed' })}
        />
      )}
      <DismissVendorRequestDialog
        open={dialog.kind === 'dismiss-request'}
        onClose={() => setDialog({ kind: 'closed' })}
        req={dialog.kind === 'dismiss-request' ? dialog.req : null}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Left pane — vendor list with search/sort/active filter.
// ---------------------------------------------------------------------------

function VendorListCard({
  search,
  onSearch,
  activeFilter,
  onActiveFilterChange,
  sort,
  onSortChange,
  page,
  perPage,
  onPageChange,
  debouncedSearch,
  selectedVendorId,
  onSelect,
  permissions,
  onEdit,
}: {
  search: string;
  onSearch: (v: string) => void;
  activeFilter: '' | '0' | '1';
  onActiveFilterChange: (v: '' | '0' | '1') => void;
  sort: ListSort;
  onSortChange: (v: ListSort) => void;
  page: number;
  perPage: number;
  onPageChange: (p: number) => void;
  debouncedSearch: string;
  selectedVendorId: number | null;
  onSelect: (id: number) => void;
  permissions: { toggle: boolean; edit: boolean };
  onEdit: (v: CashFlowVendor) => void;
}) {
  const qc = useQueryClient();

  const list = useQuery({
    queryKey: ['cashflow', 'vendors', debouncedSearch, activeFilter, sort, page, perPage] as const,
    queryFn: ({ signal }) =>
      fetchVendors(
        {
          search: debouncedSearch || undefined,
          is_active: activeFilter || undefined,
          sort,
        },
        page,
        perPage,
        signal,
      ),
    placeholderData: keepPreviousData,
  });

  const toggle = useMutation({
    mutationFn: (id: number) => toggleVendorActive(id),
    onSuccess: (vendor) => {
      toast.success(vendor.is_active ? 'Vendor activated.' : 'Vendor deactivated.');
      qc.invalidateQueries({ queryKey: ['cashflow', 'vendors'] });
      qc.invalidateQueries({ queryKey: ['cashflow', 'vendors-overview'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not toggle vendor'),
  });

  const rows = list.data?.data ?? [];
  const meta = list.data?.meta;
  const totalPages = meta?.last_page ?? 1;

  return (
    <Card className="overflow-hidden">
      <header className="flex items-center justify-between border-b border-hairline px-4 py-3">
        <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
          <Store className="size-4 text-fg-muted" /> Vendors
          {meta && (
            <span className="text-[11.5px] font-normal text-fg-subtle">
              {meta.total.toLocaleString()}
            </span>
          )}
        </h2>
      </header>
      <div className="space-y-2 border-b border-hairline p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <input
            type="search"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder="Search name, contact, phone…"
            className="h-8 w-full rounded-lg bg-elevated pl-9 pr-8 text-[12.5px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          />
          {search && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => onSearch('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-5 items-center justify-center rounded text-fg-subtle hover:bg-surface hover:text-fg"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <select
            value={activeFilter}
            onChange={(e) => onActiveFilterChange(e.target.value as '' | '0' | '1')}
            className="h-7 flex-1 rounded-md bg-elevated px-2 text-[11.5px] text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none"
          >
            <option value="">All</option>
            <option value="1">Active</option>
            <option value="0">Inactive</option>
          </select>
          <select
            value={sort}
            onChange={(e) => onSortChange(e.target.value as ListSort)}
            className="h-7 flex-1 rounded-md bg-elevated px-2 text-[11.5px] text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none"
          >
            <option value="name">Sort: Name</option>
            <option value="outstanding_desc">Outstanding ↓</option>
            <option value="outstanding_asc">Outstanding ↑</option>
          </select>
        </div>
      </div>
      <div className="max-h-[calc(100vh-340px)] min-h-[300px] divide-y divide-hairline overflow-y-auto">
        {list.isLoading &&
          Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="px-3 py-2">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="mt-1 h-3 w-20" />
            </div>
          ))}
        {!list.isLoading && rows.length === 0 && (
          <p className="px-3 py-8 text-center text-[12.5px] text-fg-muted">No vendors yet.</p>
        )}
        {!list.isLoading &&
          rows.map((v) => {
            const selected = v.id === selectedVendorId;
            const balance = Number(v.cached_balance ?? 0);
            const togglingThis = toggle.isPending && toggle.variables === v.id;
            return (
              <div
                key={v.id}
                className={cn(
                  'flex cursor-pointer items-center gap-2 px-3 py-2 transition-colors hover:bg-surface',
                  selected && 'bg-accent-cyan/10',
                )}
                onClick={() => onSelect(v.id)}
              >
                <div className={cn(
                  'flex size-8 shrink-0 items-center justify-center rounded-lg',
                  v.is_active ? 'bg-success-soft text-success' : 'bg-surface text-fg-subtle',
                )}>
                  <Store className="size-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[12.5px] font-medium text-fg">{v.name}</span>
                    {!v.is_active && (
                      <Badge variant="neutral" className="text-[10px]">inactive</Badge>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-fg-subtle">
                    <span className="truncate">{v.contact_person || '—'}</span>
                    <span
                      className={cn(
                        'shrink-0 tabular-nums',
                        balance > 0 ? 'text-danger' : 'text-fg-muted',
                      )}
                    >
                      {formatCurrency(balance)}
                    </span>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1" onClick={(e) => e.stopPropagation()}>
                  {permissions.edit && (
                    <button
                      type="button"
                      aria-label="Edit vendor"
                      title="Edit"
                      onClick={() => onEdit(v)}
                      className="inline-flex size-7 items-center justify-center rounded text-fg-subtle transition-colors hover:bg-surface hover:text-fg"
                    >
                      <Pencil className="size-3.5" />
                    </button>
                  )}
                  {permissions.toggle && (
                    <button
                      type="button"
                      aria-label={v.is_active ? 'Deactivate' : 'Activate'}
                      title={v.is_active ? 'Deactivate vendor' : 'Activate vendor'}
                      onClick={() => toggle.mutate(v.id)}
                      disabled={togglingThis}
                      className={cn(
                        'inline-flex size-7 items-center justify-center rounded transition-colors',
                        'hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
                        v.is_active ? 'text-success hover:text-success' : 'text-fg-subtle hover:text-fg',
                        'disabled:opacity-50',
                      )}
                    >
                      {togglingThis ? (
                        <Spinner className="size-4" />
                      ) : v.is_active ? (
                        <ToggleRight className="size-5" />
                      ) : (
                        <ToggleLeft className="size-5" />
                      )}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        {list.error && (
          <ErrorBox className="rounded-none border-t border-hairline">
            Couldn't load vendors: {(list.error as Error).message}
          </ErrorBox>
        )}
      </div>
      {meta && rows.length > 0 && totalPages > 1 && (
        <div className="flex items-center justify-between border-t border-hairline px-3 py-2 text-[11.5px] text-fg-muted">
          <span>Page {meta.current_page} of {totalPages}</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={page <= 1 || list.isFetching}
              onClick={() => onPageChange(page - 1)}
              className="inline-flex size-6 items-center justify-center rounded text-fg-subtle transition-colors hover:bg-surface hover:text-fg disabled:opacity-50"
            >
              <ChevronLeft className="size-3" />
            </button>
            <button
              type="button"
              disabled={page >= totalPages || list.isFetching}
              onClick={() => onPageChange(page + 1)}
              className="inline-flex size-6 items-center justify-center rounded text-fg-subtle transition-colors hover:bg-surface hover:text-fg disabled:opacity-50"
            >
              <ChevronRight className="size-3" />
            </button>
          </div>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Vendor requests card (left pane bottom).
// ---------------------------------------------------------------------------

function VendorRequestsCard({
  canManage,
  canRequest,
  onAdd,
  onDismiss,
}: {
  canManage: boolean;
  canRequest: boolean;
  onAdd: () => void;
  onDismiss: (req: VendorRequest) => void;
}) {
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: ['cashflow', 'vendor-requests', 'pending'] as const,
    queryFn: ({ signal }) => fetchVendorRequests('pending', signal),
  });

  const approve = useMutation({
    mutationFn: (id: number) => approveVendorRequest(id),
    onSuccess: () => {
      toast.success('Vendor request approved.');
      qc.invalidateQueries({ queryKey: ['cashflow', 'vendor-requests'] });
      qc.invalidateQueries({ queryKey: ['cashflow', 'vendors'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not approve'),
  });

  const rows = list.data?.data ?? [];

  return (
    <Card className="overflow-hidden">
      <header className="flex items-center justify-between border-b border-hairline px-4 py-3">
        <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
          <Inbox className="size-4 text-fg-muted" /> Vendor requests
          <span className="text-[11.5px] font-normal text-fg-subtle">{rows.length}</span>
        </h2>
        {canRequest && (
          <Button variant="secondary" size="sm" onClick={onAdd}>
            <Plus className="size-3.5" /> Request
          </Button>
        )}
      </header>
      <div className="max-h-[260px] divide-y divide-hairline overflow-y-auto">
        {list.isLoading && (
          <div className="p-3">
            <Skeleton className="h-12 w-full" />
          </div>
        )}
        {!list.isLoading && rows.length === 0 && (
          <p className="px-3 py-6 text-center text-[12.5px] text-fg-muted">No pending requests.</p>
        )}
        {!list.isLoading &&
          rows.map((r) => (
            <div key={r.id} className="px-3 py-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px] font-medium text-fg">{r.name}</div>
                  <div className="truncate text-[11px] text-fg-subtle">
                    by {r.creator?.name ?? '—'}
                    {r.contact_person ? ` · ${r.contact_person}` : ''}
                  </div>
                  {r.reason && (
                    <p className="mt-0.5 text-[11.5px] italic text-fg-muted">"{r.reason}"</p>
                  )}
                </div>
                {canManage && (
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      aria-label="Approve"
                      title="Approve"
                      onClick={() => approve.mutate(r.id)}
                      disabled={approve.isPending}
                      className="inline-flex size-6 items-center justify-center rounded text-success transition-colors hover:bg-success-soft disabled:opacity-50"
                    >
                      {approve.isPending && approve.variables === r.id ? (
                        <Spinner className="size-3" />
                      ) : (
                        <Check className="size-3" />
                      )}
                    </button>
                    <button
                      type="button"
                      aria-label="Dismiss"
                      title="Dismiss"
                      onClick={() => onDismiss(r)}
                      className="inline-flex size-6 items-center justify-center rounded text-fg-subtle transition-colors hover:bg-surface hover:text-danger"
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Right pane — overview when no vendor selected.
// ---------------------------------------------------------------------------

type OverviewVendorRef = { id: number; name: string };

function VendorsOverview({
  activeVendorsHook,
  permissions,
  onEditTx,
  onDeliverTx,
  onDeleteTx,
  onAuditTx,
}: {
  activeVendorsHook: (v: Array<{ id: number; name: string }>) => void;
  permissions: { editTx: boolean; deleteTx: boolean; deliver: boolean; audit: boolean };
  onEditTx: (vendor: OverviewVendorRef, tx: VendorTransaction) => void;
  onDeliverTx: (vendor: OverviewVendorRef, tx: VendorTransaction) => void;
  onDeleteTx: (vendor: OverviewVendorRef, tx: VendorTransaction) => void;
  onAuditTx: (vendor: OverviewVendorRef, tx: VendorTransaction) => void;
}) {
  const [purchasePage, setPurchasePage] = useState(1);
  const [paymentPage, setPaymentPage] = useState(1);
  const [purchaseStatus, setPurchaseStatus] = useState<'' | 'ordered' | 'delivered'>('');
  const [paymentVendorId, setPaymentVendorId] = useState<string>('');

  // Reset to first page whenever a filter changes — keeps users from
  // landing on an empty page after narrowing the result set.
  useEffect(() => setPurchasePage(1), [purchaseStatus]);
  useEffect(() => setPaymentPage(1), [paymentVendorId]);

  const overview = useQuery({
    queryKey: [
      'cashflow',
      'vendors-overview',
      purchasePage,
      paymentPage,
      purchaseStatus,
      paymentVendorId,
    ] as const,
    queryFn: ({ signal }) =>
      fetchVendorsOverview(
        {
          purchase_page: purchasePage,
          payment_page: paymentPage,
          purchase_status: purchaseStatus || undefined,
          payment_vendor_id: paymentVendorId ? Number(paymentVendorId) : undefined,
        },
        signal,
      ),
    placeholderData: keepPreviousData,
  });

  useEffect(() => {
    if (overview.data) activeVendorsHook(overview.data.active_vendors);
  }, [overview.data, activeVendorsHook]);

  if (overview.isLoading && !overview.data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Card key={i} className="p-3">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="mt-2 h-6 w-24" />
            </Card>
          ))}
        </div>
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (overview.error || !overview.data) {
    return (
      <ErrorBox>
        Couldn't load vendor overview: {(overview.error as Error)?.message ?? 'unknown error'}
      </ErrorBox>
    );
  }

  const o = overview.data;
  const monthLabel = new Date().toLocaleString('en-US', { month: 'short', day: 'numeric' });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiCard
          tone="info"
          label={`Balance on 1st`}
          value={formatCurrency(o.total_opening_balance)}
          sub={`${o.vendor_count} vendors`}
        />
        <KpiCard
          tone="warning"
          label="This month purchases"
          value={formatCurrency(o.month_purchases)}
        />
        <KpiCard
          tone="success"
          label="This month payments"
          value={formatCurrency(o.month_payments)}
        />
        <KpiCard
          tone="danger"
          label="Outstanding"
          value={formatCurrency(o.total_outstanding)}
          sub={`${o.vendors_with_balance} with balance · as of ${monthLabel}`}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="overflow-hidden">
          <header className="flex items-center gap-2 border-b border-hairline px-4 py-3">
            <ArrowUp className="size-4 text-danger" />
            <h3 className="text-[13.5px] font-semibold text-fg">Recent purchases</h3>
            <div className="ml-auto">
              <select
                value={purchaseStatus}
                onChange={(e) => setPurchaseStatus(e.target.value as typeof purchaseStatus)}
                className="h-7 rounded-md bg-elevated px-2 text-[11.5px] text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none"
              >
                <option value="">All status</option>
                <option value="ordered">Ordered</option>
                <option value="delivered">Delivered</option>
              </select>
            </div>
          </header>
          <ul className="divide-y divide-hairline">
            {o.recent_purchases.data.length === 0 && (
              <li className="px-4 py-8 text-center text-[12.5px] text-fg-muted">No recent purchases.</li>
            )}
            {o.recent_purchases.data.map((tx) => (
              <PurchasePaymentRow
                key={tx.id}
                tx={tx}
                kind="purchase"
                permissions={permissions}
                onEdit={(t) => tx.vendor && onEditTx(tx.vendor, t)}
                onDeliver={(t) => tx.vendor && onDeliverTx(tx.vendor, t)}
                onDelete={(t) => tx.vendor && onDeleteTx(tx.vendor, t)}
                onAudit={(t) => tx.vendor && onAuditTx(tx.vendor, t)}
              />
            ))}
          </ul>
          <PanelPagination
            current={o.recent_purchases.current_page}
            last={o.recent_purchases.last_page}
            total={o.recent_purchases.total}
            isFetching={overview.isFetching}
            onChange={setPurchasePage}
          />
        </Card>
        <Card className="overflow-hidden">
          <header className="flex items-center gap-2 border-b border-hairline px-4 py-3">
            <ArrowDown className="size-4 text-success" />
            <h3 className="text-[13.5px] font-semibold text-fg">Recent payments</h3>
            <div className="ml-auto">
              <select
                value={paymentVendorId}
                onChange={(e) => setPaymentVendorId(e.target.value)}
                className="h-7 max-w-[160px] rounded-md bg-elevated px-2 text-[11.5px] text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none"
              >
                <option value="">All vendors</option>
                {o.active_vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </div>
          </header>
          <ul className="divide-y divide-hairline">
            {o.recent_payments.data.length === 0 && (
              <li className="px-4 py-8 text-center text-[12.5px] text-fg-muted">No recent payments.</li>
            )}
            {o.recent_payments.data.map((tx) => (
              <PurchasePaymentRow
                key={tx.id}
                tx={tx}
                kind="payment"
                permissions={permissions}
                onAudit={(t) => tx.vendor && onAuditTx(tx.vendor, t)}
              />
            ))}
          </ul>
          <PanelPagination
            current={o.recent_payments.current_page}
            last={o.recent_payments.last_page}
            total={o.recent_payments.total}
            isFetching={overview.isFetching}
            onChange={setPaymentPage}
          />
        </Card>
      </div>
    </div>
  );
}

function PanelPagination({
  current,
  last,
  total,
  isFetching,
  onChange,
}: {
  current: number;
  last: number;
  total: number;
  isFetching: boolean;
  onChange: (p: number) => void;
}) {
  if (last <= 1) return null;
  return (
    <div className="flex items-center justify-between border-t border-hairline px-4 py-2 text-[11.5px] text-fg-muted">
      <span>Page {current} of {last} · {total} total</span>
      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={current <= 1 || isFetching}
          onClick={() => onChange(current - 1)}
          aria-label="Previous page"
          className="inline-flex size-6 items-center justify-center rounded text-fg-subtle transition-colors hover:bg-surface hover:text-fg disabled:opacity-50"
        >
          <ChevronLeft className="size-3" />
        </button>
        <button
          type="button"
          disabled={current >= last || isFetching}
          onClick={() => onChange(current + 1)}
          aria-label="Next page"
          className="inline-flex size-6 items-center justify-center rounded text-fg-subtle transition-colors hover:bg-surface hover:text-fg disabled:opacity-50"
        >
          <ChevronRight className="size-3" />
        </button>
      </div>
    </div>
  );
}

function KpiCard({
  tone,
  label,
  value,
  sub,
}: {
  tone: 'info' | 'success' | 'warning' | 'danger';
  label: string;
  value: string;
  sub?: string;
}) {
  const accent =
    tone === 'success'
      ? 'border-l-success'
      : tone === 'warning'
        ? 'border-l-accent-amber'
        : tone === 'danger'
          ? 'border-l-danger'
          : 'border-l-accent-cyan';
  const valueColor = tone === 'success' ? 'text-success' : tone === 'warning' ? 'text-danger' : tone === 'danger' ? 'text-fg' : 'text-fg';
  return (
    <Card className={cn('border-l-4 px-3 py-2.5', accent)}>
      <div className="text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">{label}</div>
      <div className={cn('mt-0.5 text-[18px] font-semibold tabular-nums', valueColor)}>{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-fg-subtle">{sub}</div>}
    </Card>
  );
}

function PurchasePaymentRow({
  tx,
  kind,
  permissions,
  onEdit,
  onDeliver,
  onDelete,
  onAudit,
}: {
  tx: VendorTransaction;
  kind: 'purchase' | 'payment';
  permissions: { editTx: boolean; deleteTx: boolean; deliver: boolean; audit: boolean };
  onEdit?: (tx: VendorTransaction) => void;
  onDeliver?: (tx: VendorTransaction) => void;
  onDelete?: (tx: VendorTransaction) => void;
  onAudit?: (tx: VendorTransaction) => void;
}) {
  const date = tx.transaction_date ? tx.transaction_date.slice(0, 10) : '—';
  const branch = tx.forBranch ?? tx.for_branch;
  const isPurchase = kind === 'purchase';
  return (
    <li className="px-4 py-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[12.5px] font-medium text-fg">{tx.description}</div>
          <div className="truncate text-[11px] text-fg-subtle">
            {tx.vendor?.name ?? '—'} · {date}
            {branch?.name && ` · ${branch.name}`}
            {tx.is_for_general && ' · General'}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span
            className={cn(
              'text-[13px] font-semibold tabular-nums',
              isPurchase ? 'text-danger' : 'text-success',
            )}
          >
            {isPurchase ? '+' : '-'}
            {formatCurrency(Number(tx.amount))}
          </span>
          <div className="flex items-center gap-0.5">
            {isPurchase && (
              <Badge variant={tx.status === 'delivered' ? 'success' : 'warning'} className="text-[10px]">
                {tx.status}
              </Badge>
            )}
            {tx.attachment_url && (
              <a
                href={tx.attachment_url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open attachment"
                title="Open attachment"
                className="inline-flex size-6 items-center justify-center rounded text-fg-subtle transition-colors hover:bg-surface hover:text-fg"
              >
                <ExternalLink className="size-3" />
              </a>
            )}
            {isPurchase && tx.status === 'ordered' && permissions.deliver && onDeliver && (
              <RowMiniAction icon={CheckCircle2} label="Mark delivered" tone="success" onClick={() => onDeliver(tx)} />
            )}
            {isPurchase && permissions.editTx && onEdit && (
              <RowMiniAction icon={Pencil} label="Edit" onClick={() => onEdit(tx)} />
            )}
            {isPurchase && permissions.deleteTx && onDelete && (
              <RowMiniAction icon={Trash2} label="Delete" tone="danger" onClick={() => onDelete(tx)} />
            )}
            {permissions.audit && onAudit && (
              <RowMiniAction icon={History} label="Audit trail" onClick={() => onAudit(tx)} />
            )}
          </div>
        </div>
      </div>
    </li>
  );
}

function RowMiniAction({
  icon: Icon,
  label,
  tone,
  onClick,
}: {
  icon: typeof Pencil;
  label: string;
  tone?: 'success' | 'danger';
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        'inline-flex size-6 items-center justify-center rounded text-fg-subtle transition-colors',
        'hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
        tone === 'success' && 'hover:text-success',
        tone === 'danger' && 'hover:text-danger',
        !tone && 'hover:text-fg',
      )}
    >
      <Icon className="size-3" />
    </button>
  );
}

// ---------------------------------------------------------------------------
// Right pane — ledger detail when a vendor is selected.
// ---------------------------------------------------------------------------

function VendorLedger({
  vendorId,
  permissions,
  onBack,
  onEditVendor,
  onCreatePurchase,
  onEditTx,
  onDeliverTx,
  onDeleteTx,
  onAuditTx,
}: {
  vendorId: number;
  permissions: {
    createPurchase: boolean;
    editVendor: boolean;
    editTx: boolean;
    deleteTx: boolean;
    deliver: boolean;
    audit: boolean;
    export: boolean;
  };
  onBack: () => void;
  onEditVendor: (v: CashFlowVendor) => void;
  onCreatePurchase: (v: CashFlowVendor) => void;
  onEditTx: (v: CashFlowVendor, tx: VendorTransaction) => void;
  onDeliverTx: (v: CashFlowVendor, tx: VendorTransaction) => void;
  onDeleteTx: (v: CashFlowVendor, tx: VendorTransaction) => void;
  onAuditTx: (v: CashFlowVendor, tx: VendorTransaction) => void;
}) {
  const [typeFilter, setTypeFilter] = useState<'' | 'purchase' | 'payment'>('');
  const [statusFilter, setStatusFilter] = useState<'' | 'ordered' | 'delivered'>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const perPage = 25;

  useEffect(() => setPage(1), [typeFilter, statusFilter, dateFrom, dateTo]);

  const ledger = useQuery({
    queryKey: ['cashflow', 'vendor-ledger', vendorId, typeFilter, statusFilter, dateFrom, dateTo, page] as const,
    queryFn: ({ signal }) =>
      fetchVendorLedger(
        vendorId,
        {
          type: typeFilter || undefined,
          status: statusFilter || undefined,
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
          per_page: perPage,
          page,
        },
        signal,
      ),
    placeholderData: keepPreviousData,
  });

  const exportMut = useMutation({
    mutationFn: () => {
      const sp = new URLSearchParams();
      if (typeFilter) sp.set('type', typeFilter);
      if (dateFrom) sp.set('date_from', dateFrom);
      if (dateTo) sp.set('date_to', dateTo);
      return downloadBlob('GET', `/api/cashflow/vendors/${vendorId}/ledger/export?${sp.toString()}`);
    },
    onError: (err) => toast.error((err as ApiError).message || 'Export failed'),
  });

  if (ledger.isLoading || !ledger.data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-20" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
        <Skeleton className="h-96" />
      </div>
    );
  }

  const v = ledger.data.vendor;
  const txs = ledger.data.transactions.data;
  const meta = ledger.data.transactions;
  const totalPages = meta.last_page;

  return (
    <div className="space-y-4">
      {/* Vendor header */}
      <Card className="px-5 py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onBack}
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-fg"
                aria-label="Back to overview"
                title="Back to overview"
              >
                <ChevronLeft className="size-4" />
              </button>
              <h2 className="text-lg font-semibold text-fg">{v.name}</h2>
              {!v.is_active && <Badge variant="neutral">Inactive</Badge>}
            </div>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[12px] text-fg-muted">
              {v.contact_person && <span>{v.contact_person}</span>}
              {v.phone && <span>{v.phone}</span>}
              {v.email && <span>{v.email}</span>}
              <span className="capitalize">Terms: {v.payment_terms.replace('_', ' ')}</span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {permissions.createPurchase && (
              <Button size="sm" onClick={() => onCreatePurchase(v)}>
                <ShoppingCart className="size-3.5" /> Record purchase
              </Button>
            )}
            {permissions.editVendor && (
              <Button size="sm" variant="secondary" onClick={() => onEditVendor(v)}>
                <Pencil className="size-3.5" />
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Balance summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiCard
          tone="info"
          label={`Balance on ${ledger.data.date_from?.slice(0, 10) ?? 'period start'}`}
          value={formatCurrency(ledger.data.opening_balance)}
        />
        <KpiCard tone="warning" label="Period purchases" value={formatCurrency(ledger.data.period_purchases)} />
        <KpiCard tone="success" label="Period payments" value={formatCurrency(ledger.data.period_payments)} />
        <KpiCard tone="danger" label="Outstanding balance" value={formatCurrency(ledger.data.closing_balance)} />
      </div>

      {/* Transactions table */}
      <Card className="overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3">
          <h3 className="text-[13.5px] font-semibold text-fg">Transactions</h3>
          <div className="flex flex-wrap items-center gap-1.5">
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
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
              className="h-8 rounded-md bg-elevated px-2 text-[12px] text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none"
            >
              <option value="">All types</option>
              <option value="purchase">Purchases</option>
              <option value="payment">Payments</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="h-8 rounded-md bg-elevated px-2 text-[12px] text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none"
            >
              <option value="">All status</option>
              <option value="ordered">Ordered</option>
              <option value="delivered">Delivered</option>
            </select>
            {permissions.export && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => exportMut.mutate()}
                disabled={exportMut.isPending}
              >
                {exportMut.isPending ? <Spinner /> : <Download className="size-3.5" />} CSV
              </Button>
            )}
          </div>
        </header>
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[9%] pl-4">Date</TableHead>
              <TableHead className="w-[7%]">Type</TableHead>
              <TableHead className="w-[28%]">Description</TableHead>
              <TableHead className="w-[10%]">Branch</TableHead>
              <TableHead className="w-[9%] text-end">Purchase</TableHead>
              <TableHead className="w-[9%] text-end">Payment</TableHead>
              <TableHead className="w-[10%] text-end">Balance</TableHead>
              <TableHead className="w-[11%] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {txs.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="py-10 text-center text-[13px] text-fg-muted">
                  No transactions in this period.
                </TableCell>
              </TableRow>
            )}
            {txs.map((tx) => (
              <LedgerRow
                key={tx.id}
                vendor={v}
                tx={tx}
                permissions={permissions}
                onEdit={(t) => onEditTx(v, t)}
                onDeliver={(t) => onDeliverTx(v, t)}
                onDelete={(t) => onDeleteTx(v, t)}
                onAudit={(t) => onAuditTx(v, t)}
              />
            ))}
          </TableBody>
        </Table>

        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-hairline px-4 py-3 text-[12px] text-fg-muted">
            <span>Page {meta.current_page} of {totalPages} · {meta.total} total</span>
            <div className="flex items-center gap-1">
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1 || ledger.isFetching}
                onClick={() => setPage(page - 1)}
              >
                <ChevronLeft className="size-3.5" /> Prev
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= totalPages || ledger.isFetching}
                onClick={() => setPage(page + 1)}
              >
                Next <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

function LedgerRow({
  vendor: _v,
  tx,
  permissions,
  onEdit,
  onDeliver,
  onDelete,
  onAudit,
}: {
  vendor: CashFlowVendor;
  tx: VendorTransaction;
  permissions: {
    editTx: boolean;
    deleteTx: boolean;
    deliver: boolean;
    audit: boolean;
  };
  onEdit: (tx: VendorTransaction) => void;
  onDeliver: (tx: VendorTransaction) => void;
  onDelete: (tx: VendorTransaction) => void;
  onAudit: (tx: VendorTransaction) => void;
}) {
  const date = tx.transaction_date ? tx.transaction_date.slice(0, 10) : '—';
  const isPurchase = tx.type === 'purchase';
  const branch = tx.forBranch ?? tx.for_branch;
  const branchLabel = tx.is_for_general ? 'General' : branch?.name ?? '—';

  return (
    <TableRow className="group">
      <TableCell className="py-2.5 pl-4 text-[12.5px] text-fg-muted nums-tabular">{date}</TableCell>
      <TableCell>
        <Badge variant={isPurchase ? 'warning' : 'success'} className="text-[10.5px]">
          {tx.type}
        </Badge>
      </TableCell>
      <TableCell>
        <div className="min-w-0">
          <div className="truncate text-[13px] font-medium text-fg">{tx.description}</div>
          <div className="truncate text-[11px] text-fg-subtle">
            {tx.reference_no && `Ref: ${tx.reference_no}`}
            {tx.creator?.name && (tx.reference_no ? ` · by ${tx.creator.name}` : `by ${tx.creator.name}`)}
            {isPurchase && (
              <>
                {' · '}
                <Badge variant={tx.status === 'delivered' ? 'success' : 'warning'} className="text-[9.5px]">
                  {tx.status}
                </Badge>
              </>
            )}
          </div>
        </div>
      </TableCell>
      <TableCell className="text-[12px] text-fg-muted">{branchLabel}</TableCell>
      <TableCell className="text-end text-[13px] font-medium tabular-nums">
        {isPurchase ? <span className="text-danger">{formatCurrency(Number(tx.amount))}</span> : '—'}
      </TableCell>
      <TableCell className="text-end text-[13px] font-medium tabular-nums">
        {!isPurchase ? <span className="text-success">{formatCurrency(Number(tx.amount))}</span> : '—'}
      </TableCell>
      <TableCell className="text-end text-[12.5px] tabular-nums text-fg-muted">
        {tx.running_balance != null ? (
          <span className={Number(tx.running_balance) > 0 ? 'text-warning' : 'text-fg-muted'}>
            {formatCurrency(Number(tx.running_balance))}
          </span>
        ) : (
          <span className="text-fg-subtle" title="Ordered purchases don't affect balance until delivered">
            —
          </span>
        )}
      </TableCell>
      <TableCell className="pr-3 text-end">
        <div className="flex items-center justify-end gap-0.5">
          {/* Source-expense drill-down: vendor purchase rows that were auto-
              created from an expense (vendor_emphasis category) carry
              `expense_id` so the admin can jump back to the originating
              expense for full context. */}
          {tx.expense_id && (
            <Link
              to={`/cashflow/expenses?focus=${tx.expense_id}`}
              aria-label="View source expense"
              title="View source expense"
              className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-accent-cyan"
            >
              <Receipt className="size-3.5" />
            </Link>
          )}
          {tx.attachment_url && (
            <a
              href={tx.attachment_url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open attachment"
              title="Open attachment"
              className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-fg"
            >
              <ExternalLink className="size-3.5" />
            </a>
          )}
          {isPurchase && tx.status === 'ordered' && permissions.deliver && (
            <RowAction icon={CheckCircle2} label="Mark delivered" tone="success" onClick={() => onDeliver(tx)} />
          )}
          {permissions.editTx && isPurchase && (
            <RowAction icon={Pencil} label="Edit" onClick={() => onEdit(tx)} />
          )}
          {permissions.deleteTx && isPurchase && (
            <RowAction icon={Trash2} label="Delete" tone="danger" onClick={() => onDelete(tx)} />
          )}
          {permissions.audit && (
            <RowAction icon={History} label="Audit trail" onClick={() => onAudit(tx)} />
          )}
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
  tone?: 'success' | 'danger';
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
        tone === 'success' && 'hover:text-success',
        tone === 'danger' && 'hover:text-danger',
        !tone && 'hover:text-fg',
      )}
    >
      <Icon className="size-3.5" />
    </button>
  );
}

// ---------------------------------------------------------------------------
// Confirmation dialogs.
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
      qc.invalidateQueries({ queryKey: ['cashflow', 'vendor-ledger', vendorId] });
      qc.invalidateQueries({ queryKey: ['cashflow', 'vendors-overview'] });
      qc.invalidateQueries({ queryKey: ['cashflow', 'vendors'] });
      // Deleting a vendor purchase rewinds the vendor's cached_balance, which
      // is also surfaced on the Settings page; refresh that cache too.
      qc.invalidateQueries({ queryKey: ['cashflow', 'settings'] });
      onClose();
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not delete'),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !mut.isPending && onClose()}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        {transaction && (
          <>
            <DialogHero
              icon={Trash2}
              tone="danger"
              title="Delete transaction?"
              description={
                <>
                  <span className="font-medium text-fg">{transaction.description}</span> ({formatCurrency(Number(transaction.amount))}) will be removed and the vendor balance updated.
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

function DismissVendorRequestDialog({
  open,
  onClose,
  req,
}: {
  open: boolean;
  onClose: () => void;
  req: VendorRequest | null;
}) {
  const qc = useQueryClient();
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!open) setNotes('');
  }, [open]);

  const mut = useMutation({
    mutationFn: () => dismissVendorRequest(req!.id, notes.trim() || undefined),
    onSuccess: () => {
      toast.success('Vendor request dismissed.');
      qc.invalidateQueries({ queryKey: ['cashflow', 'vendor-requests'] });
      onClose();
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not dismiss'),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !mut.isPending && onClose()}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        {req && (
          <>
            <DialogHero
              icon={X}
              tone="danger"
              title="Dismiss vendor request?"
              description={
                <>
                  Dismissing <span className="font-medium text-fg">{req.name}</span> will close the request. The submitter will see your note.
                </>
              }
            />
            <div className="px-5 py-4">
              <label className="mb-1 block text-[11.5px] font-medium text-fg-muted">Admin notes</label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional — explain why this request is being dismissed."
                className="block w-full rounded-lg bg-elevated px-3 py-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
              />
            </div>
            <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
              <Button variant="secondary" size="sm" onClick={onClose} disabled={mut.isPending}>
                Cancel
              </Button>
              <Button variant="danger" size="sm" onClick={() => mut.mutate()} disabled={mut.isPending}>
                {mut.isPending && <Spinner />} Dismiss
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

// Quiet unused-import warning for useMemo (kept for downstream tweaks).
useMemo;
