import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  Cell,
  CartesianGrid,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowRightLeft,
  ArrowUpFromLine,
  Banknote,
  Building2,
  Calendar,
  CalendarClock,
  Check,
  CircleDollarSign,
  ClipboardList,
  Clock,
  Coins,
  FileX2,
  Flag,
  HandCoins,
  Landmark,
  Loader2,
  Paperclip,
  PieChart as PieChartIcon,
  Receipt,
  Scale,
  ShoppingBag,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  approveExpense,
  fetchCashFlowDashboardWidgets,
  fetchCashFlowSnapshot,
  rejectExpense,
  runCashFlowReconciliation,
  type CashFlowDashboardSnapshot,
  type CashFlowDailyPoint,
  type CashFlowPool,
  type CategoryBreakdownPoint,
  type FlaggedEntryRow,
  type PendingActions,
  type PendingExpenseListItem,
  type RecentEntryRow,
  type ReconciliationResult,
  type StaffAdvanceOutstanding,
  type StaffExpenseRow,
  type VendorBalance,
  type VendorDueSoon,
} from '@/lib/cashflow-api';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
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

/**
 * Cash Flow Dashboard — wraps the slim snapshot endpoint
 * (`GET /api/cashflow/dashboard/snapshot`) which returns:
 *   - summary: opening / inflows / outflows / net / closing
 *   - pools: per-pool cached balances
 *   - daily_trend: per-day inflows + outflows (current period)
 *   - vendors: total outstanding + top vendors
 *
 * Mirrors the FDM page's permission/skeleton/error patterns; the snapshot
 * endpoint is account-wide (no branch filter), so there's no header picker
 * here — that lives on the FDM tab. Permission gate matches the backend
 * route's `permission:cashflow_dashboard` middleware.
 */
export default function CashFlowDashboardPage() {
  const { has } = usePermissions();
  const canView = has('cashflow_dashboard') || has('cashflow_manage');

  const snapshot = useQuery({
    queryKey: ['cashflow', 'dashboard-snapshot'] as const,
    queryFn: ({ signal }) => fetchCashFlowSnapshot(signal),
    enabled: canView,
  });

  const widgets = useQuery({
    queryKey: ['cashflow', 'dashboard-widgets'] as const,
    queryFn: ({ signal }) => fetchCashFlowDashboardWidgets(signal),
    enabled: canView,
  });

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Cash Flow Dashboard</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to view this page.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1500px] space-y-4 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Cash Flow Dashboard</h1>
        {snapshot.data?.summary.opening_date && (
          <span className="text-[12px] text-fg-subtle">
            Period from {formatDate(snapshot.data.summary.opening_date)}
          </span>
        )}
      </div>

      <QuickActionsRow />

      <StatusTilesRow data={widgets.data?.pending_actions} loading={widgets.isLoading} />

      {snapshot.error && (
        <ErrorBox>
          Couldn't load dashboard: {(snapshot.error as Error).message}
        </ErrorBox>
      )}

      <ClosingBalanceCard data={snapshot.data} loading={snapshot.isLoading} />
      <KpiRow data={snapshot.data} loading={snapshot.isLoading} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[2fr_1fr]">
        <TrendCard data={snapshot.data} loading={snapshot.isLoading} />
        <CategoryDonutCard
          items={widgets.data?.category_breakdown ?? []}
          loading={widgets.isLoading}
        />
      </div>

      <PendingApprovalCard
        items={widgets.data?.pending_expenses ?? []}
        loading={widgets.isLoading}
        error={widgets.error as Error | null}
      />

      <PoolsCard data={snapshot.data} loading={snapshot.isLoading} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <VendorsCard data={snapshot.data} loading={snapshot.isLoading} />
        <UpcomingVendorPaymentsCard
          items={widgets.data?.vendor_due_soon ?? []}
          loading={widgets.isLoading}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <StaffAdvancesOutstandingCard
          items={widgets.data?.staff_advances ?? []}
          loading={widgets.isLoading}
        />
        <RecentStaffExpensesCard
          items={widgets.data?.staff_expenses ?? []}
          loading={widgets.isLoading}
        />
      </div>

      <FlaggedEntriesCard
        items={widgets.data?.flagged_entries ?? []}
        loading={widgets.isLoading}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[2fr_1fr]">
        <RecentEntriesCard
          items={widgets.data?.recent_entries ?? []}
          loading={widgets.isLoading}
        />
        <ReconciliationCard />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Quick action buttons. Each links to the relevant cashflow sub-route;
// each button is hidden if the operator lacks the corresponding create
// permission, mirroring how those routes themselves gate their forms.
// ---------------------------------------------------------------------------

