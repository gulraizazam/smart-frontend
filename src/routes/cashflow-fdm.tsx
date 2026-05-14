import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDownToLine,
  ArrowRightLeft,
  ArrowUpFromLine,
  Building2,
  Calendar,
  Coins,
  ExternalLink,
  Lock,
  Receipt,
  ShoppingBag,
  Wallet,
} from 'lucide-react';
import { Link } from 'react-router';

const MONTH_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];
import {
  type FdmBranch,
  type FdmCashData,
  fetchFdmBranches,
  fetchFdmCashData,
  fetchPeriodLocks,
} from '@/lib/cashflow-api';
import { cn } from '@/lib/cn';
import { monthOverlapsRange, sundayOf, todayISO } from '@/lib/dates';
import { formatCurrency } from '@/lib/format';
import { usePermissions } from '@/lib/permissions';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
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

export default function CashFlowFdmPage() {
  const { has } = usePermissions();
  const canView = has('cashflow_fdm_view') || has('cashflow_manage');

  // null = "All Centres" combined view (default for multi-branch FDMs).
  const [branchId, setBranchId] = useState<number | null>(null);

  // Date-range filter — defaults to the current week (Sunday → today) to
  // preserve the legacy view. Backend now accepts `date_from` / `date_to`
  // overrides (Plan C-1).
  const [dateFrom, setDateFrom] = useState(() => sundayOf(new Date()));
  const [dateTo, setDateTo] = useState(() => todayISO());

  const branches = useQuery({
    queryKey: ['cashflow', 'fdm-branches'] as const,
    queryFn: ({ signal }) => fetchFdmBranches(signal),
    enabled: canView,
  });

  const data = useQuery({
    queryKey: ['cashflow', 'fdm-data', branchId, dateFrom, dateTo] as const,
    queryFn: ({ signal }) => fetchFdmCashData(branchId, dateFrom, dateTo, signal),
    enabled: canView,
  });

  // Period-lock awareness — banner appears when the selected range overlaps
  // any active lock. Independent query (lock state changes rarely) so the
  // FDM data refetch isn't blocked by it.
  const periodLocks = useQuery({
    queryKey: ['cashflow', 'period-locks'] as const,
    queryFn: ({ signal }) => fetchPeriodLocks(signal),
    enabled: canView,
    staleTime: 60_000,
  });
  const overlappingLocks = (periodLocks.data ?? []).filter(
    (l) => !l.unlocked_at && monthOverlapsRange(l.month, l.year, dateFrom, dateTo),
  );

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">FDM Cash View</h1>
          <p className="mt-2 text-[13px] text-fg-muted">You don't have permission to view this page.</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1500px] space-y-4 px-4 py-4 sm:px-6 lg:px-8">
      <Header
        branches={branches.data ?? []}
        branchId={branchId}
        onBranchChange={setBranchId}
        loadingBranches={branches.isLoading}
        dateFrom={dateFrom}
        dateTo={dateTo}
        onDateChange={(from, to) => {
          setDateFrom(from);
          setDateTo(to);
        }}
      />

      {data.error && (
        <ErrorBox>Couldn't load FDM cash view: {(data.error as Error).message}</ErrorBox>
      )}

      {overlappingLocks.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-soft/40 px-3 py-2 text-[12.5px] text-warning">
          <Lock className="size-3.5 shrink-0 translate-y-0.5" aria-hidden />
          <div>
            <span className="font-medium">Period locked.</span>{' '}
            The selected range overlaps {overlappingLocks.length}{' '}
            locked period{overlappingLocks.length === 1 ? '' : 's'}:{' '}
            <span className="text-fg-muted">
              {overlappingLocks
                .map((l) => `${MONTH_SHORT[l.month - 1]} ${l.year}`)
                .join(', ')}
            </span>
            . Numbers below stay accurate, but creating or editing entries
            (on Payments / Transfers / Staff pages) against these months
            will be rejected by the server.
          </div>
        </div>
      )}

      <LiveBalanceCard data={data.data} loading={data.isLoading} />

      <KpiRow data={data.data} loading={data.isLoading} />

      <ExpensesCard data={data.data} loading={data.isLoading} />
      <TransfersCard data={data.data} loading={data.isLoading} />
      <StaffAdvancesCard data={data.data} loading={data.isLoading} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Header — title + branch picker.
// ---------------------------------------------------------------------------

