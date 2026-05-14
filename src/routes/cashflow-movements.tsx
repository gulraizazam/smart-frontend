import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  Ban,
  Building2,
  CalendarDays,
  ExternalLink,
  History,
  Plus,
  Search,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import {
  type CashFlowPoolDetailed,
  type Movement,
  type MovementKind,
  type MovementWallet,
  type StaffLedger,
  type StaffSummaryRow,
  fetchCashFlowPools,
  fetchMovementAudit,
  fetchMovements,
  fetchMovementsFormData,
  fetchPoolLedger,
  fetchStaffLedger,
  fetchStaffSummary,
  voidMovement,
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
import { ListPageHeader } from '@/components/ui/list-page-header';
import { MovementFormDialog } from '@/components/cashflow/movement-form-dialog';
import { ReasonPromptDialog } from '@/components/cashflow/reason-prompt-dialog';
import { AuditTrailDialog } from '@/components/cashflow/audit-trail-dialog';

/**
 * Cash Movements — the single workspace for moving cash AND checking ledgers.
 *
 * Two-pane master-detail layout:
 *   - LEFT RAIL: every pool + every staff member with a current balance.
 *     Searchable. Selecting a wallet flips the right pane to that wallet's
 *     ledger view.
 *   - RIGHT PANE: when no wallet is selected, shows the global movements
 *     list (with filters + pagination — the canonical "all activity" feed).
 *     When a wallet is selected, shows that wallet's ledger:
 *       Pool   → chronological inflow / outflow feed from getPoolLedger.
 *       Staff  → advances / returns / peer handovers / payments sections.
 *
 * Clicking a wallet name in any row selects it in the rail — there's no
 * navigation to a separate /cashflow/staff or /cashflow/pools URL.
 *
 * `?focus=<kind>:<id>` still scrolls a specific row of the global list
 * into view (used by the FDM dashboard's drill-down links).
 */

type SelectedWallet = { type: 'pool' | 'staff'; id: number; name: string } | null;

type DialogState =
  | { kind: 'closed' }
  | { kind: 'create'; initialSource?: string }
  | { kind: 'void'; movement: Movement }
  | { kind: 'audit'; movement: Movement };

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

const KIND_LABEL: Record<MovementKind, string> = {
  transfer: 'Transfer',
  staff_advance: 'Advance',
  staff_return: 'Return',
  staff_transfer: 'Handover',
};

const KIND_BADGE_VARIANT: Record<MovementKind, 'accent' | 'warning' | 'success' | 'brand'> = {
  transfer: 'accent',
  staff_advance: 'warning',
  staff_return: 'success',
  staff_transfer: 'brand',
};

export default function CashFlowMovementsPage() {
  const { has } = usePermissions();
  const canView =
    has('cashflow_transfer_view') ||
    has('cashflow_staff_advance_view') ||
    has('cashflow_staff_advance') ||
    has('cashflow_manage');
  const canCreateAny =
    has('cashflow_transfer_create') ||
    has('cashflow_staff_advance_create') ||
    has('cashflow_staff_return_create') ||
    has('cashflow_manage');
  const canAudit = has('cashflow_audit_view');
  const canVoidAny =
    has('cashflow_transfer_void') ||
    has('cashflow_staff_advance_void') ||
    has('cashflow_staff_return_void') ||
    has('cashflow_manage');

  const [selectedWallet, setSelectedWallet] = useState<SelectedWallet>(null);
  const [dialog, setDialog] = useState<DialogState>({ kind: 'closed' });

  // `?wallet=staff:<id>` or `?wallet=pool:<id>` pre-selects a wallet in the
  // rail on first render (used by FDM drill-down links). Consumed once and
  // cleared from the URL so the user's own clicks don't fight the param.
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    const walletToken = searchParams.get('wallet');
    const parsed = parseWalletToken(walletToken);
    if (parsed) {
      setSelectedWallet({ type: parsed.type, id: parsed.id, name: '' });
      const next = new URLSearchParams(searchParams);
      next.delete('wallet');
      setSearchParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount
  }, []);

  // Rail data — pool balances + staff summary outstanding. Both endpoints
  // already exist; reuse rather than building a new "wallets" endpoint.
  const pools = useQuery({
    queryKey: ['cashflow', 'pools'] as const,
    queryFn: ({ signal }) => fetchCashFlowPools(signal),
    enabled: canView,
    staleTime: 30_000,
  });
  const staffSummary = useQuery({
    queryKey: ['cashflow', 'staff-summary', null] as const,
    queryFn: ({ signal }) => fetchStaffSummary(undefined, signal),
    enabled: canView,
    staleTime: 30_000,
  });

  // Last-7-days movement count for the KPI strip. Tiny query (page 1, 1 row)
  // — we only care about meta.total. Backend already supports the date range.
  const weeklyRange = useMemo(() => {
    const today = new Date();
    const from = new Date(today);
    from.setDate(from.getDate() - 6);
    return {
      from: from.toISOString().slice(0, 10),
      to: today.toISOString().slice(0, 10),
    };
  }, []);
  const weeklyCount = useQuery({
    queryKey: ['cashflow', 'movements', 'week-count', weeklyRange.from, weeklyRange.to] as const,
    queryFn: ({ signal }) =>
      fetchMovements(
        { date_from: weeklyRange.from, date_to: weeklyRange.to },
        1, 1, signal,
      ),
    enabled: canView,
    staleTime: 60_000,
  });

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Cash Movements</h1>
          <p className="mt-2 text-[13px] text-fg-muted">You don't have permission to view cash movements.</p>
        </Card>
      </div>
    );
  }

  // The rail's "Pools" section shows physical cash pools only (branch_cash
  // + head_office_cash). Bank accounts are a different mental model —
  // managed via statements + reconciliation, not "cash on hand" — so they
  // stay out of the rail and the cash KPIs. They remain available in the
  // form dialog + global list so transfers TO/FROM a bank still work.
  const cashPools = (pools.data ?? []).filter((p) => p.type !== 'bank_account');
  const totalCashOnHand = cashPools.reduce((s, p) => s + Number(p.cached_balance ?? 0), 0);
  const totalOutstanding = (staffSummary.data ?? []).reduce((s, r) => s + Number(r.outstanding ?? 0), 0);
  const totalWallets = cashPools.length + (staffSummary.data?.length ?? 0);

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader
        title="Cash Movements"
        actions={
          canCreateAny && (
            <Button size="sm" onClick={() => setDialog({ kind: 'create' })}>
              <Plus className="size-3.5" /> New movement
            </Button>
          )
        }
      />

      <KpiStrip
        cashOnHand={totalCashOnHand}
        poolCount={cashPools.length}
        outstanding={totalOutstanding}
        staffCount={staffSummary.data?.length ?? 0}
        weekCount={weeklyCount.data?.meta.total ?? 0}
        weekRange={weeklyRange}
        totalWallets={totalWallets}
      />

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <div className="lg:col-span-4 xl:col-span-3">
          <WalletsRail
            pools={cashPools}
            poolsLoading={pools.isLoading}
            staff={staffSummary.data ?? []}
            staffLoading={staffSummary.isLoading}
            selectedWallet={selectedWallet}
            onSelect={setSelectedWallet}
            onQuickNew={canCreateAny ? (token) => setDialog({ kind: 'create', initialSource: token }) : undefined}
          />
        </div>

        <div className="space-y-3 lg:col-span-8 xl:col-span-9">
          {renderRightPane({
            selectedWallet,
            onBack: () => setSelectedWallet(null),
            onPickWallet: setSelectedWallet,
            pools: pools.data ?? [],
            canCreateAny,
            canVoidAny,
            canAudit,
            onCreate: () => setDialog({ kind: 'create' }),
            onVoid: (m) => setDialog({ kind: 'void', movement: m }),
            onAudit: (m) => setDialog({ kind: 'audit', movement: m }),
          })}
        </div>
      </div>

      <MovementFormDialog
        open={dialog.kind === 'create'}
        onOpenChange={(o) => !o && setDialog({ kind: 'closed' })}
        initialSource={dialog.kind === 'create' ? dialog.initialSource : undefined}
      />

      <ReasonPromptDialog
        open={dialog.kind === 'void'}
        onClose={() => setDialog({ kind: 'closed' })}
        icon={Ban}
        title="Void movement?"
        description="The underlying ledger entry will be reversed (pool credit/debit reversed). The row remains in the audit log."
        mutate={(reason) => {
          if (dialog.kind !== 'void') return Promise.resolve();
          return voidMovement(dialog.movement.kind, dialog.movement.id, reason);
        }}
        successMessage="Movement voided."
        invalidateKey={[
          ['cashflow', 'movements'],
          ['cashflow', 'transfers'],
          ['cashflow', 'staff-summary'],
          ['cashflow', 'settings'],
          ['cashflow', 'pools'],
        ]}
        submitLabel="Void"
        minLength={5}
        maxLength={100}
      />

      {dialog.kind === 'audit' && (
        <AuditTrailDialog
          open
          onClose={() => setDialog({ kind: 'closed' })}
          title={`Audit · ${KIND_LABEL[dialog.movement.kind].toLowerCase()} #${dialog.movement.id}`}
          description={
            <>
              {formatCurrency(dialog.movement.amount)} · {dialog.movement.date}
            </>
          }
          queryKey={['cashflow', 'movements', 'audit', dialog.movement.kind, dialog.movement.id]}
          fetcher={(signal) => fetchMovementAudit(dialog.movement.kind, dialog.movement.id, signal)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// KPI strip — 4 cards above the rail/content grid. Answers "where is our
// cash and what's been moving" at a glance without scanning the rail.
// ---------------------------------------------------------------------------

function KpiStrip({
  cashOnHand,
  poolCount,
  outstanding,
  staffCount,
  weekCount,
  weekRange,
  totalWallets,
}: {
  cashOnHand: number;
  poolCount: number;
  outstanding: number;
  staffCount: number;
  weekCount: number;
  weekRange: { from: string; to: string };
  totalWallets: number;
}) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2 border-b border-hairline pb-3">
      <Kpi
        label="Cash on hand"
        value={formatCurrency(cashOnHand)}
        sub={`${poolCount} cash pool${poolCount === 1 ? '' : 's'}`}
      />
      <Kpi
        label="Staff outstanding"
        value={formatCurrency(outstanding)}
        sub={`${staffCount} staff`}
      />
      <Kpi
        label="7-day movements"
        value={weekCount.toLocaleString()}
        sub={`${weekRange.from} → ${weekRange.to}`}
      />
      <Kpi
        label="Wallets"
        value={totalWallets.toLocaleString()}
        sub={`${poolCount} cash · ${staffCount} staff`}
      />
    </div>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="min-w-[120px]">
      <div className="text-[10.5px] font-medium uppercase tracking-wide text-fg-subtle">{label}</div>
      <div className="mt-0.5 text-[18px] font-semibold tabular-nums text-fg">{value}</div>
      <div className="text-[11px] text-fg-subtle">{sub}</div>
    </div>
  );
}

/**
 * Picks the right pane based on the selected wallet's discriminator.
 * Extracted so TypeScript can narrow the union for the child components
 * without us threading a `as` cast through the JSX.
 */
function renderRightPane(args: {
  selectedWallet: SelectedWallet;
  onBack: () => void;
  onPickWallet: (w: SelectedWallet) => void;
  pools: CashFlowPoolDetailed[];
  canCreateAny: boolean;
  canVoidAny: boolean;
  canAudit: boolean;
  onCreate: () => void;
  onVoid: (m: Movement) => void;
  onAudit: (m: Movement) => void;
}) {
  const { selectedWallet, onBack, onPickWallet, pools } = args;
  if (selectedWallet && selectedWallet.type === 'pool') {
    return (
      <PoolLedgerPanel
        wallet={{ type: 'pool', id: selectedWallet.id, name: selectedWallet.name }}
        onBack={onBack}
        pools={pools}
        onPickWallet={onPickWallet}
      />
    );
  }
  if (selectedWallet && selectedWallet.type === 'staff') {
    return (
      <StaffLedgerPanelInline
        wallet={{ type: 'staff', id: selectedWallet.id, name: selectedWallet.name }}
        onBack={onBack}
        onPickWallet={onPickWallet}
      />
    );
  }
  return (
    <GlobalMovementsList
      canCreateAny={args.canCreateAny}
      canVoidAny={args.canVoidAny}
      canAudit={args.canAudit}
      onCreate={args.onCreate}
      onVoid={args.onVoid}
      onAudit={args.onAudit}
      onPickWallet={onPickWallet}
    />
  );
}

// ---------------------------------------------------------------------------
// Wallets rail — left column. Pools first, then staff. Searchable.
// ---------------------------------------------------------------------------

function WalletsRail({
  pools,
  poolsLoading,
  staff,
  staffLoading,
  selectedWallet,
  onSelect,
  onQuickNew,
}: {
  pools: CashFlowPoolDetailed[];
  poolsLoading: boolean;
  staff: StaffSummaryRow[];
  staffLoading: boolean;
  selectedWallet: SelectedWallet;
  onSelect: (w: SelectedWallet) => void;
  /** Optional — when present, each wallet row shows a "+" on hover that
   *  opens the create dialog with that wallet pre-filled as source. */
  onQuickNew?: (sourceToken: string) => void;
}) {
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();
  const filteredPools = useMemo(
    () => (query ? pools.filter((p) => p.name.toLowerCase().includes(query)) : pools),
    [pools, query],
  );
  const filteredStaff = useMemo(
    () => (query ? staff.filter((s) => s.name.toLowerCase().includes(query)) : staff),
    [staff, query],
  );

  const totalPoolBalance = pools.reduce((s, p) => s + Number(p.cached_balance ?? 0), 0);
  const totalStaffOutstanding = staff.reduce((s, r) => s + Number(r.outstanding ?? 0), 0);

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search wallets…"
          aria-label="Search wallets"
          className="h-8 w-full rounded-lg bg-elevated pl-9 pr-8 text-[12.5px] text-fg ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
        />
        {q && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => setQ('')}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-5 items-center justify-center rounded text-fg-subtle hover:bg-surface hover:text-fg"
          >
            <X className="size-3" />
          </button>
        )}
      </div>

      <div className="max-h-[calc(100vh-260px)] min-h-[400px] overflow-y-auto">
        <RailSection
          icon={Building2}
          label="Cash Pools"
          count={filteredPools.length}
          totalLabel="Combined"
          total={totalPoolBalance}
          tone="amber"
        >
          {poolsLoading
            ? <RailSkeleton n={3} />
            : filteredPools.length === 0
              ? <RailEmpty query={query} />
              : filteredPools.map((p) => (
                <RailRow
                  key={`pool-${p.id}`}
                  icon={Building2}
                  name={p.name}
                  amount={Number(p.cached_balance ?? 0)}
                  amountTone="text-fg"
                  selected={selectedWallet?.type === 'pool' && selectedWallet.id === p.id}
                  onClick={() => onSelect({ type: 'pool', id: p.id, name: p.name })}
                  onQuickNew={onQuickNew ? () => onQuickNew(`pool:${p.id}`) : undefined}
                />
              ))}
        </RailSection>

        <RailSection
          icon={Users}
          label="Staff"
          count={filteredStaff.length}
          totalLabel="Outstanding"
          total={totalStaffOutstanding}
          tone="danger"
        >
          {staffLoading
            ? <RailSkeleton n={4} />
            : filteredStaff.length === 0
              ? <RailEmpty query={query} />
              : filteredStaff.map((s) => (
                <RailRow
                  key={`staff-${s.user_id}`}
                  icon={UserIcon}
                  name={s.name}
                  amount={Number(s.outstanding)}
                  amountTone={s.outstanding > 0 ? 'text-danger' : 'text-success'}
                  selected={selectedWallet?.type === 'staff' && selectedWallet.id === s.user_id}
                  onClick={() => onSelect({ type: 'staff', id: s.user_id, name: s.name })}
                  onQuickNew={onQuickNew ? () => onQuickNew(`staff:${s.user_id}`) : undefined}
                />
              ))}
        </RailSection>
      </div>
    </div>
  );
}