function QuickActionsRow() {
  const { has } = usePermissions();
  const actions: Array<{
    label: string;
    to: string;
    icon: typeof Receipt;
    permission: string;
    tone: KpiTone;
  }> = [
    { label: 'Expense', to: '/cashflow/expenses?action=create', icon: Receipt, permission: 'cashflow_expense_create', tone: 'danger' },
    { label: 'Transfer', to: '/cashflow/transfers?action=create', icon: ArrowRightLeft, permission: 'cashflow_transfer_create', tone: 'success' },
    { label: 'Vendor Purchase', to: '/cashflow/vendors?action=create', icon: ShoppingBag, permission: 'cashflow_vendor_transaction', tone: 'warning' },
    { label: 'Advance', to: '/cashflow/staff?action=create', icon: HandCoins, permission: 'cashflow_staff_advance', tone: 'accent' },
  ];

  const visible = actions.filter((a) => has(a.permission) || has('cashflow_manage'));
  if (visible.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {visible.map((a) => (
        <Link
          key={a.label}
          to={a.to}
          className={cn(
            'inline-flex h-9 items-center gap-2 rounded-full px-3.5 text-[13px] font-medium ring-1 ring-inset transition-colors',
            quickActionToneClasses(a.tone),
          )}
        >
          <a.icon className="size-3.5" />
          {a.label}
        </Link>
      ))}
    </div>
  );
}

function quickActionToneClasses(tone: KpiTone): string {
  if (tone === 'success') return 'bg-success/10 text-success ring-success/30 hover:bg-success/15';
  if (tone === 'warning') return 'bg-accent-amber/10 text-accent-amber ring-accent-amber/30 hover:bg-accent-amber/15';
  if (tone === 'danger') return 'bg-danger/10 text-danger ring-danger/30 hover:bg-danger/15';
  if (tone === 'accent') return 'bg-accent-cyan/10 text-accent-cyan ring-accent-cyan/30 hover:bg-accent-cyan/15';
  return 'bg-brand-blue-soft text-brand-blue ring-brand-blue/30 hover:bg-brand-blue-soft/80';
}

// ---------------------------------------------------------------------------
// Six accountant-action tiles: Pending / Flagged / No Receipts / Today /
// This Month / Advances Owed. Field names mirror the backend
// (DashboardService::getPendingActions) so adding a tile means adding it
// to the array below.
// ---------------------------------------------------------------------------

function StatusTilesRow({
  data,
  loading,
}: {
  data: PendingActions | undefined;
  loading: boolean;
}) {
  if (loading || !data) {
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <Card key={i} className="p-3">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="mt-2 h-6 w-16" />
          </Card>
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      <StatusTile tone="warning" icon={AlertTriangle} label="Pending" value={String(data.pending_expenses)} />
      <StatusTile tone="danger" icon={AlertTriangle} label="Flagged" value={String(data.flagged_entries)} />
      <StatusTile tone="info" icon={FileX2} label="No Receipts" value={String(data.no_receipt_count)} />
      <StatusTile tone="success" icon={Calendar} label="Today" value={formatCurrency(data.today_total)} />
      <StatusTile tone="accent" icon={TrendingUp} label="This Month" value={formatCurrency(data.mtd_total)} />
      <StatusTile tone="info" icon={CircleDollarSign} label="Advances Owed" value={formatCurrency(data.advances_outstanding)} />
    </div>
  );
}

