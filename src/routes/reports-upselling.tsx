import { CentresPill } from '@/components/filters/centres-pill';
import { useCentreFilterState } from '@/lib/use-centre-filter-state';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  Search,
  TrendingUp,
  X,
} from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ApiError, downloadBlob } from '@/lib/api';
import {
  buildDateRange,
  buildExportBody,
  fetchDoctorCollectedReport,
  fetchUpsellingFilters,
} from '@/lib/reports/upselling-api';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ListPageHeader } from '@/components/ui/list-page-header';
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

export function currentMonth(): string {
  return new Date().toISOString().slice(0, 7); // YYYY-MM
}

export function monthLabel(month: string): string {
  const d = new Date(`${month}-01T00:00:00`);
  if (Number.isNaN(d.getTime())) return month;
  return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

/**
 * Step a `YYYY-MM` by `delta` months (handles Jan/Dec year rollover). If `max`
 * is given and the result would exceed it, the value is returned unchanged —
 * so the navigator can't walk past the current month.
 */
export function shiftMonth(value: string, delta: number, max?: string): string {
  const [y, m] = value.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  const next = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  return max && next > max ? value : next;
}

/** A `YYYY-MM` month → its first/last calendar day, for the Booked (sale-date) query. */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  if (!y || !m) {
    const cm = currentMonth();
    return cm === month ? { from: `${month}-01`, to: `${month}-28` } : monthRange(cm);
  }
  const last = new Date(y, m, 0).getDate(); // m is 1-based → last day of month m
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

/**
 * What % of a doctor's month-booked upsell has actually been collected.
 * Null when nothing was booked that month (no meaningful ratio to show).
 */
export function collectedRatio(bookedInMonth: number, collected: number): number | null {
  return bookedInMonth > 0 ? Math.round((collected / bookedInMonth) * 100) : null;
}

/**
 * Per-row drill-down links for the loaded month/centres.
 *   • doctorHref → upsold-services detail. That page is date-range based, so we
 *     pass the month's first/last day. This is what "click a doctor" should
 *     open — the services they upsold (the collected ledger, the old target,
 *     is empty until cash arrives, which is why it opened blank).
 *   • collectedHref → cash-collected ledger (month based).
 */
export function upsellDrilldownLinks(applied: { month: string; centreIds: number[] }): {
  doctorHref: (doctorId: number) => string;
  collectedHref: (doctorId: number) => string;
} {
  const { from, to } = monthRange(applied.month);
  const detail = new URLSearchParams({ from, to });
  const collected = new URLSearchParams({ month: applied.month });
  if (applied.centreIds.length > 0) {
    const centres = applied.centreIds.join(',');
    detail.set('centres', centres);
    collected.set('centres', centres);
  }
  return {
    doctorHref: (id) => `/reports/upselling/doctor/${id}?${detail.toString()}`,
    collectedHref: (id) => `/reports/upselling/collected/${id}?${collected.toString()}`,
  };
}

/** Rank doctors for the report — highest Collected first (the payout basis). */
export function rankByCollected<T extends { collected_amount: number }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => Number(b.collected_amount) - Number(a.collected_amount));
}