function RailSection({
  label,
  count,
  total,
  children,
}: {
  icon?: typeof Building2;
  label: string;
  count: number;
  totalLabel?: string;
  total: number;
  tone?: 'amber' | 'danger';
  children: React.ReactNode;
}) {
  return (
    <div className="mt-3 first:mt-0">
      <header className="flex items-baseline justify-between px-1 pb-1">
        <span className="text-[10.5px] font-medium uppercase tracking-wide text-fg-subtle">
          {label} <span className="text-fg-subtle/70">· {count}</span>
        </span>
        <span className="text-[11px] font-medium tabular-nums text-fg-subtle">
          {formatCurrency(total)}
        </span>
      </header>
      <div>{children}</div>
    </div>
  );
}

function RailRow({
  icon: Icon,
  name,
  amount,
  amountTone,
  selected,
  onClick,
  onQuickNew,
}: {
  icon: typeof Building2;
  name: string;
  amount: number;
  amountTone: string;
  selected: boolean;
  onClick: () => void;
  /** Optional hover affordance — fires the "+" quick-new flow. */
  onQuickNew?: () => void;
}) {
  return (
    <div className={cn(
      'group/row relative flex items-center rounded-md transition-colors hover:bg-surface',
      selected && 'bg-accent-cyan/10',
    )}>
      <button
        type="button"
        onClick={onClick}
        className="flex w-full items-center gap-2 px-2 py-1.5 text-start focus:outline-none focus-visible:bg-surface focus-visible:rounded-md"
      >
        <Icon className={cn(
          'size-3.5 shrink-0',
          selected ? 'text-accent-cyan' : 'text-fg-subtle',
        )} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[12.5px] text-fg">{name}</div>
        </div>
        <div className={cn('shrink-0 text-[12px] tabular-nums', amountTone)}>
          {formatCurrency(amount)}
        </div>
      </button>
      {onQuickNew && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onQuickNew();
          }}
          aria-label={`New movement from ${name}`}
          title={`New movement from ${name}`}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-5 items-center justify-center rounded text-fg-subtle opacity-0 transition-opacity hover:bg-elevated hover:text-accent-cyan focus:opacity-100 group-hover/row:opacity-100"
        >
          <Plus className="size-3" />
        </button>
      )}
    </div>
  );
}

