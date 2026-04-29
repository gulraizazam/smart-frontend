import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDownToLine,
  ArrowRightLeft,
  ArrowUpFromLine,
  Building2,
  Coins,
  Receipt,
  ShoppingBag,
  Wallet,
} from 'lucide-react';
import {
  type FdmBranch,
  type FdmCashData,
  fetchFdmBranches,
  fetchFdmCashData,
} from '@/lib/cashflow-api';
import { cn } from '@/lib/cn';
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

  const branches = useQuery({
    queryKey: ['cashflow', 'fdm-branches'] as const,
    queryFn: ({ signal }) => fetchFdmBranches(signal),
    enabled: canView,
  });

  const data = useQuery({
    queryKey: ['cashflow', 'fdm-data', branchId] as const,
    queryFn: ({ signal }) => fetchFdmCashData(branchId, signal),
    enabled: canView,
  });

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
      />

      {data.error && (
        <ErrorBox>Couldn't load FDM cash view: {(data.error as Error).message}</ErrorBox>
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
}: {
  branches: FdmBranch[];
  branchId: number | null;
  onBranchChange: (id: number | null) => void;
  loadingBranches: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">FDM Cash View</h1>
      <div className="ml-auto">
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
      <KpiTile
        tone="info"
        icon={Wallet}
        label="Opening balance"
        value={formatCurrency(data.opening_balance)}
        sub={`as of ${weekStart}`}
      />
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
        label="Expenses"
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

// ---------------------------------------------------------------------------
// Three transaction tables.
// ---------------------------------------------------------------------------

function ExpensesCard({ data, loading }: { data: FdmCashData | undefined; loading: boolean }) {
  const period = data ? formatPeriod(data.records_period_start, data.records_period_end) : '';
  return (
    <Card className="overflow-hidden">
      <header className="flex items-center justify-between border-b border-hairline px-4 py-3">
        <h3 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
          <Receipt className="size-4 text-danger" /> Expenses
          {period && <span className="text-[11.5px] font-normal text-fg-subtle">{period}</span>}
        </h3>
      </header>
      <Table>
        <TableHeader>
          <TableRow className="border-b border-hairline">
            <TableHead className="w-[10%] pl-4">Date</TableHead>
            <TableHead className="w-[36%]">Description</TableHead>
            <TableHead className="w-[16%]">Category</TableHead>
            <TableHead className="w-[16%]">Paid from</TableHead>
            <TableHead className="w-[12%] text-end">Amount</TableHead>
            <TableHead className="w-[10%]">Status</TableHead>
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
          {!loading && (data?.expenses ?? []).length === 0 && (
            <TableRow>
              <TableCell colSpan={6} className="py-8 text-center text-[12.5px] text-fg-muted">
                No expenses in this period.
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
            <TableHead className="w-[10%] pl-4">Date</TableHead>
            <TableHead className="w-[8%]">Direction</TableHead>
            <TableHead className="w-[20%]">From</TableHead>
            <TableHead className="w-[20%]">To</TableHead>
            <TableHead className="w-[12%] text-end">Amount</TableHead>
            <TableHead className="w-[12%]">Method</TableHead>
            <TableHead className="w-[18%]">By</TableHead>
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
          {!loading && (data?.transfers ?? []).length === 0 && (
            <TableRow>
              <TableCell colSpan={7} className="py-8 text-center text-[12.5px] text-fg-muted">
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
            <TableHead className="w-[10%] pl-4">Date</TableHead>
            <TableHead className="w-[28%]">Staff member</TableHead>
            <TableHead className="w-[24%]">Pool</TableHead>
            <TableHead className="w-[12%] text-end">Amount</TableHead>
            <TableHead className="w-[26%]">Description</TableHead>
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
          {!loading && (data?.staff_advances ?? []).length === 0 && (
            <TableRow>
              <TableCell colSpan={5} className="py-8 text-center text-[12.5px] text-fg-muted">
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