function StatusTile({
  tone,
  icon: Icon,
  label,
  value,
}: {
  tone: KpiTone;
  icon: typeof Coins;
  label: string;
  value: string;
}) {
  const bg =
    tone === 'success'
      ? 'bg-success/10'
      : tone === 'warning'
        ? 'bg-accent-amber/10'
        : tone === 'danger'
          ? 'bg-danger/10'
          : tone === 'accent'
            ? 'bg-accent-cyan/10'
            : 'bg-brand-blue-soft/60';
  const valueColor =
    tone === 'success'
      ? 'text-success'
      : tone === 'warning'
        ? 'text-accent-amber'
        : tone === 'danger'
          ? 'text-danger'
          : tone === 'accent'
            ? 'text-accent-cyan'
            : 'text-brand-blue';
  return (
    <Card className={cn('px-3 py-2.5', bg)}>
      <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
        <Icon className="size-3" />
        {label}
      </div>
      <div className={cn('mt-0.5 text-[20px] font-semibold tabular-nums', valueColor)}>{value}</div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Pending Approval table — server-side getPendingExpensesList (top 15).
// Approve/Reject actions invalidate both the widgets query (so tile counts
// + the list update) and the snapshot query (so the inflows/outflows totals
// reflect the newly-approved expense).
// ---------------------------------------------------------------------------

function PendingApprovalCard({
  items,
  loading,
  error,
}: {
  items: PendingExpenseListItem[];
  loading: boolean;
  error: Error | null;
}) {
  const { has } = usePermissions();
  const canApprove = has('cashflow_expense_approve') || has('cashflow_manage');
  const qc = useQueryClient();
  const [busyId, setBusyId] = useState<number | null>(null);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['cashflow', 'dashboard-widgets'] });
    qc.invalidateQueries({ queryKey: ['cashflow', 'dashboard-snapshot'] });
  };

  const approve = useMutation({
    mutationFn: (id: number) => approveExpense(id),
    onMutate: (id) => setBusyId(id),
    onSuccess: () => {
      toast.success('Expense approved.');
      invalidate();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : (e as Error).message),
    onSettled: () => setBusyId(null),
  });

  const reject = useMutation({
    mutationFn: (vars: { id: number; reason: string }) => rejectExpense(vars.id, vars.reason),
    onMutate: (vars) => setBusyId(vars.id),
    onSuccess: () => {
      toast.success('Expense rejected.');
      invalidate();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : (e as Error).message),
    onSettled: () => setBusyId(null),
  });

  const onReject = (id: number) => {
    const reason = window.prompt('Reason for rejection?');
    if (reason && reason.trim()) reject.mutate({ id, reason: reason.trim() });
  };

  return (
    <Card className="overflow-hidden">
      <header className="flex flex-wrap items-center gap-3 border-b border-hairline px-4 py-3">
        <h3 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
          <AlertTriangle className="size-4 text-accent-amber" /> Pending Approval
        </h3>
        {!loading && items.length > 0 && (
          <span className="ml-auto text-[12px] text-fg-muted">
            {items.length} item{items.length === 1 ? '' : 's'} awaiting review
          </span>
        )}
      </header>
      {error && (
        <div className="border-b border-hairline px-4 py-2">
          <ErrorBox>Couldn't load pending approvals: {error.message}</ErrorBox>
        </div>
      )}
      <Table>
        <TableHeader>
          <TableRow className="border-b border-hairline">
            <TableHead className="w-[10%] pl-4">Date</TableHead>
            <TableHead className="w-[34%]">Description</TableHead>
            <TableHead className="w-[15%]">Category</TableHead>
            <TableHead className="w-[12%] text-end">Amount</TableHead>
            <TableHead className="w-[14%]">By</TableHead>
            <TableHead className="w-[6%] text-center">Attach</TableHead>
            <TableHead className="w-[9%] text-end pr-4">Actions</TableHead>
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
          {!loading && items.length === 0 && (
            <TableRow>
              <TableCell colSpan={7} className="py-8 text-center text-[12.5px] text-fg-muted">
                Nothing waiting for approval. Nice.
              </TableCell>
            </TableRow>
          )}
          {!loading &&
            items.map((e) => {
              const isBusy = busyId === e.id;
              return (
                <TableRow key={e.id}>
                  <TableCell className="py-2 pl-4 text-[12px] text-fg-muted nums-tabular">
                    {formatDate(e.expense_date)}
                  </TableCell>
                  <TableCell className="text-[13px] text-fg">
                    <span className="line-clamp-1">{e.description ?? '—'}</span>
                  </TableCell>
                  <TableCell className="text-[12.5px] text-fg-muted">
                    {e.category?.name ?? '—'}
                  </TableCell>
                  <TableCell className="text-end text-[13px] font-medium tabular-nums text-fg">
                    {formatCurrency(Number(e.amount))}
                  </TableCell>
                  <TableCell className="text-[12.5px] text-fg-muted">
                    {e.creator?.name ?? '—'}
                  </TableCell>
                  <TableCell className="text-center">
                    {e.attachment_url ? (
                      <a
                        href={e.attachment_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle hover:bg-surface hover:text-fg"
                        aria-label="Open attachment"
                        title="Open attachment"
                      >
                        <Paperclip className="size-3.5" />
                      </a>
                    ) : (
                      <span className="text-[11px] text-fg-subtle">—</span>
                    )}
                  </TableCell>
                  <TableCell className="pr-4 text-end">
                    {canApprove ? (
                      <div className="inline-flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => approve.mutate(e.id)}
                          disabled={isBusy}
                          aria-label="Approve"
                          title="Approve"
                          className="!h-7 !px-2"
                        >
                          {isBusy && approve.isPending ? (
                            <Loader2 className="size-3 animate-spin" />
                          ) : (
                            <Check className="size-3.5 text-success" />
                          )}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => onReject(e.id)}
                          disabled={isBusy}
                          aria-label="Reject"
                          title="Reject"
                          className="!h-7 !px-2"
                        >
                          {isBusy && reject.isPending ? (
                            <Loader2 className="size-3 animate-spin" />
                          ) : (
                            <X className="size-3.5 text-danger" />
                          )}
                        </Button>
                      </div>
                    ) : (
                      <span className="text-[11px] text-fg-subtle">—</span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
        </TableBody>
      </Table>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Hero — closing balance.
// ---------------------------------------------------------------------------

function ClosingBalanceCard({
  data,
  loading,
}: {
  data: CashFlowDashboardSnapshot | undefined;
  loading: boolean;
}) {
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
        Closing balance
      </div>
      <div className="mt-1 text-[36px] font-bold tabular-nums text-fg">
        {formatCurrency(data.summary.closing_balance)}
      </div>
      <div className="mt-1 inline-flex items-center gap-1.5 text-[11.5px] text-fg-muted">
        <span className="inline-block size-1.5 animate-pulse rounded-full bg-success" aria-hidden />
        Live across all pools
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Four KPI tiles for opening balance, inflows, outflows, net.
// ---------------------------------------------------------------------------

function KpiRow({
  data,
  loading,
}: {
  data: CashFlowDashboardSnapshot | undefined;
  loading: boolean;
}) {
  if (loading || !data) {
    return (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Card key={i} className="p-3">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="mt-2 h-6 w-28" />
            <Skeleton className="mt-1 h-3 w-16" />
          </Card>
        ))}
      </div>
    );
  }

  const { summary } = data;
  const netTone: KpiTone = summary.net >= 0 ? 'success' : 'danger';

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <KpiTile
        tone="info"
        icon={Wallet}
        label="Opening balance"
        value={formatCurrency(summary.opening_balance)}
        sub={summary.opening_date ? `as of ${formatDate(summary.opening_date)}` : undefined}
      />
      <KpiTile
        tone="success"
        icon={ArrowDownToLine}
        label="Inflows"
        value={formatCurrency(summary.inflows)}
      />
      <KpiTile
        tone="danger"
        icon={ArrowUpFromLine}
        label="Outflows"
        value={formatCurrency(summary.outflows)}
      />
      <KpiTile
        tone={netTone}
        icon={Scale}
        label="Net change"
        value={formatCurrency(summary.net)}
      />
    </div>
  );
}

type KpiTone = 'info' | 'success' | 'warning' | 'danger' | 'accent';

function KpiTile({
  tone,
  icon: Icon,
  label,
  value,
  sub,
}: {
  tone: KpiTone;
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

// ---------------------------------------------------------------------------
// Daily trend area chart.
// ---------------------------------------------------------------------------

function TrendCard({
  data,
  loading,
}: {
  data: CashFlowDashboardSnapshot | undefined;
  loading: boolean;
}) {
  const points = data?.daily_trend ?? [];
  const chartData = useMemo(
    () =>
      points.map((p: CashFlowDailyPoint) => ({
        date: p.date,
        label: shortDate(p.date),
        inflows: p.inflows,
        outflows: p.outflows,
      })),
    [points],
  );

  return (
    <Card className="overflow-hidden">
      <header className="border-b border-hairline px-4 py-3">
        <h3 className="text-[14px] font-semibold text-fg">Daily inflows vs outflows</h3>
        <p className="mt-0.5 text-[11.5px] text-fg-subtle">
          Across all branches and pools for the current period.
        </p>
      </header>
      <div className="p-3">
        {loading ? (
          <Skeleton className="h-[260px] w-full" />
        ) : chartData.length === 0 ? (
          <div className="flex h-[260px] items-center justify-center text-[12.5px] text-fg-muted">
            No movement in this period.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={260}>
            <AreaChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="cf-in" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="hsl(var(--success))" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="hsl(var(--success))" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="cf-out" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="hsl(var(--danger))" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="hsl(var(--danger))" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="hsl(var(--hairline))" strokeDasharray="2 4" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: 'hsl(var(--fg-subtle))' }}
                axisLine={false}
                tickLine={false}
                interval="preserveStartEnd"
                minTickGap={24}
              />
              <YAxis
                tick={{ fontSize: 11, fill: 'hsl(var(--fg-subtle))' }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v) => formatCompact(Number(v))}
                width={56}
              />
              <Tooltip
                contentStyle={{
                  background: 'hsl(var(--elevated))',
                  border: '1px solid hsl(var(--hairline))',
                  borderRadius: 8,
                  fontSize: 12,
                }}
                formatter={(value: number, name) => [formatCurrency(value), name === 'inflows' ? 'Inflows' : 'Outflows']}
                labelFormatter={(_, payload) => {
                  const date = payload?.[0]?.payload?.date as string | undefined;
                  return date ? formatDate(date) : '';
                }}
              />
              <Area
                type="monotone"
                dataKey="inflows"
                stroke="hsl(var(--success))"
                strokeWidth={2}
                fill="url(#cf-in)"
              />
              <Area
                type="monotone"
                dataKey="outflows"
                stroke="hsl(var(--danger))"
                strokeWidth={2}
                fill="url(#cf-out)"
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Pools breakdown.
// ---------------------------------------------------------------------------

function PoolsCard({
  data,
  loading,
}: {
  data: CashFlowDashboardSnapshot | undefined;
  loading: boolean;
}) {
  const pools = data?.pools ?? [];

  return (
    <Card className="overflow-hidden">
      <header className="flex items-center justify-between border-b border-hairline px-4 py-3">
        <h3 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
          <Banknote className="size-4 text-brand-blue" /> Pools
        </h3>
        {!loading && pools.length > 0 && (
          <span className="text-[11.5px] text-fg-subtle">{pools.length} active</span>
        )}
      </header>
      <ul className="divide-y divide-hairline">
        {loading && (
          <li className="px-4 py-3">
            <Skeleton className="h-4 w-full" />
          </li>
        )}
        {!loading && pools.length === 0 && (
          <li className="px-4 py-8 text-center text-[12.5px] text-fg-muted">
            No pools configured.
          </li>
        )}
        {!loading &&
          pools.map((p: CashFlowPool) => (
            <li key={p.id} className="flex items-center gap-3 px-4 py-2.5">
              <PoolIcon type={p.type} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium text-fg">{p.name}</div>
                <div className="text-[11px] text-fg-subtle">{poolTypeLabel(p.type)}</div>
              </div>
              <div className="text-end text-[13px] font-semibold tabular-nums text-fg">
                {formatCurrency(p.cached_balance)}
              </div>
            </li>
          ))}
      </ul>
    </Card>
  );
}

function PoolIcon({ type }: { type: CashFlowPool['type'] }) {
  const Icon = type === 'bank_account' ? Landmark : type === 'branch_cash' ? Building2 : Coins;
  const bg =
    type === 'bank_account'
      ? 'bg-brand-blue-soft text-brand-blue'
      : type === 'branch_cash'
        ? 'bg-success/10 text-success'
        : 'bg-surface text-fg-subtle';
  return (
    <span className={cn('inline-flex size-7 shrink-0 items-center justify-center rounded-md', bg)}>
      <Icon className="size-3.5" />
    </span>
  );
}

function poolTypeLabel(type: CashFlowPool['type']): string {
  if (type === 'branch_cash') return 'Branch cash';
  if (type === 'bank_account') return 'Bank account';
  return type;
}

// ---------------------------------------------------------------------------
// Vendors snapshot.
// ---------------------------------------------------------------------------

function VendorsCard({
  data,
  loading,
}: {
  data: CashFlowDashboardSnapshot | undefined;
  loading: boolean;
}) {
  const vendors = data?.vendors;

  return (
    <Card className="overflow-hidden">
      <header className="flex flex-wrap items-center gap-3 border-b border-hairline px-4 py-3">
        <h3 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
          <Users className="size-4 text-accent-cyan" /> Vendors outstanding
        </h3>
        {!loading && vendors && (
          <span className="ml-auto text-[12px] text-fg-muted nums-tabular">
            <span className="font-semibold text-fg">{formatCurrency(vendors.total_outstanding)}</span>{' '}
            across {vendors.count_outstanding}{' '}
            vendor{vendors.count_outstanding === 1 ? '' : 's'}
          </span>
        )}
      </header>
      <Table>
        <TableHeader>
          <TableRow className="border-b border-hairline">
            <TableHead className="w-[60%] pl-4">Vendor</TableHead>
            <TableHead className="w-[20%]">Payment terms</TableHead>
            <TableHead className="w-[20%] text-end pr-4">Outstanding</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading && (
            <TableRow>
              <TableCell colSpan={3} className="py-3 pl-4">
                <Skeleton className="h-4 w-full" />
              </TableCell>
            </TableRow>
          )}
          {!loading && (vendors?.top ?? []).length === 0 && (
            <TableRow>
              <TableCell colSpan={3} className="py-8 text-center text-[12.5px] text-fg-muted">
                No outstanding vendor balances.
              </TableCell>
            </TableRow>
          )}
          {!loading &&
            (vendors?.top ?? []).map((v: VendorBalance) => (
              <TableRow key={v.id}>
                <TableCell className="py-2 pl-4 text-[13px] text-fg">{v.name}</TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">
                  {v.payment_terms ?? '—'}
                </TableCell>
                <TableCell className="text-end pr-4 text-[13px] font-semibold tabular-nums text-fg">
                  {formatCurrency(v.balance)}
                </TableCell>
              </TableRow>
            ))}
        </TableBody>
      </Table>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Category breakdown donut.
// ---------------------------------------------------------------------------

const CATEGORY_COLORS = [
  'hsl(var(--brand-blue))',
  'hsl(var(--success))',
  'hsl(var(--accent-amber))',
  'hsl(var(--danger))',
  'hsl(var(--accent-cyan))',
  '#8b5cf6',
  '#ec4899',
  '#14b8a6',
  '#f97316',
  '#94a3b8',
];

function CategoryDonutCard({
  items,
  loading,
}: {
  items: CategoryBreakdownPoint[];
  loading: boolean;
}) {
  const data = useMemo(
    () =>
      items.map((p, i) => ({
        name: p.category,
        value: Number(p.total) || 0,
        count: p.count,
        color: CATEGORY_COLORS[i % CATEGORY_COLORS.length],
      })),
    [items],
  );
  const total = useMemo(() => data.reduce((s, d) => s + d.value, 0), [data]);

  return (
    <Card className="overflow-hidden">
      <header className="border-b border-hairline px-4 py-3">
        <h3 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
          <PieChartIcon className="size-4 text-brand-blue" /> By Category
        </h3>
      </header>
      <div className="p-3">
        {loading ? (
          <Skeleton className="h-[260px] w-full" />
        ) : data.length === 0 ? (
          <div className="flex h-[260px] items-center justify-center text-[12.5px] text-fg-muted">
            No expenses in this period.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={260}>
            <PieChart>
              <Pie
                data={data}
                dataKey="value"
                nameKey="name"
                innerRadius={55}
                outerRadius={90}
                paddingAngle={2}
                stroke="hsl(var(--card))"
                strokeWidth={2}
              >
                {data.map((d) => (
                  <Cell key={d.name} fill={d.color} />
                ))}
              </Pie>
              <Tooltip
                contentStyle={{
                  background: 'hsl(var(--elevated))',
                  border: '1px solid hsl(var(--hairline))',
                  borderRadius: 8,
                  fontSize: 12,
                }}
                formatter={(value: number, name) => {
                  const pct = total > 0 ? `${((value / total) * 100).toFixed(1)}%` : '';
                  return [`${formatCurrency(value)} (${pct})`, name as string];
                }}
              />
              <Legend
                wrapperStyle={{ fontSize: 11 }}
                formatter={(value: string) => (
                  <span className="text-fg-muted">{value}</span>
                )}
              />
            </PieChart>
          </ResponsiveContainer>
        )}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Upcoming Vendor Payments Due — overdue + within 7 days.
// ---------------------------------------------------------------------------

function UpcomingVendorPaymentsCard({
  items,
  loading,
}: {
  items: VendorDueSoon[];
  loading: boolean;
}) {
  return (
    <Card className="overflow-hidden">
      <header className="flex items-center justify-between border-b border-hairline px-4 py-3">
        <h3 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
          <CalendarClock className="size-4 text-accent-amber" /> Upcoming Vendor Payments Due
        </h3>
        {!loading && items.length > 0 && (
          <span className="text-[11.5px] text-fg-subtle">{items.length} flagged</span>
        )}
      </header>
      <Table>
        <TableHeader>
          <TableRow className="border-b border-hairline">
            <TableHead className="w-[36%] pl-4">Vendor</TableHead>
            <TableHead className="w-[16%] text-end">Balance</TableHead>
            <TableHead className="w-[12%]">Terms</TableHead>
            <TableHead className="w-[14%]">Due</TableHead>
            <TableHead className="w-[22%] text-end pr-4">Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading && (
            <TableRow>
              <TableCell colSpan={5} className="py-3 pl-4">
                <Skeleton className="h-4 w-full" />
              </TableCell>
            </TableRow>
          )}
          {!loading && items.length === 0 && (
            <TableRow>
              <TableCell colSpan={5} className="py-8 text-center text-[12.5px] text-fg-muted">
                No vendors due in the next 7 days.
              </TableCell>
            </TableRow>
          )}
          {!loading &&
            items.map((v) => (
              <TableRow key={v.id}>
                <TableCell className="py-2 pl-4 text-[13px] text-fg">{v.name}</TableCell>
                <TableCell className="text-end text-[13px] font-medium tabular-nums text-fg">
                  {formatCurrency(v.balance)}
                </TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">{v.payment_terms}</TableCell>
                <TableCell className="text-[12.5px] text-fg-muted nums-tabular">
                  {formatDate(v.due_date)}
                </TableCell>
                <TableCell className="pr-4 text-end">
                  <DueBadge days={v.days_until_due} overdue={v.is_overdue} />
                </TableCell>
              </TableRow>
            ))}
        </TableBody>
      </Table>
    </Card>
  );
}

function DueBadge({ days, overdue }: { days: number; overdue: boolean }) {
  if (overdue) {
    const abs = Math.abs(days);
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-danger px-1.5 py-0.5 text-[11px] font-medium text-white">
        Overdue {abs}d
      </span>
    );
  }
  const tone =
    days === 0
      ? 'bg-accent-amber text-white'
      : days <= 3
        ? 'bg-accent-amber/20 text-accent-amber'
        : 'bg-success/15 text-success';
  return (
    <span className={cn('inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium', tone)}>
      {days === 0 ? 'Today' : `${days}d`}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Staff Advances Outstanding.
// ---------------------------------------------------------------------------

function StaffAdvancesOutstandingCard({
  items,
  loading,
}: {
  items: StaffAdvanceOutstanding[];
  loading: boolean;
}) {
  return (
    <Card className="overflow-hidden">
      <header className="flex items-center justify-between border-b border-hairline px-4 py-3">
        <h3 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
          <HandCoins className="size-4 text-accent-cyan" /> Staff Advances Outstanding
        </h3>
        {!loading && items.length > 0 && (
          <span className="text-[11.5px] text-fg-subtle">{items.length} staff</span>
        )}
      </header>
      <Table>
        <TableHeader>
          <TableRow className="border-b border-hairline">
            <TableHead className="w-[44%] pl-4">Staff</TableHead>
            <TableHead className="w-[24%] text-end">Outstanding</TableHead>
            <TableHead className="w-[14%] text-end">Days</TableHead>
            <TableHead className="w-[18%] text-end pr-4">Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading && (
            <TableRow>
              <TableCell colSpan={4} className="py-3 pl-4">
                <Skeleton className="h-4 w-full" />
              </TableCell>
            </TableRow>
          )}
          {!loading && items.length === 0 && (
            <TableRow>
              <TableCell colSpan={4} className="py-8 text-center text-[12.5px] text-fg-muted">
                No outstanding staff advances.
              </TableCell>
            </TableRow>
          )}
          {!loading &&
            items.map((s) => (
              <TableRow key={s.user_id}>
                <TableCell className="py-2 pl-4 text-[13px] text-fg">{s.name}</TableCell>
                <TableCell className="text-end text-[13px] font-medium tabular-nums text-fg">
                  {formatCurrency(s.outstanding)}
                </TableCell>
                <TableCell className="text-end text-[12.5px] text-fg-muted nums-tabular">
                  {s.days_since_last}
                </TableCell>
                <TableCell className="pr-4 text-end">
                  <AgingBadge aging={s.aging} days={s.days_since_last} />
                </TableCell>
              </TableRow>
            ))}
        </TableBody>
      </Table>
    </Card>
  );
}

function AgingBadge({ aging, days }: { aging: 'green' | 'amber' | 'red'; days: number }) {
  const tone =
    aging === 'red'
      ? 'bg-danger text-white'
      : aging === 'amber'
        ? 'bg-accent-amber/20 text-accent-amber'
        : 'bg-accent-cyan/15 text-accent-cyan';
  return (
    <span className={cn('inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium', tone)}>
      {days}d
    </span>
  );
}

// ---------------------------------------------------------------------------
// Recent Staff Expenses.
// ---------------------------------------------------------------------------

function RecentStaffExpensesCard({
  items,
  loading,
}: {
  items: StaffExpenseRow[];
  loading: boolean;
}) {
  return (
    <Card className="overflow-hidden">
      <header className="border-b border-hairline px-4 py-3">
        <h3 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
          <Receipt className="size-4 text-fg-subtle" /> Recent Staff Expenses
          <span className="text-[11.5px] font-normal text-fg-subtle">(Top 10)</span>
        </h3>
      </header>
      <Table>
        <TableHeader>
          <TableRow className="border-b border-hairline">
            <TableHead className="w-[14%] pl-4">Date</TableHead>
            <TableHead className="w-[20%]">Staff</TableHead>
            <TableHead className="w-[34%]">Description</TableHead>
            <TableHead className="w-[16%] text-end">Amount</TableHead>
            <TableHead className="w-[16%] text-end pr-4">Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading && (
            <TableRow>
              <TableCell colSpan={5} className="py-3 pl-4">
                <Skeleton className="h-4 w-full" />
              </TableCell>
            </TableRow>
          )}
          {!loading && items.length === 0 && (
            <TableRow>
              <TableCell colSpan={5} className="py-8 text-center text-[12.5px] text-fg-muted">
                No staff expenses recorded.
              </TableCell>
            </TableRow>
          )}
          {!loading &&
            items.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="py-2 pl-4 text-[12px] text-fg-muted nums-tabular">
                  {formatDate(e.expense_date)}
                </TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">
                  {e.staff?.name ?? '—'}
                </TableCell>
                <TableCell className="text-[13px] text-fg">
                  <span className="line-clamp-1">{e.description ?? '—'}</span>
                </TableCell>
                <TableCell className="text-end text-[13px] font-medium tabular-nums text-fg">
                  {formatCurrency(Number(e.amount))}
                </TableCell>
                <TableCell className="pr-4 text-end">
                  <ExpenseStatusBadge status={e.status} />
                </TableCell>
              </TableRow>
            ))}
        </TableBody>
      </Table>
    </Card>
  );
}

function ExpenseStatusBadge({ status }: { status: 'pending' | 'approved' | 'rejected' }) {
  const tone =
    status === 'approved'
      ? 'bg-accent-cyan/15 text-accent-cyan'
      : status === 'rejected'
        ? 'bg-danger/15 text-danger'
        : 'bg-accent-amber/20 text-accent-amber';
  return (
    <span className={cn('inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium capitalize', tone)}>
      {status}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Flagged Entries.
// ---------------------------------------------------------------------------

function FlaggedEntriesCard({
  items,
  loading,
}: {
  items: FlaggedEntryRow[];
  loading: boolean;
}) {
  return (
    <Card className="overflow-hidden border-l-4 border-l-accent-amber">
      <header className="border-b border-hairline px-4 py-3">
        <h3 className="flex items-center gap-2 text-[14px] font-semibold text-accent-amber">
          <Flag className="size-4" /> Flagged Entries
        </h3>
      </header>
      <Table>
        <TableHeader>
          <TableRow className="border-b border-hairline">
            <TableHead className="w-[12%] pl-4">Date</TableHead>
            <TableHead className="w-[36%]">Description</TableHead>
            <TableHead className="w-[15%] text-end">Amount</TableHead>
            <TableHead className="w-[37%] pr-4">Flag reason</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading && (
            <TableRow>
              <TableCell colSpan={4} className="py-3 pl-4">
                <Skeleton className="h-4 w-full" />
              </TableCell>
            </TableRow>
          )}
          {!loading && items.length === 0 && (
            <TableRow>
              <TableCell colSpan={4} className="py-8 text-center text-[12.5px] text-fg-muted">
                No flagged entries.
              </TableCell>
            </TableRow>
          )}
          {!loading &&
            items.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="py-2 pl-4 text-[12px] text-fg-muted nums-tabular">
                  {formatDate(e.expense_date)}
                </TableCell>
                <TableCell className="text-[13px] text-fg">{e.description ?? '—'}</TableCell>
                <TableCell className="text-end text-[13px] font-medium tabular-nums text-accent-amber">
                  {formatCurrency(Number(e.amount))}
                </TableCell>
                <TableCell className="pr-4 text-[12.5px] text-fg-muted">
                  {e.flag_reason ?? '—'}
                </TableCell>
              </TableRow>
            ))}
        </TableBody>
      </Table>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Recent Entries.
// ---------------------------------------------------------------------------

function RecentEntriesCard({
  items,
  loading,
}: {
  items: RecentEntryRow[];
  loading: boolean;
}) {
  return (
    <Card className="overflow-hidden">
      <header className="border-b border-hairline px-4 py-3">
        <h3 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
          <Clock className="size-4 text-fg-subtle" /> Recent Entries
        </h3>
      </header>
      <Table>
        <TableHeader>
          <TableRow className="border-b border-hairline">
            <TableHead className="w-[14%] pl-4">Date</TableHead>
            <TableHead className="w-[22%]">Category</TableHead>
            <TableHead className="w-[16%] text-end">Amount</TableHead>
            <TableHead className="w-[26%]">Pool</TableHead>
            <TableHead className="w-[22%] pr-4">By</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading && (
            <TableRow>
              <TableCell colSpan={5} className="py-3 pl-4">
                <Skeleton className="h-4 w-full" />
              </TableCell>
            </TableRow>
          )}
          {!loading && items.length === 0 && (
            <TableRow>
              <TableCell colSpan={5} className="py-8 text-center text-[12.5px] text-fg-muted">
                No recent entries.
              </TableCell>
            </TableRow>
          )}
          {!loading &&
            items.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="py-2 pl-4 text-[12px] text-fg-muted nums-tabular">
                  {formatDate(e.expense_date)}
                </TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">
                  {e.category?.name ?? '—'}
                </TableCell>
                <TableCell className="text-end text-[13px] font-medium tabular-nums text-fg">
                  {formatCurrency(Number(e.amount))}
                </TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">
                  {e.pool?.name ?? '—'}
                </TableCell>
                <TableCell className="pr-4 text-[12.5px] text-fg-muted">
                  {e.creator?.name ?? '—'}
                </TableCell>
              </TableRow>
            ))}
        </TableBody>
      </Table>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Reconciliation widget — admin-only. On click, GETs the reconciliation
// endpoint and renders the cached vs calculated totals + discrepancy.
// ---------------------------------------------------------------------------

function ReconciliationCard() {
  const { has } = usePermissions();
  const canRun = has('cashflow_settings');
  const [result, setResult] = useState<ReconciliationResult | null>(null);

  const run = useMutation({
    mutationFn: () => runCashFlowReconciliation(),
    onSuccess: (data) => {
      setResult(data);
      toast.success('Reconciliation complete.');
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : (e as Error).message),
  });

  if (!canRun) return null;

  const discrepancy = result
    ? Number(result.discrepancy ?? result.cached_total - result.calculated_total)
    : null;
  const inSync = discrepancy != null && Math.abs(discrepancy) < 0.01;

  return (
    <Card className="p-4">
      <header className="mb-2 flex items-center gap-2">
        <h3 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
          <Scale className="size-4 text-fg-subtle" /> Reconciliation
        </h3>
      </header>
      <p className="text-[12px] text-fg-muted">
        Compare cached pool balances against calculated totals.
      </p>
      <div className="mt-3">
        <Button size="sm" onClick={() => run.mutate()} disabled={run.isPending}>
          {run.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <ClipboardList className="size-3.5" />}
          Run Reconciliation Check
        </Button>
      </div>
      {result && (
        <div className="mt-3 space-y-1 rounded-lg bg-surface px-3 py-2 text-[12.5px]">
          <div className="flex items-center justify-between">
            <span className="text-fg-muted">Cached total</span>
            <span className="font-medium tabular-nums text-fg">{formatCurrency(result.cached_total)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-fg-muted">Calculated total</span>
            <span className="font-medium tabular-nums text-fg">{formatCurrency(result.calculated_total)}</span>
          </div>
          <div className="flex items-center justify-between border-t border-hairline pt-1">
            <span className="text-fg-muted">Discrepancy</span>
            <span
              className={cn(
                'font-semibold tabular-nums',
                inSync ? 'text-success' : 'text-danger',
              )}
            >
              {inSync ? 'In sync' : formatCurrency(discrepancy ?? 0)}
            </span>
          </div>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Date helpers.
// ---------------------------------------------------------------------------

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function shortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatCompact(n: number): string {
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (Math.abs(n) >= 1_000) return `${(n / 1_000).toFixed(0)}k`;
  return String(Math.round(n));
}