function RailSkeleton({ n }: { n: number }) {
  return (
    <div className="divide-y divide-hairline">
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="px-3 py-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="mt-1 h-3 w-20" />
        </div>
      ))}
    </div>
  );
}

function RailEmpty({ query }: { query: string }) {
  return (
    <p className="px-3 py-6 text-center text-[12px] text-fg-muted">
      {query ? `No matches for "${query}".` : 'Nothing yet.'}
    </p>
  );
}

// ---------------------------------------------------------------------------
// Global movements list — right pane when no wallet is selected. Carries
// the filter UI + paginated table that used to be the whole page.
// ---------------------------------------------------------------------------

function GlobalMovementsList({
  canCreateAny,
  canVoidAny,
  canAudit,
  onCreate,
  onVoid,
  onAudit,
  onPickWallet,
}: {
  canCreateAny: boolean;
  canVoidAny: boolean;
  canAudit: boolean;
  onCreate: () => void;
  onVoid: (m: Movement) => void;
  onAudit: (m: Movement) => void;
  onPickWallet: (w: SelectedWallet) => void;
}) {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<MovementKind | ''>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);

  const [searchParams] = useSearchParams();
  const focusToken = searchParams.get('focus');
  const focus = parseFocusToken(focusToken);
  const focusedRef = useRef<HTMLTableRowElement | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [kindFilter, debouncedSearch, dateFrom, dateTo, perPage]);

  // formData fetched here so the movement form dialog gets fresh pools +
  // staff lists when opened — also used by the row counts below.
  useQuery({
    queryKey: ['cashflow', 'movements-form-data'] as const,
    queryFn: ({ signal }) => fetchMovementsFormData(signal),
    staleTime: 60_000,
  });

  const list = useQuery({
    queryKey: [
      'cashflow', 'movements',
      kindFilter, debouncedSearch, dateFrom, dateTo, page, perPage,
    ] as const,
    queryFn: ({ signal }) =>
      fetchMovements(
        {
          kind: kindFilter || undefined,
          search: debouncedSearch || undefined,
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
        },
        page,
        perPage,
        signal,
      ),
    placeholderData: keepPreviousData,
  });

  useEffect(() => {
    if (!focus) return;
    requestAnimationFrame(() => {
      focusedRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }, [focus, list.data]);

  const clearAll = () => {
    setSearch('');
    setKindFilter('');
    setDateFrom('');
    setDateTo('');
  };

  const hasFilters = !!debouncedSearch || !!kindFilter || !!dateFrom || !!dateTo;
  const rows = list.data?.data ?? [];
  const meta = list.data?.meta;

  return (
    <>
      <KindTabs value={kindFilter} onChange={setKindFilter} />

      <div className="flex flex-wrap items-center gap-1.5">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search reference / notes…"
            aria-label="Search movements"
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
              <TableHead className="w-[42%]">Movement</TableHead>
              <TableHead className="w-[14%] text-end">Amount</TableHead>
              <TableHead className="w-[12%]">Kind</TableHead>
              <TableHead className="w-[14%]">Notes</TableHead>
              <TableHead className="w-[8%] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading &&
              Array.from({ length: 8 }).map((_, i) => (
                <TableRow key={`mv-sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-20" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-60" /></TableCell>
                  <TableCell className="text-end"><Skeleton className="ml-auto h-4 w-20" /></TableCell>
                  <TableCell><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}

            {!list.isLoading &&
              rows.map((m) => (
                <MovementRow
                  key={`${m.kind}-${m.id}`}
                  movement={m}
                  isFocused={focus != null && focus.kind === m.kind && focus.id === m.id}
                  focusedRef={focusedRef}
                  canVoid={canVoidAny}
                  canAudit={canAudit}
                  onVoid={() => onVoid(m)}
                  onAudit={() => onAudit(m)}
                  onPickWallet={onPickWallet}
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
              {hasFilters ? 'No movements match these filters' : 'No cash movements recorded yet'}
            </h3>
            {!hasFilters && canCreateAny && (
              <Button size="sm" className="mt-3" onClick={onCreate}>
                <Plus className="size-3.5" /> Record your first movement
              </Button>
            )}
          </div>
        )}

        {list.error && (
          <ErrorBox className="rounded-none border-t border-hairline">
            Couldn't load movements: {(list.error as Error).message}
          </ErrorBox>
        )}

        {meta && rows.length > 0 && (
          <DataTablePagination
            page={page}
            perPage={perPage}
            total={meta.total}
            totalPages={meta.last_page}
            onPageChange={setPage}
            onPerPageChange={setPerPage}
            isFetching={list.isFetching}
            pageSizeOptions={PAGE_SIZE_OPTIONS}
          />
        )}
      </Card>
    </>
  );
}

// ---------------------------------------------------------------------------
// Pool ledger — chronological in/out feed for one pool. Right pane when a
// pool is selected in the rail.
// ---------------------------------------------------------------------------

function PoolLedgerPanel({
  wallet,
  onBack,
  pools,
  onPickWallet,
}: {
  wallet: { type: 'pool'; id: number; name: string };
  onBack: () => void;
  pools: CashFlowPoolDetailed[];
  onPickWallet: (w: SelectedWallet) => void;
}) {
  const pool = pools.find((p) => p.id === wallet.id);
  const ledger = useQuery({
    queryKey: ['cashflow', 'movements', 'pool-ledger', wallet.id] as const,
    queryFn: ({ signal }) => fetchPoolLedger(wallet.id, undefined, signal),
    enabled: !!wallet.id,
  });

  const rows = ledger.data ?? [];

  return (
    <>
      <Card className="px-5 py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to all movements"
              title="Back to all movements"
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-fg"
            >
              <ArrowLeft className="size-4" />
            </button>
            <div className="flex size-8 items-center justify-center rounded-lg bg-accent-amber/10 text-accent-amber">
              <Building2 className="size-4" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-fg">{pool?.name || wallet.name || 'Pool'}</h2>
              <p className="text-[12px] text-fg-subtle">
                {pool ? poolTypeLabel(pool.type) : 'Pool'}
              </p>
            </div>
          </div>
          {pool && (
            <div className="text-end">
              <div className="text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
                Current balance
              </div>
              <div className="mt-0.5 text-[20px] font-semibold tabular-nums text-fg">
                {formatCurrency(Number(pool.cached_balance ?? 0))}
              </div>
            </div>
          )}
        </div>
      </Card>

      <Card className="overflow-hidden">
        <header className="flex items-center justify-between border-b border-hairline px-4 py-3">
          <h3 className="flex items-center gap-2 text-[13.5px] font-semibold text-fg">
            <History className="size-4 text-fg-muted" /> Ledger
            <span className="text-[11.5px] font-normal text-fg-subtle">{rows.length}</span>
          </h3>
        </header>
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[14%] pl-4">Date</TableHead>
              <TableHead className="w-[12%]">Direction</TableHead>
              <TableHead className="w-[28%]">Counterparty</TableHead>
              <TableHead className="w-[26%]">Notes</TableHead>
              <TableHead className="w-[20%] pr-4 text-end">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {ledger.isLoading &&
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`pl-sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-20" /></TableCell>
                  <TableCell><Skeleton className="h-5 w-14 rounded-full" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-32" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell className="text-end"><Skeleton className="ml-auto h-4 w-20" /></TableCell>
                </TableRow>
              ))}

            {!ledger.isLoading && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="py-12 text-center text-[12.5px] text-fg-muted">
                  No movements have touched this pool yet.
                </TableCell>
              </TableRow>
            )}

            {!ledger.isLoading &&
              rows.map((m) => {
                const isInflow = m.dest.type === 'pool' && m.dest.id === wallet.id;
                const counterparty = isInflow ? m.source : m.dest;
                return (
                  <TableRow key={`${m.kind}-${m.id}`} className={cn('group', m.status === 'voided' && 'opacity-60')}>
                    <TableCell className="py-2 pl-4 text-[12px] text-fg-muted nums-tabular">{m.date}</TableCell>
                    <TableCell>
                      <Badge variant={isInflow ? 'success' : 'warning'} dot className="text-[10.5px]">
                        {isInflow ? 'IN' : 'OUT'}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <CounterpartyLink wallet={counterparty} onPick={onPickWallet} />
                    </TableCell>
                    <TableCell className="text-[12.5px] text-fg-muted">
                      <span className="line-clamp-1">{m.description ?? '—'}</span>
                      {m.status === 'voided' && <Badge variant="neutral" className="ml-1 text-[10px]">voided</Badge>}
                    </TableCell>
                    <TableCell className={cn(
                      'pr-4 text-end text-[13px] font-medium tabular-nums',
                      isInflow ? 'text-success' : 'text-accent-amber',
                    )}>
                      {isInflow ? '+' : '-'}{formatCurrency(m.amount)}
                    </TableCell>
                  </TableRow>
                );
              })}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}

// ---------------------------------------------------------------------------
// Staff ledger inline — right pane when a staff member is selected. Read-
// only adaptation of the per-staff ledger view (no edit/void buttons —
// every action happens via the "New movement" header button).
// ---------------------------------------------------------------------------

function StaffLedgerPanelInline({
  wallet,
  onBack,
  onPickWallet,
}: {
  wallet: { type: 'staff'; id: number; name: string };
  onBack: () => void;
  onPickWallet: (w: SelectedWallet) => void;
}) {
  const ledger = useQuery({
    queryKey: ['cashflow', 'staff', 'ledger', wallet.id, null] as const,
    queryFn: ({ signal }) => fetchStaffLedger(wallet.id, undefined, signal),
    enabled: !!wallet.id,
  });

  if (ledger.isLoading || !ledger.data) {
    return (
      <>
        <Card className="px-5 py-4"><Skeleton className="h-12 w-full" /></Card>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20" />)}
        </div>
        <Skeleton className="h-72" />
      </>
    );
  }

  if (ledger.error) {
    return <ErrorBox>Couldn't load ledger: {(ledger.error as Error).message}</ErrorBox>;
  }

  const data = ledger.data;
  return (
    <>
      <Card className="px-5 py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to all movements"
              title="Back to all movements"
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-fg"
            >
              <ArrowLeft className="size-4" />
            </button>
            <div className="flex size-8 items-center justify-center rounded-lg bg-accent-cyan/10 text-accent-cyan">
              <UserIcon className="size-4" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-fg">{data.user?.name || wallet.name}</h2>
              <p className="text-[12px] text-fg-subtle">
                {data.user.is_advance_eligible ? 'Eligible for advances' : 'Not eligible'}
              </p>
            </div>
          </div>
          <div className="text-end">
            <div className="text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
              Outstanding
            </div>
            <div className={cn(
              'mt-0.5 text-[20px] font-semibold tabular-nums',
              data.outstanding > 0 ? 'text-danger' : 'text-success',
            )}>
              {formatCurrency(data.outstanding)}
            </div>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <MiniKpi tone="warning" label="Advances" value={formatCurrency(data.total_advances)} />
        <MiniKpi tone="success" label="Returns" value={formatCurrency(data.total_returns)} />
        <MiniKpi tone="brand" label="Handovers ±" value={formatCurrency((data.total_transfers_in ?? 0) - (data.total_transfers_out ?? 0))} />
        <MiniKpi tone="info" label="Via payments" value={formatCurrency(data.total_expenses)} />
      </div>

      <StaffTimeline data={data} onPickWallet={onPickWallet} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Staff timeline — merges advances / returns / peer transfers / expenses
// into one chronological feed, ordered newest-first, with a kind chip per
// row and a signed amount column from the staff member's perspective.
// ---------------------------------------------------------------------------

type StaffTimelineRow = {
  uniqueKey: string;
  date: string;
  /** Label shown in the kind chip column. */
  kindLabel: 'Advance' | 'Return' | 'Handover in' | 'Handover out' | 'Payment';
  kindVariant: 'warning' | 'success' | 'brand' | 'accent' | 'neutral';
  amount: number;
  /** Sign from the staff member's outstanding perspective. */
  sign: '+' | '-';
  amountTone: string;
  description: string | null;
  /** Free-form context — pool name, peer name, category etc. */
  meta: React.ReactNode;
  voided: boolean;
};

function StaffTimeline({
  data,
  onPickWallet,
}: {
  data: StaffLedger;
  onPickWallet: (w: SelectedWallet) => void;
}) {
  const rows = useMemo(() => buildStaffTimeline(data, onPickWallet), [data, onPickWallet]);

  return (
    <Card className="overflow-hidden">
      <header className="flex items-center justify-between border-b border-hairline px-4 py-3">
        <h3 className="flex items-center gap-2 text-[13.5px] font-semibold text-fg">
          <History className="size-4 text-fg-muted" /> Timeline
          <span className="text-[11.5px] font-normal text-fg-subtle">{rows.length}</span>
        </h3>
        <p className="text-[11px] text-fg-subtle">
          All activity for this staff member · newest first
        </p>
      </header>
      <Table>
        <TableHeader>
          <TableRow className="border-b border-hairline">
            <TableHead className="w-[12%] pl-4">Date</TableHead>
            <TableHead className="w-[14%]">Kind</TableHead>
            <TableHead className="w-[30%]">Description</TableHead>
            <TableHead className="w-[28%]">Context</TableHead>
            <TableHead className="w-[16%] pr-4 text-end">Amount</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={5} className="py-12 text-center text-[12.5px] text-fg-muted">
                No activity for this staff member yet.
              </TableCell>
            </TableRow>
          ) : (
            rows.map((r) => (
              <TableRow key={r.uniqueKey} className={cn('group', r.voided && 'opacity-60')}>
                <TableCell className="py-2 pl-4 text-[12px] text-fg-muted nums-tabular">{r.date}</TableCell>
                <TableCell>
                  <Badge variant={r.kindVariant} dot className="text-[10.5px]">
                    {r.kindLabel}
                  </Badge>
                </TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">
                  <span className="line-clamp-1">{r.description ?? '—'}</span>
                  {r.voided && <Badge variant="neutral" className="ml-1 text-[10px]">voided</Badge>}
                </TableCell>
                <TableCell className="text-[12px] text-fg-muted">{r.meta}</TableCell>
                <TableCell className={cn(
                  'pr-4 text-end text-[13px] font-medium tabular-nums',
                  r.amountTone,
                )}>
                  {r.sign}{formatCurrency(r.amount)}
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </Card>
  );
}

/**
 * Merge the 4 ledger sources (advances, returns, peer transfers in/out,
 * expenses settled) into a single chronological timeline. Date sort is
 * descending; voided rows still appear (in muted style) so the user can
 * see the historical record.
 */
function buildStaffTimeline(
  data: StaffLedger,
  onPickWallet: (w: SelectedWallet) => void,
): StaffTimelineRow[] {
  const rows: StaffTimelineRow[] = [];

  for (const a of data.advances) {
    rows.push({
      uniqueKey: `adv-${a.id}`,
      date: (a.created_at ?? '').slice(0, 10),
      kindLabel: 'Advance',
      kindVariant: 'warning',
      amount: Number(a.amount),
      sign: '+',
      amountTone: 'text-danger',
      description: a.description,
      meta: a.pool?.name ? <span>from <span className="font-medium text-fg">{a.pool.name}</span></span> : '—',
      voided: !!a.voided_at,
    });
  }

  for (const r of data.returns) {
    rows.push({
      uniqueKey: `ret-${r.id}`,
      date: (r.created_at ?? '').slice(0, 10),
      kindLabel: 'Return',
      kindVariant: 'success',
      amount: Number(r.amount),
      sign: '-',
      amountTone: 'text-success',
      description: r.description,
      meta: r.pool?.name ? <span>to <span className="font-medium text-fg">{r.pool.name}</span></span> : '—',
      voided: !!r.voided_at,
    });
  }

  for (const t of data.transfers_in ?? []) {
    const peer = t.fromUser;
    rows.push({
      uniqueKey: `tin-${t.id}`,
      date: (t.created_at ?? '').slice(0, 10),
      kindLabel: 'Handover in',
      kindVariant: 'brand',
      amount: Number(t.amount),
      sign: '+',
      amountTone: 'text-danger',
      description: t.description,
      meta: peer ? (
        <span>
          from{' '}
          <button
            type="button"
            onClick={() => onPickWallet({ type: 'staff', id: peer.id, name: peer.name })}
            className="font-medium text-fg hover:text-accent-cyan hover:underline focus:outline-none"
          >
            {peer.name}
          </button>
        </span>
      ) : '—',
      voided: !!t.voided_at,
    });
  }

  for (const t of data.transfers_out ?? []) {
    const peer = t.toUser;
    rows.push({
      uniqueKey: `tout-${t.id}`,
      date: (t.created_at ?? '').slice(0, 10),
      kindLabel: 'Handover out',
      kindVariant: 'brand',
      amount: Number(t.amount),
      sign: '-',
      amountTone: 'text-success',
      description: t.description,
      meta: peer ? (
        <span>
          to{' '}
          <button
            type="button"
            onClick={() => onPickWallet({ type: 'staff', id: peer.id, name: peer.name })}
            className="font-medium text-fg hover:text-accent-cyan hover:underline focus:outline-none"
          >
            {peer.name}
          </button>
        </span>
      ) : '—',
      voided: !!t.voided_at,
    });
  }

  for (const e of data.expenses) {
    rows.push({
      uniqueKey: `exp-${e.id}`,
      date: (e.expense_date ?? '').slice(0, 10),
      kindLabel: 'Payment',
      kindVariant: 'accent',
      amount: Number(e.amount),
      sign: '-',
      amountTone: 'text-fg',
      description: e.description,
      meta: e.category?.name ? <span>category: <span className="font-medium text-fg">{e.category.name}</span></span> : '—',
      voided: !!e.voided_at,
    });
  }

  // Sort newest-first by date; on the same date, sort by the unique key for
  // deterministic ordering.
  rows.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return a.uniqueKey < b.uniqueKey ? 1 : -1;
  });
  return rows;
}

// ---------------------------------------------------------------------------
// Movement row + wallet cells. The wallet cells call `onPickWallet` so the
// rail's selection state is the single source of drill-down truth.
// ---------------------------------------------------------------------------

function MovementRow({
  movement: m,
  isFocused,
  focusedRef,
  canVoid,
  canAudit,
  onVoid,
  onAudit,
  onPickWallet,
}: {
  movement: Movement;
  isFocused: boolean;
  focusedRef: React.RefObject<HTMLTableRowElement | null>;
  canVoid: boolean;
  canAudit: boolean;
  onVoid: () => void;
  onAudit: () => void;
  onPickWallet: (w: SelectedWallet) => void;
}) {
  const voided = m.status === 'voided';
  return (
    <TableRow
      ref={isFocused ? focusedRef : undefined}
      className={cn(
        'group',
        voided && 'opacity-70',
        isFocused && 'bg-accent-cyan/10 ring-1 ring-inset ring-accent-cyan/30',
      )}
    >
      <TableCell className="py-2.5 pl-4 text-[12.5px] text-fg-muted nums-tabular">{m.date}</TableCell>
      <TableCell>
        <div className="flex items-center gap-2">
          <WalletChip wallet={m.source} side="source" onPick={onPickWallet} />
          <ArrowRight className="size-3.5 shrink-0 text-fg-subtle" aria-hidden />
          <WalletChip wallet={m.dest} side="dest" onPick={onPickWallet} />
        </div>
      </TableCell>
      <TableCell className="text-end text-[13px] font-medium tabular-nums">
        {formatCurrency(m.amount)}
      </TableCell>
      <TableCell>
        <Badge variant={KIND_BADGE_VARIANT[m.kind]} className="text-[10.5px]" dot>
          {KIND_LABEL[m.kind]}
        </Badge>
      </TableCell>
      <TableCell className="text-[12.5px] text-fg-muted">
        <span className="line-clamp-1">{m.description ?? '—'}</span>
        {voided && <Badge variant="neutral" className="ml-1 text-[10px]">voided</Badge>}
      </TableCell>
      <TableCell className="pr-3 text-end">
        <div className="flex items-center justify-end gap-0.5">
          {m.attachment_url && (
            <a
              href={m.attachment_url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open attachment"
              title="Open attachment"
              className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-accent-cyan"
            >
              <ExternalLink className="size-3.5" />
            </a>
          )}
          {!voided && canVoid && (
            <button
              type="button"
              aria-label="Void"
              title="Void"
              onClick={onVoid}
              className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-danger"
            >
              <Ban className="size-3.5" />
            </button>
          )}
          {canAudit && (
            <button
              type="button"
              aria-label="Audit trail"
              title="Audit trail"
              onClick={onAudit}
              className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-fg"
            >
              <History className="size-3.5" />
            </button>
          )}
        </div>
      </TableCell>
    </TableRow>
  );
}

/**
 * Compact wallet chip — inline icon + name, suitable for the single
 * source→dest column. Kept as a button (not link) so clicks select the
 * wallet in the rail without leaving the page.
 */
function WalletChip({
  wallet,
  side,
  onPick,
}: {
  wallet: MovementWallet;
  side: 'source' | 'dest';
  onPick: (w: SelectedWallet) => void;
}) {
  const Icon = wallet.type === 'pool' ? Building2 : UserIcon;
  const tone = side === 'source' ? 'bg-accent-amber/10 text-accent-amber' : 'bg-success-soft text-success';
  return (
    <button
      type="button"
      onClick={() => onPick({ type: wallet.type, id: wallet.id, name: wallet.name })}
      title={`Open ${wallet.name}'s ledger`}
      className="group inline-flex min-w-0 items-center gap-1.5 -m-0.5 rounded-md p-0.5 transition-colors hover:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
    >
      <div className={cn('flex size-6 shrink-0 items-center justify-center rounded-md', tone)}>
        <Icon className="size-3" />
      </div>
      <span className="truncate text-[12.5px] font-medium text-fg group-hover:text-accent-cyan group-hover:underline">
        {wallet.name}
      </span>
    </button>
  );
}

function CounterpartyLink({
  wallet,
  onPick,
}: {
  wallet: MovementWallet;
  onPick: (w: SelectedWallet) => void;
}) {
  const Icon = wallet.type === 'pool' ? Building2 : UserIcon;
  return (
    <button
      type="button"
      onClick={() => onPick({ type: wallet.type, id: wallet.id, name: wallet.name })}
      title={`Open ${wallet.name}'s ledger`}
      className="group inline-flex items-center gap-1.5 text-start hover:text-accent-cyan focus:outline-none"
    >
      <Icon className="size-3.5 shrink-0 text-fg-subtle group-hover:text-accent-cyan" />
      <span className="text-[12.5px] font-medium text-fg group-hover:text-accent-cyan group-hover:underline">
        {wallet.name}
      </span>
    </button>
  );
}

// ---------------------------------------------------------------------------
// Small bits.
// ---------------------------------------------------------------------------

function MiniKpi({
  tone,
  label,
  value,
}: {
  tone: 'warning' | 'success' | 'brand' | 'info';
  label: string;
  value: string;
}) {
  const accent =
    tone === 'success' ? 'border-l-success'
    : tone === 'warning' ? 'border-l-accent-amber'
    : tone === 'brand' ? 'border-l-accent-cyan'
    : 'border-l-accent-cyan';
  return (
    <Card className={cn('border-l-4 px-3 py-2.5', accent)}>
      <div className="text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">{label}</div>
      <div className="mt-0.5 text-[16px] font-semibold tabular-nums text-fg">{value}</div>
    </Card>
  );
}

/**
 * Tab strip for the movement-kind filter. Replaces the legacy dropdown
 * — there are only five tabs (All + 4 kinds) so they all fit.
 */
function KindTabs({
  value,
  onChange,
}: {
  value: MovementKind | '';
  onChange: (v: MovementKind | '') => void;
}) {
  const tabs: Array<{ value: MovementKind | ''; label: string }> = [
    { value: '', label: 'All' },
    { value: 'transfer', label: 'Transfers' },
    { value: 'staff_advance', label: 'Advances' },
    { value: 'staff_return', label: 'Returns' },
    { value: 'staff_transfer', label: 'Handovers' },
  ];
  return (
    <div className="flex items-center gap-0.5">
      {tabs.map((t) => {
        const active = value === t.value;
        return (
          <button
            key={t.value || 'all'}
            type="button"
            onClick={() => onChange(t.value)}
            aria-pressed={active}
            className={cn(
              'inline-flex h-7 items-center rounded-md px-2 text-[12.5px] transition-colors',
              active
                ? 'bg-accent-cyan/10 font-medium text-accent-cyan'
                : 'text-fg-subtle hover:bg-surface hover:text-fg',
            )}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

function poolTypeLabel(type: string | undefined | null): string {
  if (type === 'head_office_cash') return 'HO Cash';
  if (type === 'branch_cash') return 'Branch Cash';
  if (type === 'bank_account') return 'Bank Account';
  return 'Pool';
}

/**
 * `?wallet=staff:<id>` or `?wallet=pool:<id>` — pre-select a wallet in the
 * rail. Used by FDM drill-down links that route to /cashflow/movements
 * with a specific wallet pre-opened.
 */
function parseWalletToken(token: string | null): { type: 'pool' | 'staff'; id: number } | null {
  if (!token || !token.includes(':')) return null;
  const [type, idStr] = token.split(':');
  if (type !== 'pool' && type !== 'staff') return null;
  const id = Number(idStr);
  if (!Number.isFinite(id) || id <= 0) return null;
  return { type, id };
}

/**
 * `?focus=<kind>:<id>` highlights a specific row in the global movements
 * list. Bare numeric `?focus=<id>` falls back to transfer kind for
 * backwards-compat with stale bookmarks that hit the now-redirected
 * /cashflow/transfers?focus=N URL.
 */
function parseFocusToken(token: string | null): { kind: MovementKind; id: number } | null {
  if (!token) return null;
  if (token.includes(':')) {
    const [k, idStr] = token.split(':');
    if (k === 'transfer' || k === 'staff_advance' || k === 'staff_return' || k === 'staff_transfer') {
      const id = Number(idStr);
      if (Number.isFinite(id) && id > 0) return { kind: k, id };
    }
    return null;
  }
  const id = Number(token);
  if (Number.isFinite(id) && id > 0) return { kind: 'transfer', id };
  return null;
}
