import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  fetchFdmCashData,
  type FdmCashData,
  type FdmExpense,
  type FdmStaffAdvance,
  type FdmTransfer,
} from '@/lib/cashflow-api';
import { ApiError } from '@/lib/api';
import { formatCompact } from '@/lib/format';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';
import { MdEmpty, MdPanel } from '../shared/panel';
import { dashboardText } from '../shared/metric';

/**
 * FDM Cash View — minimal port of `/admin/cashflow/fdm`.
 *
 * Visual posture: small hero (label + balance + opening), one inline
 * row for the six week totals (no card chrome), three activity
 * sections that render full tables only when they have rows. Empty
 * sections collapse to a single line so the panel stays short on
 * quiet days.
 *
 * `compact` collapses the activity sections to a single counts strip
 * — used at the top of the FDM dashboard where the panel sits in the
 * narrow Today's-Status slot. The full panel is reserved for surfaces
 * that have room for the detail tables.
 *
 * Read-only — no inline approve / edit / void affordances. Branch
 * scope controlled by the parent FdmSection via `branchId`.
 */
export function FdmCashPanel({
  branchId,
  compact = false,
}: {
  branchId?: number | null;
  compact?: boolean;
}) {
  const q = useQuery({
    queryKey: ['fdm', 'cash', branchId ?? 'all'],
    queryFn: ({ signal }) => fetchFdmCashData(branchId ?? null, undefined, undefined, signal),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    retry: false,
  });

  // All hooks must run before any conditional return — the error branch
  // below previously sat *above* this useMemo, so an errored query rendered
  // one fewer hook than a successful one and tripped React #300 ("Rendered
  // fewer hooks than expected"), crashing the whole dashboard.
  const data = q.data;
  const subtitle = useMemo(() => {
    if (!data) return undefined;
    return `${data.branch_name} · Week of ${formatRange(data.records_period_start, data.records_period_end)}`;
  }, [data]);

  if (q.isError) {
    const status = q.error instanceof ApiError ? q.error.status : null;
    const msg =
      status === 403
        ? "You don't have a branch assigned. Ask an admin to attach you to one."
        : q.error instanceof Error
          ? q.error.message
          : 'Failed to load FDM cash view.';
    return (
      <MdPanel title="FDM Cash">
        <div className="rounded-md border border-rose-200 bg-rose-50/60 px-3 py-3 text-[12.5px] text-rose-700">
          {msg}
          {status != null && <span className="ml-1 text-rose-500/80">({status})</span>}
        </div>
      </MdPanel>
    );
  }

  if (compact) {
    return (
      <MdPanel title="FDM Cash" subtitle={subtitle} inlineSubtitle>
        <CompactColumns data={data} loading={q.isLoading} />
      </MdPanel>
    );
  }

  return (
    <MdPanel title="FDM Cash" subtitle={subtitle} inlineSubtitle>
      <div className="space-y-3">
        <Hero data={data} loading={q.isLoading} />
        <WeekStatsRow data={data} loading={q.isLoading} />
        <ExpensesSection rows={data?.expenses ?? []} loading={q.isLoading} />
        <CollapsibleActivity<FdmTransfer>
          title="Cash Transfers"
          count={data?.transfers.length ?? 0}
          loading={q.isLoading}
          emptyText="No transfers in the last 7 days."
          renderTable={(rows) => <TransfersTable rows={rows} />}
          rows={data?.transfers ?? []}
        />
        <CollapsibleActivity<FdmStaffAdvance>
          title="Staff Advances"
          count={data?.staff_advances.length ?? 0}
          loading={q.isLoading}
          emptyText="No staff advances in the last 7 days."
          renderTable={(rows) => <AdvancesTable rows={rows} />}
          rows={data?.staff_advances ?? []}
        />
      </div>
    </MdPanel>
  );
}

// =============================================================================
// Compact 3-column layout — used at the top of the FDM dashboard
// =============================================================================

/**
 * 3-column compact layout. Same data, different rhythm: live cash on
 * the left, last 5 expenses in the middle, transfers + advances
 * stacked on the right. Each column has just enough breathing room
 * to read at a glance without the full activity tables.
 */