export default function DoctorUpsellingReportPage() {
  const { has } = usePermissions();
  const canView = has('upselling_report');

  // One monthly view: what each doctor SOLD (Booked) and the cash COLLECTED
  // against it (Collected). Incentives are monthly, so the filter is a month.
  const [month, setMonth] = useState<string>(currentMonth);
  const { centreIds, setCentreIds, centresLocked } = useCentreFilterState();
  const [search, setSearch] = useState('');

  const filters = useQuery({
    queryKey: ['reports', 'upselling', 'filters'] as const,
    queryFn: ({ signal }) => fetchUpsellingFilters(signal),
    enabled: canView,
  });

  // Filters are committed on "Load report": the query reads the APPLIED set, so
  // staging a new month/centre doesn't refetch until you load. The collected
  // endpoint already carries BOTH numbers per doctor (booked_in_month +
  // collected_amount), so it is the single source here.
  const [applied, setApplied] = useState(() => ({ month: currentMonth(), centreIds }));

  const collected = useQuery({
    queryKey: ['reports', 'upselling', 'collected', applied] as const,
    queryFn: ({ signal }) =>
      fetchDoctorCollectedReport({ location_id: applied.centreIds, month: applied.month }, signal),
    enabled: canView,
    placeholderData: keepPreviousData, // keep the prior month on screen while the next loads
  });

  const loadReport = () => setApplied({ month, centreIds });

  const rows = collected.data?.rows ?? [];

  // Ranked by Collected (the payout basis), then narrowed by the search box.
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const ranked = rankByCollected(rows);
    return q ? ranked.filter((r) => r.doctor_name.toLowerCase().includes(q)) : ranked;
  }, [rows, search]);

  const totals = useMemo(() => {
    const collectedTotal = rows.reduce((s, r) => s + Number(r.collected_amount ?? 0), 0);
    const bookedTotal = rows.reduce((s, r) => s + Number(r.booked_in_month ?? 0), 0);
    const max = rows.reduce((m, r) => Math.max(m, Number(r.collected_amount ?? 0)), 0);
    return { collectedTotal, bookedTotal, max };
  }, [rows]);

  // Drill-down links share the loaded month/centres for every row.
  const links = useMemo(() => upsellDrilldownLinks(applied), [applied]);

  // Export = the upselling SALES (Booked) breakdown for what's currently loaded.
  const exportPayload = () => {
    const { from, to } = monthRange(applied.month);
    return { location_id: applied.centreIds, date_range: buildDateRange(from, to) };
  };

  const clearFilters = () => {
    setMonth(currentMonth());
    setCentreIds([]);
    setSearch('');
    setApplied({ month: currentMonth(), centreIds: [] });
  };

  const hasFilters = centreIds.length > 0 || search.trim() !== '' || month !== currentMonth();

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Doctor Upselling Report</h1>
          <p className="mt-2 text-13 text-fg-muted">You don't have permission to view this report.</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader
        title="Doctor Upselling Report"
        subtitle="What each doctor sold (Booked) versus the cash collected against it (Collected), for the selected month."
      />

      <Card className="px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <CentresPill
            options={filters.data?.locations ?? []}
            value={centreIds}
            onChange={setCentreIds}
            loading={filters.isLoading}
            locked={centresLocked}
          />
          {/* Month filter — a navigator (‹ June 2026 ›): step with the arrows
              (how you move between closings), click the label to jump. */}
          <MonthNavigator value={month} onChange={setMonth} max={currentMonth()} />
          {hasFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-12p5 font-medium text-fg-muted transition-colors hover:bg-surface hover:text-fg"
            >
              <X className="size-3.5" /> Reset
            </button>
          )}
          <div className="ml-auto flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() =>
                downloadBlob(
                  'POST',
                  '/api/reports/upselling/doctor/export',
                  buildExportBody({ ...exportPayload(), format: 'pdf' }),
                ).catch((e) => toast.error((e as ApiError).message || 'Could not export PDF'))
              }
            >
              <FileText className="size-3.5" /> PDF
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() =>
                downloadBlob(
                  'POST',
                  '/api/reports/upselling/doctor/export',
                  buildExportBody({ ...exportPayload(), format: 'excel' }),
                ).catch((e) => toast.error((e as ApiError).message || 'Could not export Excel'))
              }
            >
              <FileSpreadsheet className="size-3.5" /> Excel
            </Button>
            <Button size="sm" onClick={loadReport} disabled={collected.isFetching}>
              {collected.isFetching && <Spinner />} Load report
            </Button>
          </div>
        </div>
      </Card>

      {filters.error && (
        <ErrorBox>Couldn't load filters: {(filters.error as Error).message}</ErrorBox>
      )}
      {collected.isError && (
        <ErrorBox>Couldn't load report: {(collected.error as Error).message}</ErrorBox>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <KpiTile tone="info" label="Doctors" value={rows.length.toLocaleString()} sub={monthLabel(applied.month)} />
        <KpiTile tone="info" label="Total booked" value={formatCurrency(totals.bookedTotal)} sub={monthLabel(applied.month)} />
        <KpiTile tone="success" label="Total collected" value={formatCurrency(totals.collectedTotal)} sub={monthLabel(applied.month)} />
      </div>

      <Card className="overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3">
          <h2 className="flex items-center gap-2 text-14 font-semibold text-fg">
            <TrendingUp className="size-4 text-accent-cyan" /> Upselling — {monthLabel(applied.month)}
            <span className="text-11p5 font-normal text-fg-subtle">
              {visible.length} of {rows.length} {rows.length === 1 ? 'doctor' : 'doctors'}
            </span>
          </h2>
          <SearchBox value={search} onChange={setSearch} />
        </header>
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[6%] pl-4">#</TableHead>
              <TableHead className="w-[42%]">Doctor</TableHead>
              <TableHead className="w-[18%] text-end">Booked</TableHead>
              <TableHead className="w-[18%] text-end">Collected</TableHead>
              <TableHead className="w-[16%] pr-4 text-end">% collected</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {collected.isPending && rows.length === 0 && <SkeletonRows cols={5} />}
            {!collected.isPending && visible.length === 0 && (
              <EmptyRow cols={5} search={search} label={`No upselling activity in ${monthLabel(applied.month)}.`} />
            )}
            {visible.map((r, i) => {
              const pct = totals.max > 0 ? (Number(r.collected_amount) / totals.max) * 100 : 0;
              const ratio = collectedRatio(r.booked_in_month, r.collected_amount);
              return (
                <TableRow key={r.doctor_id}>
                  <TableCell className="py-2 pl-4 text-12 tabular-nums text-fg-subtle">{i + 1}</TableCell>
                  <TableCell className="text-13 font-medium text-fg">
                    <Link
                      to={links.doctorHref(r.doctor_id)}
                      className="text-accent-cyan hover:underline"
                    >
                      {r.doctor_name}
                    </Link>
                    <Bar pct={pct} tone="success" />
                  </TableCell>
                  <TableCell className="text-end text-12p5 tabular-nums text-fg-muted">
                    {formatCurrency(r.booked_in_month)}
                  </TableCell>
                  <TableCell className="text-end text-13 font-semibold tabular-nums text-fg">
                    {/* Collected → cash-collected ledger for the loaded month. */}
                    <Link
                      to={links.collectedHref(r.doctor_id)}
                      className="hover:text-accent-cyan hover:underline"
                    >
                      {formatCurrency(r.collected_amount)}
                    </Link>
                  </TableCell>
                  <TableCell className="pr-4 text-end text-12p5 tabular-nums text-fg-subtle">
                    {ratio !== null ? `${ratio}%` : '—'}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}

/**
 * Month navigator — `‹  June 2026  ›`. A monthly closing moves one month at a
 * time, so the arrows ARE the primary control; the centre label opens a compact
 * grid to jump further. Replaces the OS-native `<input type="month">`.
 */
function MonthNavigator({
  value,
  onChange,
  max,
}: {
  value: string; // YYYY-MM
  onChange: (month: string) => void;
  max?: string; // YYYY-MM upper bound (inclusive)
}) {
  const [open, setOpen] = useState(false);

  const shift = (delta: number) => {
    const next = shiftMonth(value, delta, max);
    if (next !== value) onChange(next);
  };
  const atMax = shiftMonth(value, 1, max) === value;

  return (
    <div className="inline-flex h-8 items-stretch overflow-hidden rounded-lg bg-elevated text-12p5 font-medium text-fg ring-1 ring-inset ring-hairline">
      <button
        type="button"
        onClick={() => shift(-1)}
        aria-label="Previous month"
        className="flex items-center px-1.5 text-fg-subtle transition-colors hover:bg-surface hover:text-fg"
      >
        <ChevronLeft className="size-4" />
      </button>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="Pick a month"
            className="flex min-w-[116px] items-center justify-center gap-1.5 border-x border-hairline px-2 transition-colors hover:bg-surface focus-visible:outline-none"
          >
            <CalendarDays className="size-3.5 text-fg-subtle" />
            <span className="tabular-nums">{monthLabel(value)}</span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="center" className="w-[232px] p-0">
          <MonthGrid value={value} max={max} onPick={(m) => { onChange(m); setOpen(false); }} />
        </PopoverContent>
      </Popover>
      <button
        type="button"
        onClick={() => shift(1)}
        disabled={atMax}
        aria-label="Next month"
        className="flex items-center px-1.5 text-fg-subtle transition-colors hover:bg-surface hover:text-fg disabled:opacity-30 disabled:hover:bg-transparent"
      >
        <ChevronRight className="size-4" />
      </button>
    </div>
  );
}

/** The jump grid behind the navigator's label — year stepper + Jan–Dec. */
function MonthGrid({
  value,
  onPick,
  max,
}: {
  value: string; // YYYY-MM
  onPick: (month: string) => void;
  max?: string; // YYYY-MM upper bound (inclusive)
}) {
  const [selY, selM] = value.split('-').map(Number);
  const [year, setYear] = useState<number>(selY || new Date().getFullYear());
  const [maxY, maxM] = (max ?? '').split('-').map(Number);
  const monthDisabled = (mi: number) => !!max && (year > maxY || (year === maxY && mi + 1 > maxM));
  const labels = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  return (
    <div className="p-2.5">
      <div className="mb-2 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setYear((y) => y - 1)}
          aria-label="Previous year"
          className="inline-flex size-6 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-fg"
        >
          <ChevronLeft className="size-4" />
        </button>
        <span className="text-13 font-semibold tabular-nums text-fg">{year}</span>
        <button
          type="button"
          onClick={() => setYear((y) => y + 1)}
          disabled={!!max && year >= maxY}
          aria-label="Next year"
          className="inline-flex size-6 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-fg disabled:opacity-30 disabled:hover:bg-transparent"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>
      <div className="grid grid-cols-3 gap-1">
        {labels.map((lbl, mi) => {
          const selected = year === selY && mi + 1 === selM;
          const disabled = monthDisabled(mi);
          return (
            <button
              key={lbl}
              type="button"
              disabled={disabled}
              onClick={() => onPick(`${year}-${String(mi + 1).padStart(2, '0')}`)}
              className={cn(
                'rounded-md py-1.5 text-12p5 font-medium transition-colors',
                selected
                  ? 'bg-accent-cyan text-brand-navy'
                  : disabled
                    ? 'cursor-not-allowed text-fg-subtle/40'
                    : 'text-fg-muted hover:bg-surface hover:text-fg',
              )}
            >
              {lbl}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function SearchBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="inline-flex items-center gap-1.5 text-12 text-fg-muted">
      <Search className="size-3.5 text-fg-subtle" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Search doctor…"
        className="h-8 w-56 rounded-md bg-elevated px-2 text-12p5 text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
      />
    </label>
  );
}

function Bar({ pct, tone = 'cyan' }: { pct: number; tone?: 'cyan' | 'success' }) {
  return (
    <div className="mt-1 h-1 w-full max-w-[260px] overflow-hidden rounded-full bg-surface">
      <div
        className={cn('h-full rounded-full', tone === 'success' ? 'bg-success' : 'bg-accent-cyan')}
        style={{ width: `${Math.max(pct, 2)}%` }}
      />
    </div>
  );
}

function SkeletonRows({ cols }: { cols: number }) {
  return (
    <>
      {Array.from({ length: 6 }).map((_, i) => (
        <TableRow key={`sk-${i}`}>
          {Array.from({ length: cols }).map((__, j) => (
            <TableCell key={j} className="py-2.5">
              <Skeleton className="h-4 w-32" />
            </TableCell>
          ))}
        </TableRow>
      ))}
    </>
  );
}

function EmptyRow({ cols, search, label }: { cols: number; search: string; label: string }) {
  return (
    <TableRow>
      <TableCell colSpan={cols} className="py-12 text-center text-13 text-fg-muted">
        {search ? `No doctors match "${search}".` : label}
      </TableCell>
    </TableRow>
  );
}

function KpiTile({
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
        ? 'border-l-warning'
        : tone === 'danger'
          ? 'border-l-danger'
          : 'border-l-accent-cyan';
  return (
    <Card className={cn('border-l-4 px-3 py-2.5', accent)}>
      <div className="text-11 font-semibold uppercase tracking-wide text-fg-subtle">{label}</div>
      <div className="mt-0.5 truncate text-18 font-semibold tabular-nums text-fg">{value}</div>
      {sub && <div className="mt-0.5 text-11 text-fg-subtle">{sub}</div>}
    </Card>
  );
}
