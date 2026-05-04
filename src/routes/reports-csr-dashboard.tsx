import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Building2,
  CalendarCheck2,
  RefreshCw,
  Target,
  UserCog,
} from 'lucide-react';
import {
  type CsrDashboardResponse,
  fetchCsrDashboard,
} from '@/lib/reports/csr-dashboard-api';
import { cn } from '@/lib/cn';
import { usePermissions } from '@/lib/permissions';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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

export default function CsrDashboardPage() {
  const { has } = usePermissions();
  const canView = has('csr_dashboard_report');

  const dashboard = useQuery({
    queryKey: ['reports', 'csr-dashboard'] as const,
    queryFn: ({ signal }) => fetchCsrDashboard(signal),
    enabled: canView,
    // Backend caches for 5 minutes — match that on the client so a refetch
    // within the window doesn't go to the network.
    staleTime: 5 * 60 * 1000,
  });

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">CSR Dashboard</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to view this report.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">CSR Dashboard</h1>
          <p className="text-[12.5px] text-fg-subtle">
            Consultations scheduled across the next 5 days, broken down by branch and CSR.
          </p>
        </div>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => dashboard.refetch()}
          disabled={dashboard.isFetching}
        >
          {dashboard.isFetching ? <Spinner /> : <RefreshCw className="size-3.5" />} Refresh
        </Button>
      </header>

      {dashboard.error && (
        <ErrorBox>Couldn't load dashboard: {(dashboard.error as Error).message}</ErrorBox>
      )}

      <DashboardBody data={dashboard.data} loading={dashboard.isPending} />
    </div>
  );
}

// ---------------------------------------------------------------------------