function Header({
  branches,
  branchId,
  onBranchChange,
  loadingBranches,
  dateFrom,
  dateTo,
  onDateChange,
}: {
  branches: FdmBranch[];
  branchId: number | null;
  onBranchChange: (id: number | null) => void;
  loadingBranches: boolean;
  dateFrom: string;
  dateTo: string;
  onDateChange: (from: string, to: string) => void;
}) {
  const resetToCurrentWeek = () => onDateChange(sundayOf(new Date()), todayISO());
  return (
    <div className="flex flex-wrap items-center gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">FDM Cash View</h1>
      <div className="ml-auto flex items-center gap-2">
        <label className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-elevated px-2.5 text-[12.5px] text-fg-muted shadow-xs ring-1 ring-inset ring-hairline">
          <Calendar className="size-3.5 text-fg-subtle" aria-hidden />
          <span className="text-[11px] font-medium text-fg-subtle">From</span>
          <input
            type="date"
            value={dateFrom}
            max={dateTo}
            onChange={(e) => onDateChange(e.target.value || sundayOf(new Date()), dateTo)}
            className="bg-transparent text-fg focus:outline-none"
          />
          <span className="text-fg-subtle">→</span>
          <input
            type="date"
            value={dateTo}
            min={dateFrom}
            max={todayISO()}
            onChange={(e) => onDateChange(dateFrom, e.target.value || todayISO())}
            className="bg-transparent text-fg focus:outline-none"
          />
        </label>
        <button
          type="button"
          onClick={resetToCurrentWeek}
          className="h-9 rounded-lg bg-elevated px-2.5 text-[12px] text-fg-muted shadow-xs ring-1 ring-inset ring-hairline hover:text-fg"
          title="Reset to Sunday → today"
        >
          This week
        </button>
        <label className="inline-flex h-9 items-center gap-2 rounded-lg bg-elevated px-2.5 text-[12.5px] text-fg-muted shadow-xs ring-1 ring-inset ring-hairline">
          <Building2 className="size-3.5 text-fg-subtle" />
          <span className="text-[11px] font-medium text-fg-subtle">Branch</span>
          <select
            value={branchId ?? ''}
            onChange={(e) => onBranchChange(e.target.value ? Number(e.target.value) : null)}
            disabled={loadingBranches}
            className="bg-transparent pr-1 text-fg focus:outline-none disabled:opacity-50"
          >
            <option value="">All Centres</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Live balance hero card.
// ---------------------------------------------------------------------------

function LiveBalanceCard({ data, loading }: { data: FdmCashData | undefined; loading: boolean }) {
  if (loading || !data) {
    return (
      <Card className="px-6 py-10 text-center">
        <Skeleton className="mx-auto h-3 w-32" />
        <Skeleton className="mx-auto mt-3 h-10 w-56" />
        <Skeleton className="mx-auto mt-3 h-3 w-40" />
      </Card>
    );
  }
  return (
    <Card className="px-6 py-8 text-center">
      <div className="text-[12.5px] font-semibold uppercase tracking-wide text-fg-subtle">
        {data.branch_name}
      </div>
      <div className="mt-1 text-[36px] font-bold tabular-nums text-fg">
        {formatCurrency(data.pool_balance)}
      </div>
      <div className="mt-1 inline-flex items-center gap-1.5 text-[11.5px] text-fg-muted">
        <span className="inline-block size-1.5 animate-pulse rounded-full bg-success" aria-hidden />
        Live cash balance
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Six KPI tiles for opening balance, inflows, expenses, transfers, advances.
// ---------------------------------------------------------------------------

function KpiRow({ data, loading }: { data: FdmCashData | undefined; loading: boolean }) {
  if (loading || !data) {
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <Card key={i} className="p-3">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="mt-2 h-6 w-28" />
            <Skeleton className="mt-1 h-3 w-16" />
          </Card>
        ))}
      </div>
    );
  }

  const weekStart = formatDate(data.week_start);

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      <OpeningBalanceTile data={data} weekStart={weekStart} />
      <KpiTile
        tone="success"
        icon={Coins}
        label="Services cash"
        value={formatCurrency(data.services_cash_inflows)}
        sub={`${data.services_cash_inflows_count.toLocaleString()} record${data.services_cash_inflows_count === 1 ? '' : 's'}`}
      />
      <KpiTile
        tone="success"
        icon={ShoppingBag}
        label="Inventory cash"
        value={formatCurrency(data.inventory_cash_inflows)}
        sub={`${data.inventory_cash_inflows_count.toLocaleString()} record${data.inventory_cash_inflows_count === 1 ? '' : 's'}`}
      />
      <KpiTile
        tone="danger"
        icon={Receipt}
        label="Payments"
        value={formatCurrency(data.week_expenses_total)}
        sub={`${data.week_expenses_count.toLocaleString()} record${data.week_expenses_count === 1 ? '' : 's'}`}
      />
      <KpiTile
        tone="accent"
        icon={ArrowRightLeft}
        label="Transfers"
        value={formatCurrency(data.week_transfers_total)}
        sub={`${data.week_transfers_count.toLocaleString()} record${data.week_transfers_count === 1 ? '' : 's'}`}
      />
      <KpiTile
        tone="warning"
        icon={ArrowUpFromLine}
        label="Staff advances"
        value={formatCurrency(data.week_advances_total)}
        sub={`${data.week_advances_count.toLocaleString()} record${data.week_advances_count === 1 ? '' : 's'}`}
      />
    </div>
  );
}