function CompactColumns({
  data,
  loading,
}: {
  data: FdmCashData | undefined;
  loading: boolean;
}) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
      <CompactCashColumn data={data} loading={loading} />
      <CompactExpensesColumn rows={data?.expenses ?? []} weekTotal={data?.week_expenses_total ?? 0} loading={loading} />
      <CompactTransfersAdvancesColumn
        transfers={data?.transfers ?? []}
        advances={data?.staff_advances ?? []}
        weekTransfersTotal={data?.week_transfers_total ?? 0}
        weekAdvancesTotal={data?.week_advances_total ?? 0}
        loading={loading}
      />
    </div>
  );
}

/** Column 1 — live cash hero + inflow summary. */
function CompactCashColumn({
  data,
  loading,
}: {
  data: FdmCashData | undefined;
  loading: boolean;
}) {
  const balance = data?.pool_balance ?? null;
  const negative = balance !== null && balance < 0;
  return (
    <div className="rounded-md border-l-2 border-l-emerald-500 bg-slate-50/80 px-3 py-2.5">
      <div className={dashboardText.label}>Live Cash</div>
      {loading ? (
        <Skeleton className="mt-1 h-6 w-32" />
      ) : (
        <div
          className={cn(
            dashboardText.value,
            'mt-0.5 text-[20px] leading-tight',
            negative ? 'text-rose-700' : 'text-slate-900',
          )}
        >
          {balance == null ? '—' : pkr(balance)}
        </div>
      )}
      {!loading && data && (
        <div className="mt-2 space-y-1 text-[11px] tabular-nums">
          <div className="flex items-baseline justify-between gap-2">
            <span className={dashboardText.meta}>Opening</span>
            <span className="font-semibold text-slate-700">{pkr(data.opening_balance)}</span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className={dashboardText.meta}>Services in</span>
            <span className="font-semibold text-emerald-700">{pkrCompact(data.services_cash_inflows)}</span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className={dashboardText.meta}>Inventory in</span>
            <span className="font-semibold text-emerald-700">{pkrCompact(data.inventory_cash_inflows)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

/** Column 2 — last 5 expenses, compact one-line rows. */
function CompactExpensesColumn({
  rows,
  weekTotal,
  loading,
}: {
  rows: FdmExpense[];
  weekTotal: number;
  loading: boolean;
}) {
  const latest = rows.slice(0, 5);
  return (
    <div className="flex flex-col gap-1.5">
      <CompactColumnHeader
        title="Payments"
        count={rows.length}
        total={weekTotal}
        tone="rose"
      />
      {loading ? (
        <div className="space-y-1">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-3.5 w-full" />
          ))}
        </div>
      ) : latest.length === 0 ? (
        <span className={dashboardText.meta}>none in the last 7 days</span>
      ) : (
        <ul className="divide-y divide-hairline/30 text-[11.5px]">
          {latest.map((e) => (
            <li
              key={e.id}
              className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-baseline gap-2 py-1 tabular-nums"
              title={`${e.description ?? e.category} · ${e.category} · ${e.pool}`}
            >
              <span className="text-slate-400">{formatDate(e.date)}</span>
              <span className="truncate text-slate-700">{e.description ?? e.category}</span>
              <span className="font-semibold text-rose-700">{pkrCompact(e.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Column 3 — transfers + advances, each as a 2-3 row mini list. */
function CompactTransfersAdvancesColumn({
  transfers,
  advances,
  weekTransfersTotal,
  weekAdvancesTotal,
  loading,
}: {
  transfers: FdmTransfer[];
  advances: FdmStaffAdvance[];
  weekTransfersTotal: number;
  weekAdvancesTotal: number;
  loading: boolean;
}) {
  const topTransfers = transfers.slice(0, 3);
  const topAdvances = advances.slice(0, 2);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <CompactColumnHeader
          title="Transfers"
          count={transfers.length}
          total={weekTransfersTotal}
          tone="cyan"
        />
        {loading ? (
          <Skeleton className="h-3.5 w-full" />
        ) : topTransfers.length === 0 ? (
          <span className={dashboardText.meta}>none in the last 7 days</span>
        ) : (
          <ul className="divide-y divide-hairline/30 text-[11.5px]">
            {topTransfers.map((t) => (
              <li
                key={t.id}
                className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-baseline gap-2 py-1 tabular-nums"
                title={`${t.from_pool} → ${t.to_pool} · ${t.method === 'bank_deposit' ? 'Bank deposit' : 'Cash'} · ${t.created_by}`}
              >
                <span className="text-slate-400">{formatDate(t.date)}</span>
                <span className="truncate text-slate-700">
                  {t.from_pool} → {t.to_pool}
                </span>
                <span
                  className={cn(
                    'font-semibold',
                    t.direction === 'in' ? 'text-emerald-700' : 'text-rose-700',
                  )}
                >
                  {t.direction === 'in' ? '+' : '−'}
                  {pkrCompact(t.amount)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <CompactColumnHeader
          title="Advances"
          count={advances.length}
          total={weekAdvancesTotal}
          tone="amber"
        />
        {loading ? (
          <Skeleton className="h-3.5 w-full" />
        ) : topAdvances.length === 0 ? (
          <span className={dashboardText.meta}>none in the last 7 days</span>
        ) : (
          <ul className="divide-y divide-hairline/30 text-[11.5px]">
            {topAdvances.map((a) => (
              <li
                key={a.id}
                className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-baseline gap-2 py-1 tabular-nums"
                title={`${a.staff_name} · ${a.pool} · ${a.description ?? '—'}`}
              >
                <span className="text-slate-400">{formatDate(a.date)}</span>
                <span className="truncate text-slate-700">{a.staff_name}</span>
                <span className="font-semibold text-amber-700">{pkrCompact(a.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

const COMPACT_TONE_VALUE: Record<'rose' | 'cyan' | 'amber', string> = {
  rose: 'text-rose-700',
  cyan: 'text-cyan-700',
  amber: 'text-amber-700',
};

function CompactColumnHeader({
  title,
  count,
  total,
  tone,
}: {
  title: string;
  count: number;
  total: number;
  tone: keyof typeof COMPACT_TONE_VALUE;
}) {
  return (
    <div className="flex items-baseline justify-between gap-2 border-b border-hairline/60 pb-1">
      <span className={dashboardText.sectionHeading}>
        {title}
        {count > 0 && <span className="ml-1 font-normal text-slate-400">· {count}</span>}
      </span>
      {count > 0 && (
        <span className={cn('text-[10.5px] font-semibold tabular-nums', COMPACT_TONE_VALUE[tone])}>
          {pkrCompact(total)}
        </span>
      )}
    </div>
  );
}

// =============================================================================
// Hero — slim "label + balance + opening" line
// =============================================================================

function Hero({ data, loading }: { data: FdmCashData | undefined; loading: boolean }) {
  const balance = data?.pool_balance ?? null;
  const negative = balance !== null && balance < 0;
  return (
    <div className="rounded-md border-l-2 border-l-emerald-500 bg-slate-50/80 px-3 py-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <div className={dashboardText.label}>Live Cash</div>
          {loading ? (
            <Skeleton className="mt-0.5 h-6 w-40" />
          ) : (
            <div
              className={cn(
                dashboardText.value,
                'mt-0.5 leading-tight',
                negative ? 'text-rose-700' : 'text-slate-900',
              )}
            >
              {balance == null ? '—' : pkr(balance)}
            </div>
          )}
        </div>
        {!loading && data && (
          <div className="text-right tabular-nums">
            <div className={dashboardText.meta}>Opening</div>
            <div className="text-[12px] font-semibold text-slate-700">
              {pkr(data.opening_balance)}
            </div>
            <div className={dashboardText.meta}>{formatDate(data.week_start)}</div>
          </div>
        )}
      </div>
    </div>
  );
}

// =============================================================================
// Week stats row — one inline line of labeled values
// =============================================================================

function WeekStatsRow({ data, loading }: { data: FdmCashData | undefined; loading: boolean }) {
  if (loading) return <Skeleton className="h-5 w-full" />;
  if (!data) return null;
  return (
    <div className={cn('flex flex-wrap items-baseline gap-x-4 gap-y-1 tabular-nums', dashboardText.label)}>
      <Stat label="Services in" value={data.services_cash_inflows} count={data.services_cash_inflows_count} tone="emerald" />
      <Stat label="Inventory in" value={data.inventory_cash_inflows} count={data.inventory_cash_inflows_count} tone="emerald" />
      <Stat label="Payments" value={data.week_expenses_total} count={data.week_expenses_count} tone="rose" />
      <Stat label="Transfers" value={data.week_transfers_total} count={data.week_transfers_count} tone="cyan" />
      <Stat label="Advances" value={data.week_advances_total} count={data.week_advances_count} tone="amber" />
    </div>
  );
}

const TONE_VALUE: Record<'emerald' | 'rose' | 'cyan' | 'amber', string> = {
  emerald: 'text-emerald-700',
  rose: 'text-rose-700',
  cyan: 'text-cyan-700',
  amber: 'text-amber-700',
};

function Stat({ label, value, count, tone }: { label: string; value: number; count: number; tone: keyof typeof TONE_VALUE }) {
  return (
    <span className="inline-flex items-baseline gap-1">
      <span className="text-slate-400">{label}</span>
      <span className={cn('font-semibold', TONE_VALUE[tone])}>{pkrCompact(value)}</span>
      {count > 0 && <span className={dashboardText.meta}>·&nbsp;{count}</span>}
    </span>
  );
}

// =============================================================================
// Expenses (always shown — compact, but full when populated)
// =============================================================================

function ExpensesSection({ rows, loading }: { rows: FdmExpense[]; loading: boolean }) {
  return (
    <Section title="Payments" count={rows.length} loading={loading}>
      {loading ? (
        <div className="space-y-1">
          {Array.from({ length: 2 }).map((_, i) => (
            <Skeleton key={i} className="h-5 w-full" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <CollapsedEmpty text="No payments in the last 7 days." />
      ) : (
        <table className="w-full text-[11.5px]">
          <thead className="text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-400">
            <tr>
              <th className="w-16 py-1 text-left">Date</th>
              <th className="py-1 text-left">Description</th>
              <th className="py-1 text-left">Category</th>
              <th className="py-1 text-left">Paid From</th>
              <th className="py-1 text-right">Amount</th>
              <th className="py-1 text-left">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id} className="border-t border-hairline/40">
                <td className="py-1 text-slate-500 tabular-nums">{formatDate(e.date)}</td>
                <td className="py-1 text-slate-800">{e.description ?? '—'}</td>
                <td className="py-1 text-slate-600">{e.category}</td>
                <td className="py-1 text-slate-600">{e.pool}</td>
                <td className="py-1 text-right tabular-nums font-semibold text-rose-700">{pkr(e.amount)}</td>
                <td className="py-1">
                  <StatusPill status={e.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
}

// =============================================================================
// Transfers + advances — collapse to a single line when empty
// =============================================================================

function CollapsibleActivity<T>({
  title,
  count,
  loading,
  emptyText,
  renderTable,
  rows,
}: {
  title: string;
  count: number;
  loading: boolean;
  emptyText: string;
  renderTable: (rows: T[]) => React.ReactNode;
  rows: T[];
}) {
  if (loading) {
    return (
      <Section title={title} count={null} loading={true}>
        <Skeleton className="h-5 w-full" />
      </Section>
    );
  }
  if (count === 0) {
    return (
      <div className="flex items-center justify-between border-t border-hairline/60 pt-2">
        <span className={dashboardText.sectionHeading}>{title}</span>
        <span className={dashboardText.meta}>{emptyText}</span>
      </div>
    );
  }
  return (
    <Section title={title} count={count} loading={false}>
      {renderTable(rows)}
    </Section>
  );
}

function TransfersTable({ rows }: { rows: FdmTransfer[] }) {
  return (
    <table className="w-full text-[12px]">
      <thead className="text-[10px] uppercase tracking-[0.06em] text-slate-400">
        <tr>
          <th className="w-16 py-1 text-left">Date</th>
          <th className="py-1 text-left">From</th>
          <th className="py-1 text-left">To</th>
          <th className="py-1 text-right">Amount</th>
          <th className="py-1 text-left">Method</th>
          <th className="py-1 text-left">By</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((t) => (
          <tr key={t.id} className="border-t border-hairline/40">
            <td className="py-1 text-slate-500 tabular-nums">{formatDate(t.date)}</td>
            <td className="py-1 text-slate-700">{t.from_pool}</td>
            <td className="py-1 text-slate-700">{t.to_pool}</td>
            <td className={cn('py-1 text-right tabular-nums font-semibold', t.direction === 'in' ? 'text-emerald-700' : 'text-rose-700')}>
              {t.direction === 'in' ? '+' : '−'}
              {pkr(t.amount)}
            </td>
            <td className="py-1 text-slate-600 text-[10.5px] uppercase tracking-[0.06em]">
              {t.method === 'bank_deposit' ? 'Bank deposit' : 'Cash'}
            </td>
            <td className="py-1 text-slate-600">{t.created_by}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function AdvancesTable({ rows }: { rows: FdmStaffAdvance[] }) {
  return (
    <table className="w-full text-[12px]">
      <thead className="text-[10px] uppercase tracking-[0.06em] text-slate-400">
        <tr>
          <th className="w-16 py-1 text-left">Date</th>
          <th className="py-1 text-left">Staff</th>
          <th className="py-1 text-left">Pool</th>
          <th className="py-1 text-right">Amount</th>
          <th className="py-1 text-left">Description</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((a) => (
          <tr key={a.id} className="border-t border-hairline/40">
            <td className="py-1 text-slate-500 tabular-nums">{formatDate(a.date)}</td>
            <td className="py-1 text-slate-800">{a.staff_name}</td>
            <td className="py-1 text-slate-600">{a.pool}</td>
            <td className="py-1 text-right tabular-nums font-semibold text-amber-700">{pkr(a.amount)}</td>
            <td className="py-1 text-slate-600">{a.description ?? '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// =============================================================================
// Shared chrome
// =============================================================================

function Section({
  title,
  count,
  loading,
  children,
}: {
  title: string;
  count: number | null;
  loading: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="border-t border-hairline/60 pt-2">
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <h4 className={dashboardText.sectionHeading}>
          {title}
          {!loading && count !== null && (
            <span className="ml-1.5 font-normal text-slate-400">· {count}</span>
          )}
        </h4>
      </div>
      {children}
    </div>
  );
}

function CollapsedEmpty({ text }: { text: string }) {
  return <MdEmpty>{text}</MdEmpty>;
}

function StatusPill({ status }: { status: string }) {
  const tone =
    status === 'rejected' || status === 'voided'
      ? 'bg-rose-50 text-rose-700 ring-rose-100'
      : status === 'pending'
        ? 'bg-amber-50 text-amber-700 ring-amber-100'
        : 'bg-emerald-50 text-emerald-700 ring-emerald-100';
  return (
    <span
      className={cn(
        'inline-block rounded px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.06em] ring-1 ring-inset',
        tone,
      )}
    >
      {status}
    </span>
  );
}

function pkr(n: number): string {
  if (Number.isNaN(n)) return '—';
  const sign = n < 0 ? '-' : '';
  return `${sign}PKR ${Math.abs(n).toLocaleString('en-PK', { maximumFractionDigits: 0 })}`;
}

function pkrCompact(n: number): string {
  if (Number.isNaN(n)) return '—';
  const sign = n < 0 ? '-' : '';
  return `${sign}PKR ${formatCompact(Math.abs(n))}`;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const day = d.getDate();
  const month = d.toLocaleString('en-US', { month: 'short' });
  return `${day} ${month}`;
}

function formatRange(from: string, to: string): string {
  return `${formatDate(from)} → ${formatDate(to)}`;
}