function DashboardBody({
  data,
  loading,
}: {
  data: CsrDashboardResponse | undefined;
  loading: boolean;
}) {
  const dateKeys = useMemo(
    () => (data ? Object.keys(data.date_range) : []),
    [data],
  );
  const locationRows = useMemo(
    () => (data ? Object.values(data.location_stats) : []),
    [data],
  );
  const csrRows = useMemo(
    () => (data ? Object.values(data.csr_stats) : []),
    [data],
  );

  if (loading && !data) {
    return (
      <>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Card key={i} className="px-3 py-4">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="mt-2 h-7 w-12" />
              <Skeleton className="mt-2 h-3 w-20" />
            </Card>
          ))}
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          <Card className="px-4 py-6">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="mt-4 h-32 w-full" />
          </Card>
          <Card className="px-4 py-6">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="mt-4 h-32 w-full" />
          </Card>
        </div>
      </>
    );
  }

  if (!data) return null;

  const todayKey = data.today;

  return (
    <>
      {/* Header KPI */}
      <Card className="flex flex-wrap items-center justify-between gap-3 border-l-4 border-l-accent-cyan px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-lg bg-accent-cyan/10 text-accent-cyan">
            <CalendarCheck2 className="size-5" />
          </div>
          <div>
            <div className="text-[13px] font-semibold text-fg">Total consultations</div>
            <div className="text-[11.5px] text-fg-subtle">Next 5 days</div>
          </div>
        </div>
        <div className="text-right">
          <div className="text-3xl font-bold tabular-nums text-accent-cyan">
            {data.total_appointments.toLocaleString()}
          </div>
        </div>
      </Card>

      {/* Date cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {dateKeys.map((key) => {
          const info = data.date_range[key];
          const count = data.total_by_date[key] ?? 0;
          return (
            <Card
              key={key}
              className={cn(
                'px-3 py-3 text-center',
                info.is_today
                  ? 'border-success/40 bg-success/10'
                  : 'border-l-4 border-l-hairline',
              )}
            >
              <div
                className={cn(
                  'text-[10.5px] font-semibold uppercase tracking-wide',
                  info.is_today ? 'text-success' : 'text-fg-subtle',
                )}
              >
                {info.is_today ? 'Today' : info.display}
              </div>
              <div
                className={cn(
                  'mt-1 text-2xl font-bold tabular-nums',
                  info.is_today ? 'text-success' : 'text-fg',
                )}
              >
                {count}
              </div>
              <div className="text-[11px] text-fg-subtle">Consultations</div>
            </Card>
          );
        })}
      </div>

      {/* Tables */}
      <div className="grid gap-3 lg:grid-cols-2">
        <BranchTable
          dateRange={data.date_range}
          rows={locationRows}
          totalsByDate={data.total_by_date}
        />
        <CsrTable
          rows={csrRows}
          todayKey={todayKey}
          target={data.csr_target}
        />
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------

function BranchTable({
  dateRange,
  rows,
  totalsByDate,
}: {
  dateRange: CsrDashboardResponse['date_range'];
  rows: CsrDashboardResponse['location_stats'][string][];
  totalsByDate: Record<string, number>;
}) {
  const dateKeys = Object.keys(dateRange);
  return (
    <Card className="overflow-hidden">
      <header className="flex items-center gap-2 border-b border-hairline px-4 py-3">
        <Building2 className="size-4 text-accent-cyan" />
        <h2 className="text-[14px] font-semibold text-fg">Branch-wise summary</h2>
      </header>
      <Table>
        <TableHeader>
          <TableRow className="border-b border-hairline">
            <TableHead className="pl-4">Branch</TableHead>
            {dateKeys.map((k) => {
              const info = dateRange[k];
              return (
                <TableHead
                  key={k}
                  className={cn(
                    'text-center text-[11px] uppercase tracking-wide',
                    info.is_today && 'text-success',
                  )}
                >
                  {info.is_today ? 'Today' : info.display.split(',')[0]}
                </TableHead>
              );
            })}
            <TableHead className="pr-4 text-center text-[11px] uppercase tracking-wide text-fg-subtle">
              Total
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 && (
            <TableRow>
              <TableCell
                colSpan={dateKeys.length + 2}
                className="py-10 text-center text-[13px] text-fg-muted"
              >
                No branches found.
              </TableCell>
            </TableRow>
          )}
          {rows.map((row) => (
            <TableRow key={row.name} className="group">
              <TableCell className="py-2.5 pl-4 text-[13px] font-medium text-fg">
                {row.name}
              </TableCell>
              {dateKeys.map((k) => {
                const v = row.dates[k] ?? 0;
                return (
                  <TableCell key={k} className="py-2.5 text-center">
                    <CountPill value={v} tone="info" />
                  </TableCell>
                );
              })}
              <TableCell className="py-2.5 pr-4 text-center text-[13px] font-semibold tabular-nums text-fg">
                {row.total}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
        {rows.length > 0 && (
          <tfoot>
            <TableRow className="border-t border-hairline bg-surface">
              <TableCell className="py-2.5 pl-4 text-[12px] font-semibold uppercase tracking-wide text-fg-subtle">
                Total
              </TableCell>
              {dateKeys.map((k) => (
                <TableCell key={k} className="py-2.5 text-center text-[13px] font-semibold tabular-nums text-accent-cyan">
                  {totalsByDate[k] ?? 0}
                </TableCell>
              ))}
              <TableCell className="py-2.5 pr-4 text-center text-[13px] font-bold tabular-nums text-fg">
                {Object.values(totalsByDate).reduce((s, n) => s + n, 0)}
              </TableCell>
            </TableRow>
          </tfoot>
        )}
      </Table>
    </Card>
  );
}

// ---------------------------------------------------------------------------

function CsrTable({
  rows,
  todayKey,
  target,
}: {
  rows: CsrDashboardResponse['csr_stats'][string][];
  todayKey: string;
  target: number;
}) {
  const totals = rows.reduce(
    (acc, r) => {
      acc.newToday += r.new_created[todayKey] ?? 0;
      acc.reschToday += r.rescheduled[todayKey] ?? 0;
      return acc;
    },
    { newToday: 0, reschToday: 0 },
  );
  const totalTarget = rows.length * target;

  return (
    <Card className="overflow-hidden">
      <header className="flex items-center gap-2 border-b border-hairline px-4 py-3">
        <UserCog className="size-4 text-success" />
        <h2 className="text-[14px] font-semibold text-fg">CSR-wise (today)</h2>
        <span className="ml-auto inline-flex items-center gap-1 rounded-md bg-accent-cyan/10 px-2 py-0.5 text-[11px] font-medium text-accent-cyan">
          <Target className="size-3" /> Target {target}/day
        </span>
      </header>
      <Table>
        <TableHeader>
          <TableRow className="border-b border-hairline">
            <TableHead className="pl-4">CSR</TableHead>
            <TableHead className="text-center text-[11px] uppercase tracking-wide text-fg-subtle">Target</TableHead>
            <TableHead className="text-center text-[11px] uppercase tracking-wide text-success">New</TableHead>
            <TableHead className="text-center text-[11px] uppercase tracking-wide text-accent-amber">Resch.</TableHead>
            <TableHead className="pr-4 text-center text-[11px] uppercase tracking-wide text-fg-subtle">Total</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 && (
            <TableRow>
              <TableCell colSpan={5} className="py-10 text-center text-[13px] text-fg-muted">
                No CSR activity found.
              </TableCell>
            </TableRow>
          )}
          {rows.map((row) => {
            const n = row.new_created[todayKey] ?? 0;
            const r = row.rescheduled[todayKey] ?? 0;
            const total = n + r;
            const met = total >= target;
            return (
              <TableRow key={row.name} className="group">
                <TableCell className="py-2.5 pl-4">
                  <span className="inline-flex items-center gap-2 text-[13px] font-medium text-fg">
                    <span className="grid size-7 place-items-center rounded-md bg-gradient-to-br from-accent-cyan to-success text-[10.5px] font-bold text-white">
                      {initials(row.name)}
                    </span>
                    {row.name}
                  </span>
                </TableCell>
                <TableCell className="py-2.5 text-center">
                  <CountPill value={target} tone="info" forceFilled />
                </TableCell>
                <TableCell className="py-2.5 text-center">
                  <CountPill value={n} tone="success" />
                </TableCell>
                <TableCell className="py-2.5 text-center">
                  <CountPill value={r} tone="warning" />
                </TableCell>
                <TableCell className="py-2.5 pr-4 text-center">
                  <CountPill value={total} tone={met ? 'success' : 'neutral'} forceFilled={met} />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
        {rows.length > 0 && (
          <tfoot>
            <TableRow className="border-t border-hairline bg-surface">
              <TableCell className="py-2.5 pl-4 text-[12px] font-semibold uppercase tracking-wide text-fg-subtle">
                Total
              </TableCell>
              <TableCell className="py-2.5 text-center text-[13px] font-semibold tabular-nums text-accent-cyan">
                {totalTarget}
              </TableCell>
              <TableCell className="py-2.5 text-center text-[13px] font-semibold tabular-nums text-success">
                {totals.newToday}
              </TableCell>
              <TableCell className="py-2.5 text-center text-[13px] font-semibold tabular-nums text-accent-amber">
                {totals.reschToday}
              </TableCell>
              <TableCell className="py-2.5 pr-4 text-center text-[13px] font-bold tabular-nums text-fg">
                {totals.newToday + totals.reschToday}
              </TableCell>
            </TableRow>
          </tfoot>
        )}
      </Table>
    </Card>
  );
}

// ---------------------------------------------------------------------------

function CountPill({
  value,
  tone,
  forceFilled,
}: {
  value: number;
  tone: 'info' | 'success' | 'warning' | 'neutral';
  forceFilled?: boolean;
}) {
  const filled = forceFilled || value > 0;
  const cls =
    tone === 'success'
      ? filled
        ? 'bg-success text-white'
        : 'bg-success/10 text-success'
      : tone === 'warning'
        ? filled
          ? 'bg-accent-amber text-white'
          : 'bg-accent-amber/10 text-accent-amber'
        : tone === 'info'
          ? filled
            ? 'bg-accent-cyan text-white'
            : 'bg-accent-cyan/10 text-accent-cyan'
          : 'bg-surface text-fg-subtle';
  return (
    <span
      className={cn(
        'inline-flex h-6 min-w-[36px] items-center justify-center rounded-full px-2 text-[12px] font-semibold tabular-nums',
        cls,
        !filled && value === 0 && 'opacity-70',
      )}
    >
      {value}
    </span>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  const a = parts[0]?.[0] ?? '';
  const b = parts[1]?.[0] ?? parts[0]?.[1] ?? '';
  return (a + b).toUpperCase();
}