function KpiTile({
  tone,
  icon: Icon,
  label,
  value,
  sub,
}: {
  tone: 'info' | 'success' | 'warning' | 'danger' | 'accent';
  icon: typeof Coins;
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
          : tone === 'accent'
            ? 'border-l-accent-cyan'
            : 'border-l-brand-blue';
  const valueColor =
    tone === 'success'
      ? 'text-success'
      : tone === 'warning'
        ? 'text-accent-amber'
        : tone === 'danger'
          ? 'text-danger'
          : tone === 'accent'
            ? 'text-accent-cyan'
            : 'text-fg';
  return (
    <Card className={cn('border-l-4 px-3 py-2.5', accent)}>
      <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
        <Icon className="size-3" />
        {label}
      </div>
      <div className={cn('mt-0.5 text-[18px] font-semibold tabular-nums', valueColor)}>{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-fg-subtle">{sub}</div>}
    </Card>
  );
}

// Opening-balance tile variant (Plan C-4) — same shape as `KpiTile` but with
// a "How is this computed?" toggle that expands to show the 9-component
// breakdown the backend returns alongside the scalar.
function OpeningBalanceTile({
  data,
  weekStart,
}: {
  data: FdmCashData;
  weekStart: string;
}) {
  const [showBreakdown, setShowBreakdown] = useState(false);
  const breakdown = data.opening_balance_breakdown;

  return (
    <Card className="border-l-4 border-l-brand-blue px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
        <Wallet className="size-3" />
        Opening balance
        {breakdown && (
          <button
            type="button"
            onClick={() => setShowBreakdown((v) => !v)}
            aria-expanded={showBreakdown}
            aria-label={showBreakdown ? 'Hide opening-balance breakdown' : 'Show opening-balance breakdown'}
            title="How is this computed?"
            className="ml-auto inline-flex size-4 items-center justify-center rounded text-fg-subtle hover:bg-surface hover:text-fg"
          >
            {showBreakdown ? '−' : '?'}
          </button>
        )}
      </div>
      <div className="mt-0.5 text-[18px] font-semibold tabular-nums text-fg">
        {formatCurrency(data.opening_balance)}
      </div>
      <div className="mt-0.5 text-[11px] text-fg-subtle">as of {weekStart}</div>

      {showBreakdown && breakdown && (
        <dl className="mt-2 space-y-0.5 border-t border-hairline pt-2 text-[11px]">
          <BreakdownRow label="Static opening" value={breakdown.static_opening} />
          <BreakdownRow label="+ Services cash in" value={breakdown.services_in} positive />
          <BreakdownRow label="− Services refunds" value={-breakdown.services_out} />
          <BreakdownRow label="+ Inventory sales" value={breakdown.inventory_sales} positive />
          <BreakdownRow label="− Inventory refunds" value={-breakdown.inventory_refunds} />
          <BreakdownRow label="− Payments" value={-breakdown.expenses} />
          <BreakdownRow label="− Transfers out" value={-breakdown.transfers_out} />
          <BreakdownRow label="+ Transfers in" value={breakdown.transfers_in} positive />
          <BreakdownRow label="− Staff advances" value={-breakdown.staff_advances} />
          <BreakdownRow label="+ Staff returns" value={breakdown.staff_returns} positive />
          <BreakdownRow
            label="= Calculated opening"
            value={breakdown.calculated_opening}
            bold
          />
        </dl>
      )}
    </Card>
  );
}

function BreakdownRow({
  label,
  value,
  positive,
  bold,
}: {
  label: string;
  value: number;
  positive?: boolean;
  bold?: boolean;
}) {
  return (
    <div className={cn('flex items-center justify-between', bold && 'border-t border-hairline pt-1 font-semibold text-fg')}>
      <dt className="text-fg-muted">{label}</dt>
      <dd
        className={cn(
          'tabular-nums',
          !bold && (positive ? 'text-success' : value < 0 ? 'text-danger' : 'text-fg'),
        )}
      >
        {formatCurrency(value)}
      </dd>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Three transaction tables.
// ---------------------------------------------------------------------------

function ExpensesCard({ data, loading }: { data: FdmCashData | undefined; loading: boolean }) {
  const period = data ? formatPeriod(data.records_period_start, data.records_period_end) : '';
  return (
    <Card className="overflow-hidden">
      <header className="flex items-center justify-between border-b border-hairline px-4 py-3">
        <h3 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
          <Receipt className="size-4 text-danger" /> Payments
          {period && <span className="text-[11.5px] font-normal text-fg-subtle">{period}</span>}
        </h3>
      </header>
      <Table>
        <TableHeader>
          <TableRow className="border-b border-hairline">
            <TableHead className="w-[9%] pl-4">Date</TableHead>
            <TableHead className="w-[33%]">Description</TableHead>
            <TableHead className="w-[15%]">Category</TableHead>
            <TableHead className="w-[15%]">Paid from</TableHead>
            <TableHead className="w-[12%] text-end">Amount</TableHead>
            <TableHead className="w-[9%]">Status</TableHead>
            <TableHead className="w-[7%] pr-4 text-end" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading && (
            <TableRow>
              <TableCell colSpan={7} className="py-3 pl-4">
                <Skeleton className="h-4 w-full" />
              </TableCell>
            </TableRow>
          )}
          {!loading && (data?.expenses ?? []).length === 0 && (
            <TableRow>
              <TableCell colSpan={7} className="py-8 text-center text-[12.5px] text-fg-muted">
                No payments in this period.
              </TableCell>
            </TableRow>
          )}
          {!loading &&
            (data?.expenses ?? []).map((e) => (
              <TableRow key={e.id}>
                <TableCell className="py-2 pl-4 text-[12px] text-fg-muted nums-tabular">
                  {formatDate(e.date)}
                </TableCell>
                <TableCell className="text-[13px] text-fg">
                  <span className="line-clamp-1">{e.description ?? '—'}</span>
                </TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">{e.category}</TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">{e.pool}</TableCell>
                <TableCell className="text-end text-[13px] font-medium tabular-nums text-danger">
                  {formatCurrency(e.amount)}
                </TableCell>
                <TableCell>
                  <Badge
                    variant={
                      e.status === 'approved' ? 'success' : e.status === 'rejected' ? 'danger' : 'warning'
                    }
                    dot
                    className="text-[10.5px]"
                  >
                    {e.status}
                  </Badge>
                </TableCell>
                <TableCell className="pr-4 text-end">
                  <Link
                    to={`/cashflow/expenses?focus=${e.id}`}
                    aria-label="View payment on Expenses page"
                    title="View on Expenses page"
                    className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-accent-cyan"
                  >
                    <ExternalLink className="size-3.5" />
                  </Link>
                </TableCell>
              </TableRow>
            ))}
        </TableBody>
      </Table>
    </Card>
  );
}

function TransfersCard({ data, loading }: { data: FdmCashData | undefined; loading: boolean }) {
  const period = data ? formatPeriod(data.records_period_start, data.records_period_end) : '';
  return (
    <Card className="overflow-hidden">
      <header className="flex items-center justify-between border-b border-hairline px-4 py-3">
        <h3 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
          <ArrowRightLeft className="size-4 text-accent-cyan" /> Cash transfers
          {period && <span className="text-[11.5px] font-normal text-fg-subtle">{period}</span>}
        </h3>
      </header>
      <Table>
        <TableHeader>
          <TableRow className="border-b border-hairline">
            <TableHead className="w-[9%] pl-4">Date</TableHead>
            <TableHead className="w-[8%]">Direction</TableHead>
            <TableHead className="w-[19%]">From</TableHead>
            <TableHead className="w-[19%]">To</TableHead>
            <TableHead className="w-[11%] text-end">Amount</TableHead>
            <TableHead className="w-[11%]">Method</TableHead>
            <TableHead className="w-[16%]">By</TableHead>
            <TableHead className="w-[7%] pr-4 text-end" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading && (
            <TableRow>
              <TableCell colSpan={8} className="py-3 pl-4">
                <Skeleton className="h-4 w-full" />
              </TableCell>
            </TableRow>
          )}
          {!loading && (data?.transfers ?? []).length === 0 && (
            <TableRow>
              <TableCell colSpan={8} className="py-8 text-center text-[12.5px] text-fg-muted">
                No transfers in this period.
              </TableCell>
            </TableRow>
          )}
          {!loading &&
            (data?.transfers ?? []).map((t) => (
              <TableRow key={t.id}>
                <TableCell className="py-2 pl-4 text-[12px] text-fg-muted nums-tabular">
                  {formatDate(t.date)}
                </TableCell>
                <TableCell>
                  <Badge variant={t.direction === 'in' ? 'success' : 'warning'} className="text-[10.5px]">
                    {t.direction === 'in' ? <ArrowDownToLine className="mr-1 inline size-3" /> : <ArrowUpFromLine className="mr-1 inline size-3" />}
                    {t.direction === 'in' ? 'In' : 'Out'}
                  </Badge>
                </TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">{t.from_pool}</TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">{t.to_pool}</TableCell>
                <TableCell
                  className={cn(
                    'text-end text-[13px] font-medium tabular-nums',
                    t.direction === 'in' ? 'text-success' : 'text-danger',
                  )}
                >
                  {t.direction === 'in' ? '+' : '-'}
                  {formatCurrency(t.amount)}
                </TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">
                  <span className="capitalize">{t.method.replace('_', ' ')}</span>
                </TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">{t.created_by}</TableCell>
                <TableCell className="pr-4 text-end">
                  <Link
                    to={`/cashflow/movements?focus=transfer:${t.id}`}
                    aria-label="View transfer on Transfers page"
                    title="View on Cash Movements"
                    className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-accent-cyan"
                  >
                    <ExternalLink className="size-3.5" />
                  </Link>
                </TableCell>
              </TableRow>
            ))}
        </TableBody>
      </Table>
    </Card>
  );
}

function StaffAdvancesCard({ data, loading }: { data: FdmCashData | undefined; loading: boolean }) {
  const period = data ? formatPeriod(data.records_period_start, data.records_period_end) : '';
  return (
    <Card className="overflow-hidden">
      <header className="flex items-center justify-between border-b border-hairline px-4 py-3">
        <h3 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
          <ArrowUpFromLine className="size-4 text-accent-amber" /> Staff advances
          {period && <span className="text-[11.5px] font-normal text-fg-subtle">{period}</span>}
        </h3>
      </header>
      <Table>
        <TableHeader>
          <TableRow className="border-b border-hairline">
            <TableHead className="w-[9%] pl-4">Date</TableHead>
            <TableHead className="w-[26%]">Staff member</TableHead>
            <TableHead className="w-[22%]">Pool</TableHead>
            <TableHead className="w-[11%] text-end">Amount</TableHead>
            <TableHead className="w-[25%]">Description</TableHead>
            <TableHead className="w-[7%] pr-4 text-end" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading && (
            <TableRow>
              <TableCell colSpan={6} className="py-3 pl-4">
                <Skeleton className="h-4 w-full" />
              </TableCell>
            </TableRow>
          )}
          {!loading && (data?.staff_advances ?? []).length === 0 && (
            <TableRow>
              <TableCell colSpan={6} className="py-8 text-center text-[12.5px] text-fg-muted">
                No staff advances in this period.
              </TableCell>
            </TableRow>
          )}
          {!loading &&
            (data?.staff_advances ?? []).map((a) => (
              <TableRow key={a.id}>
                <TableCell className="py-2 pl-4 text-[12px] text-fg-muted nums-tabular">
                  {formatDate(a.date)}
                </TableCell>
                <TableCell className="text-[13px] text-fg">{a.staff_name}</TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">{a.pool}</TableCell>
                <TableCell className="text-end text-[13px] font-medium tabular-nums text-accent-amber">
                  {formatCurrency(a.amount)}
                </TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">
                  <span className="line-clamp-1">{a.description ?? '—'}</span>
                </TableCell>
                <TableCell className="pr-4 text-end">
                  <Link
                    to={`/cashflow/movements?wallet=staff:${a.user_id}`}
                    aria-label="View on Staff Advances page"
                    title="View on Cash Movements"
                    className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-accent-cyan"
                  >
                    <ExternalLink className="size-3.5" />
                  </Link>
                </TableCell>
              </TableRow>
            ))}
        </TableBody>
      </Table>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Helpers.
// ---------------------------------------------------------------------------

function formatDate(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatPeriod(from: string, to: string): string {
  if (!from || !to) return '';
  return `${formatDate(from)} — ${formatDate(to)}`;
}

