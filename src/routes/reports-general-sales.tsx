import { CentresPill } from '@/components/filters/centres-pill';
import { useCentreFilterState } from '@/lib/use-centre-filter-state';
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import {
  CalendarDays,
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  ListChecks,
  ReceiptText,
  Stethoscope,
  TrendingUp,
  UserSquare,
  X,
} from 'lucide-react';
import { ApiError, downloadBlob } from '@/lib/api';
import { type DoctorWiseSummaryRow, type GenderWiseRevenueRow, type GeneralSalesReportType, type GeneralSalesResponse, type SalesDetailRow, type SalesSummaryRow, type ServicesSoldRow, buildDateRange, buildGeneralSalesExportBody, fetchDoctorsForCentres, fetchGeneralSalesFilters, fetchGeneralSalesReport } from '@/lib/reports/general-sales-api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { DoctorFilterPill } from '@/components/filters/doctor-filter-pill';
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { FilterPill, SearchableSelectPill } from '@/components/filters/filter-pill';
import { DateRangePicker, formatDateRangeLabel } from '@/components/filters/date-range-picker';
import { CopyableId } from '@/components/ui/copyable-id';
import { DateTimeCell } from '@/components/ui/date-time-cell';
import { PhoneLink } from '@/components/ui/phone-link';
type TabKey = GeneralSalesReportType;
// Exported for the gate-config test — each sub-report's `gate` must mirror
// the Blade `accountsalesreport` view so crm2/crm3 show the same tabs.
export const TABS: ReadonlyArray<{ key: TabKey; label: string; icon: typeof TrendingUp; gate?: string }> = [
  { key: 'general_revenue_report_summary', label: 'Sales Summary', icon: TrendingUp, gate: 'finance_general_revenue_reports_general_revenue__summary_report' },
  { key: 'general_revenue_report_detail', label: 'Sales Detail', icon: ReceiptText, gate: 'finance_general_revenue_reports_general_revenue__detail_report' },
  { key: 'daily_employee_stats', label: 'Doctor-wise', icon: Stethoscope, gate: 'finance_general_revenue_reports_daily_employee_stats' },
  // Gender-wise + Services Sold are visible to anyone who can open the General
  // Sales Report. They were previously gated on
  // `finance_general_revenue_reports_conversion_report`, which does NOT exist in
  // the crm3 permission set — so the tabs were hidden from every non-super-admin
  // (i.e. the reports looked "missing"). The backend does not separately restrict
  // these report types (ReportType::gate() is null), so the screen's own
  // permission is the right gate.
  { key: 'gender_wise_revenue', label: 'Gender-wise', icon: UserSquare, gate: 'finance_general_revenue_reports_manage' },
  { key: 'services_sold', label: 'Services Sold', icon: ListChecks, gate: 'finance_general_revenue_reports_manage' },
];

// Dedicated Reports-menu routes that open this screen on a specific tab, so
// each menu item highlights correctly (active state is pathname-based).
const PATH_TO_TAB: Record<string, TabKey> = {
  '/reports/gender-wise-sales': 'gender_wise_revenue',
  '/reports/services-sold': 'services_sold',
};
/**
 * Last 30 days INCLUDING today. The earlier "ending yesterday" default
 * silently hid payments taken on the day the user was viewing the
 * report — operators rightly read that as "the report is broken".
 * Using `toLocaleDateString('en-CA')` keeps the ISO Y-m-d shape but
 * resolves in the browser's local time zone (toISOString shifts to UTC
 * and can land on the prior day for positive-offset users like PKT).
 */
function defaultDateRange(): { from: string; to: string } {
  const today = new Date();
  const from = new Date(today);
  from.setDate(from.getDate() - 29);
  const fmt = (d: Date) => d.toLocaleDateString('en-CA');
  return {
    from: fmt(from),
    to: fmt(today),
  };
}
export default function GeneralSalesReportPage() {
  const { has } = usePermissions();
  const canView = has('finance_general_revenue_reports_manage');
  // FDM is limited to same-day figures on this report. The server is the
  // authority — GeneralSalesReportRequest forces the range to today for the
  // FDM role — so this just keeps the UI honest by locking the date picker.
  const { user } = useAuth();
  const todayOnly = user?.role === 'FDM';
  // Active tab resolves from (1) an explicit ?tab (in-page switches / refresh),
  // then (2) the dedicated route's path (deep-linked menu items), else the
  // summary. The Reports menu links to /reports/gender-wise-sales and
  // /reports/services-sold so each item highlights correctly.
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlTab = searchParams.get('tab');
  const pathTab = PATH_TO_TAB[location.pathname];
  const activeTab: TabKey = (TABS.some((t) => t.key === urlTab)
    ? urlTab
    : (pathTab ?? 'general_revenue_report_summary')) as TabKey;
  const setActiveTab = (key: TabKey) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('tab', key);
        return next;
      },
      { replace: true },
    );
  };
  const initial = useMemo(() => {
    if (todayOnly) {
      const t = new Date().toLocaleDateString('en-CA');
      return { from: t, to: t };
    }
    return defaultDateRange();
  }, [todayOnly]);
  const [dateFrom, setDateFrom] = useState(initial.from);
  const [dateTo, setDateTo] = useState(initial.to);
  const { centreIds, setCentreIds, centresLocked } = useCentreFilterState();
  const [serviceId, setServiceId] = useState<string>('');
  const [doctorId, setDoctorId] = useState<string>('');
  const [genderId, setGenderId] = useState<string>('');
  const filters = useQuery({
    queryKey: ['reports', 'general-sales', 'filters'] as const,
    queryFn: ({ signal }) => fetchGeneralSalesFilters(signal),
    enabled: canView,
  });
  // Centre-narrowed doctor list — only fires when at least one centre is
  // picked. The Doctor-wise tab uses this; other tabs ignore it. Same
  // standard pattern as the Doctor Ratings report.
  const doctorsForCentres = useQuery({
    queryKey: ['reports', 'general-sales', 'doctors', centreIds] as const,
    queryFn: ({ signal }) => fetchDoctorsForCentres(centreIds, signal),
    enabled: canView && centreIds.length > 0,
    placeholderData: keepPreviousData,
  });
  const doctorOptions = useMemo(() => {
    if (centreIds.length > 0) return doctorsForCentres.data ?? [];
    return filters.data?.doctors ?? [];
  }, [centreIds, doctorsForCentres.data, filters.data?.doctors]);
  // Drop the selected doctor when it disappears from the narrowed list so
  // we never submit a doctor_id that's no longer valid for the picked
  // centres.
  useEffect(() => {
    if (!doctorId) return;
    if (doctorOptions.length === 0 && centreIds.length > 0 && !doctorsForCentres.isLoading) {
      setDoctorId('');
      return;
    }
    const stillPresent = doctorOptions.some((d) => String(d.id) === doctorId);
    if (!stillPresent && doctorOptions.length > 0) setDoctorId('');
  }, [doctorOptions, doctorId, centreIds.length, doctorsForCentres.isLoading]);
  type ReportOverride = {
    report_type: TabKey;
    date_range: string;
    location_id?: number[];
    location_id_com?: number[];
    service_id?: number | null;
    doctor_id?: number | null;
    gender_id?: string | null;
  };
  const buildPayload = (overrides?: Partial<ReportOverride>): ReportOverride => {
    const base: ReportOverride = {
      report_type: activeTab,
      date_range: buildDateRange(dateFrom, dateTo),
      service_id: serviceId ? Number(serviceId) : null,
      doctor_id: doctorId ? Number(doctorId) : null,
      gender_id: genderId || null,
    };
    if (centreIds.length > 0) {
      // Detail report uses `location_id_com`, others use `location_id`.
      if (activeTab === 'general_revenue_report_detail') {
        base.location_id_com = centreIds;
      } else {
        base.location_id = centreIds;
      }
    }
    return { ...base, ...(overrides ?? {}) };
  };
  const report = useMutation({
    mutationFn: (overrides?: Partial<ReportOverride>) =>
      fetchGeneralSalesReport(buildPayload(overrides)),
    onError: (err) => toast.error((err as ApiError).message || 'Could not load report'),
  });
  // Re-run automatically when the active tab changes so users see results
  // for the new sub-report immediately. Filters stay sticky across tabs.
  useEffect(() => {
    if (!canView) return;
    report.mutate(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);
  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">General Sales Reports</h1>
          <p className="mt-2 text-13 text-fg-muted">You don't have permission to view these reports.</p>
        </Card>
      </div>
    );
  }
  const clearFilters = () => {
    const def = defaultDateRange();
    setDateFrom(def.from);
    setDateTo(def.to);
    setCentreIds([]);
    setServiceId('');
    setDoctorId('');
    setGenderId('');
    report.mutate({
      date_range: buildDateRange(def.from, def.to),
      service_id: null,
      doctor_id: null,
      gender_id: null,
    });
  };
  const hasFilters =
    centreIds.length > 0 ||
    serviceId !== '' ||
    doctorId !== '' ||
    genderId !== '' ||
    dateFrom !== initial.from ||
    dateTo !== initial.to;
  return (
    <div className="mx-auto max-w-[1500px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">General Sales Reports</h1>
        <p className="text-12p5 text-fg-subtle">
          Five views of revenue: summary, per-patient detail, doctor-wise, gender-wise, and services sold.
        </p>
      </div>
      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1 border-b border-hairline">
        {TABS.map((t) => {
          const active = activeTab === t.key;
          const allowed = !t.gate || has(t.gate);
          if (!allowed) return null;
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={cn(
                '-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-12p5 font-medium transition-colors',
                active ? 'border-accent-cyan text-fg' : 'border-transparent text-fg-muted hover:text-fg',
              )}
            >
              <Icon className="size-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>
      {/* Filters */}
      <Card className="px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <CentresPill
            options={filters.data?.locations ?? []}
            value={centreIds}
            onChange={setCentreIds}
            loading={filters.isLoading}
            locked={centresLocked}
          />
          {activeTab === 'services_sold' && (
            <SearchableSelectPill
              icon={ListChecks}
              label="Service"
              options={filters.data?.services ?? []}
              value={serviceId}
              onChange={setServiceId}
            />
          )}
          {activeTab === 'daily_employee_stats' && (
            <DoctorFilterPill doctors={doctorOptions} value={doctorId} onChange={setDoctorId} />
          )}
          {activeTab === 'gender_wise_revenue' && (
            <FilterSelect
              icon={UserSquare}
              label="Gender"
              placeholder="All genders"
              value={genderId}
              onChange={setGenderId}
              options={(filters.data?.genders ?? []).map((g) => ({ value: g.id, label: g.name }))}
              loading={filters.isLoading}
            />
          )}
          {todayOnly ? (
            // FDM is locked to today — show a static, non-interactive chip
            // instead of the date-range picker. The server enforces this too.
            <div
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-surface px-2.5 text-12p5 font-medium text-fg-muted ring-1 ring-inset ring-hairline"
              title="Your role can view today's figures only"
            >
              <CalendarDays className="size-3.5" /> Today only
            </div>
          ) : (
            <FilterPill
              icon={CalendarDays}
              label="Date range"
              value={formatDateRangeLabel(dateFrom, dateTo)}
              onClear={() => {
                const def = defaultDateRange();
                setDateFrom(def.from);
                setDateTo(def.to);
              }}
              popoverWidth="w-[300px]"
              popover={
                <DateRangePicker
                  from={dateFrom}
                  to={dateTo}
                  presets={['today', 'yesterday', 'last7days', 'thisweek', 'thismonth', 'lastmonth', 'last30days']}
                  onChange={(from, to) => {
                    setDateFrom(from);
                    setDateTo(to);
                  }}
                />
              }
            />
          )}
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
              disabled={!dateFrom || !dateTo}
              onClick={() =>
                downloadBlob(
                  'POST',
                  '/api/reports/general-sales/export',
                  buildGeneralSalesExportBody({ ...buildPayload(), format: 'pdf' }),
                ).catch((e) => toast.error((e as ApiError).message || 'Could not export PDF'))
              }
            >
              <FileText className="size-3.5" /> PDF
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={!dateFrom || !dateTo}
              onClick={() =>
                downloadBlob(
                  'POST',
                  '/api/reports/general-sales/export',
                  buildGeneralSalesExportBody({ ...buildPayload(), format: 'excel' }),
                ).catch((e) => toast.error((e as ApiError).message || 'Could not export Excel'))
              }
            >
              <FileSpreadsheet className="size-3.5" /> Excel
            </Button>
            <Button
              size="sm"
              onClick={() => report.mutate(undefined)}
              disabled={report.isPending || filters.isLoading || !dateFrom || !dateTo}
            >
              {report.isPending && <Spinner />} Load report
            </Button>
          </div>
        </div>
      </Card>
      {filters.error && (
        <ErrorBox>Couldn't load filters: {(filters.error as Error).message}</ErrorBox>
      )}
      {/* Result */}
      <ReportResult
        tab={activeTab}
        response={report.data}
        isPending={report.isPending}
        doctorFiltered={doctorId !== ''}
      />
    </div>
  );
}
// ---------------------------------------------------------------------------
// Result switch — picks the right table based on tab.
// ---------------------------------------------------------------------------
function ReportResult({
  tab,
  response,
  isPending,
  doctorFiltered,
}: {
  tab: TabKey;
  response: GeneralSalesResponse<unknown> | undefined;
  isPending: boolean;
  doctorFiltered: boolean;
}) {
  if (!response && isPending) {
    return (
      <Card className="px-4 py-6 space-y-3">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-32 w-full" />
      </Card>
    );
  }
  if (!response) {
    return (
      <Card className="px-4 py-12 text-center text-13 text-fg-muted">
        Click <span className="font-medium text-fg">Load report</span> to fetch results.
      </Card>
    );
  }
  switch (tab) {
    case 'general_revenue_report_summary':
      return <SummaryTable response={response as GeneralSalesResponse<SalesSummaryRow>} />;
    case 'general_revenue_report_detail':
      return <DetailTable response={response as GeneralSalesResponse<SalesDetailRow>} />;
    case 'daily_employee_stats':
      return (
        <DoctorWiseTable
          response={response as GeneralSalesResponse<DoctorWiseSummaryRow>}
          showTotal={doctorFiltered}
        />
      );
    case 'gender_wise_revenue':
      return <GenderWiseTable response={response as GeneralSalesResponse<GenderWiseRevenueRow>} />;
    case 'services_sold':
      return <ServicesSoldTable response={response as GeneralSalesResponse<ServicesSoldRow>} />;
  }
}
// ---------------------------------------------------------------------------
// Totals breakdown panel — Cash / Card / Bank → Gross → Refund (with split)
// → Net Sales. Renders below the Summary and Detail tables. The per-mode
// refund split isn't supplied by the backend (only a single `total_refund`),
// so the breakdown rows show zeros when refund is zero, otherwise the
// total is shown as a bucketed catch-all on Cash. This matches the legacy
// Blade view's behaviour (refund split column never populated there either).
// ---------------------------------------------------------------------------
function TotalsBreakdownPanel({
  totals,
}: {
  totals: Partial<{
    total_revenue_cash_in: number;
    total_revenue_card_in: number;
    total_revenue_bank_in: number;
    total_refund: number;
    total_revenue: number;
  }>;
}) {
  const cash = Number(totals.total_revenue_cash_in ?? 0);
  const card = Number(totals.total_revenue_card_in ?? 0);
  const bank = Number(totals.total_revenue_bank_in ?? 0);
  const gross = cash + card + bank;
  const refund = Number(totals.total_refund ?? 0);
  // Prefer the server-supplied net (which includes any platform-specific
  // adjustments) but fall back to gross − refund if the field is missing.
  const net = totals.total_revenue !== undefined ? Number(totals.total_revenue) : gross - refund;
  return (
    <div className="border-t border-hairline">
      <dl className="divide-y divide-hairline">
        <BreakdownRow label="Cash" value={cash} />
        <BreakdownRow label="Card" value={card} />
        <BreakdownRow label="Bank/Wire Transfer" value={bank} />
        <BreakdownRow label="Gross Sales" value={gross} bold />
        <div className="grid grid-cols-[1fr_auto] items-start gap-x-3 px-4 py-3">
          <div className="text-13 font-semibold text-fg">Refund Out</div>
          <div className="text-end text-13 tabular-nums text-fg-muted">
            ({formatCurrency(refund)})
          </div>
          <div className="col-span-2 mt-2 ml-auto w-full max-w-[420px] rounded-md border border-hairline bg-surface/40">
            <RefundBucket label="Cash" value={0} />
            <RefundBucket label="Card" value={0} />
            <RefundBucket label="Bank/Wire Transfer" value={refund > 0 ? refund : 0} />
          </div>
        </div>
        <BreakdownRow label="Net Sales" value={net} bold />
      </dl>
    </div>
  );
}
function BreakdownRow({
  label,
  value,
  bold,
}: {
  label: string;
  value: number;
  bold?: boolean;
}) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-x-3 px-4 py-3">
      <dt className={cn('text-13 text-fg', bold && 'font-semibold')}>{label}</dt>
      <dd className={cn('text-end text-13 tabular-nums text-fg', bold && 'font-semibold')}>
        {formatCurrency(value)}
      </dd>
    </div>
  );
}
function RefundBucket({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between border-b border-hairline px-3 py-1.5 last:border-b-0">
      <span className="text-12 font-medium text-fg-subtle">{label}</span>
      <span className="text-12 tabular-nums text-fg-subtle">{formatCurrency(value)}</span>
    </div>
  );
}
// ---------------------------------------------------------------------------
// Sales Summary — flat table with totals row.
// ---------------------------------------------------------------------------
function SummaryTable({ response }: { response: GeneralSalesResponse<SalesSummaryRow> }) {
  const rows = response.rows;
  const t = response.totals;
  return (
    <Card className="overflow-hidden">
      <ResultHeader response={response} title="Sales summary" />
      <Table>
        <TableHeader>
          <TableRow className="border-b border-hairline">
            <TableHead className="w-[20%] pl-4">Centre</TableHead>
            <TableHead className="w-[12%]">City</TableHead>
            <TableHead className="w-[12%]">Region</TableHead>
            <TableHead className="w-[10%] text-end">Cash in</TableHead>
            <TableHead className="w-[10%] text-end">Card in</TableHead>
            <TableHead className="w-[10%] text-end">Bank in</TableHead>
            <TableHead className="w-[10%] text-end">Refund out</TableHead>
            <TableHead className="w-[16%] pr-4 text-end">In hand</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 && (
            <TableRow>
              <TableCell colSpan={8} className="py-12 text-center text-13 text-fg-muted">
                No sales recorded for these filters.
              </TableCell>
            </TableRow>
          )}
          {rows.map((r) => (
            <TableRow key={r.id}>
              <TableCell className="py-2 pl-4 text-13 font-medium text-fg">{r.name}</TableCell>
              <TableCell className="text-12p5 text-fg-muted">{r.city ?? '—'}</TableCell>
              <TableCell className="text-12p5 text-fg-muted">{r.region ?? '—'}</TableCell>
              <Money value={r.revenue_cash_in} />
              <Money value={r.revenue_card_in} />
              <Money value={r.revenue_bank_in} />
              <Money value={r.refund_out} negative />
              <Money value={r.in_hand} className="pr-4 text-fg" />
            </TableRow>
          ))}
        </TableBody>
        {rows.length > 0 && t.total_revenue !== undefined && (
          <tfoot>
            <TableRow className="border-t border-hairline bg-surface/30">
              <TableCell colSpan={3} className="py-2 pl-4 text-12p5 font-semibold uppercase tracking-wide text-fg-subtle">
                Totals
              </TableCell>
              <Money value={t.total_revenue_cash_in ?? 0} bold />
              <Money value={t.total_revenue_card_in ?? 0} bold />
              <Money value={t.total_revenue_bank_in ?? 0} bold />
              <Money value={t.total_refund ?? 0} negative bold />
              <Money value={t.total_revenue ?? 0} bold className="pr-4" />
            </TableRow>
          </tfoot>
        )}
      </Table>
      {rows.length > 0 && <TotalsBreakdownPanel totals={t} />}
    </Card>
  );
}
// ---------------------------------------------------------------------------
// Sales Detail — nested per-centre with expandable patient rows.
// ---------------------------------------------------------------------------
export function DetailTable({ response }: { response: GeneralSalesResponse<SalesDetailRow> }) {
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const toggle = (id: number) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const rows = response.rows;
  return (
    <Card className="overflow-hidden">
      <ResultHeader response={response} title="Sales detail" />
      {rows.length === 0 && (
        <p className="py-12 text-center text-13 text-fg-muted">No transactions for these filters.</p>
      )}
      {rows.map((centre) => {
        const isOpen = expanded.has(centre.id);
        const txns = centre.revenue_data ?? [];
        return (
          <div key={centre.id} className="border-b border-hairline last:border-b-0">
            <button
              type="button"
              onClick={() => toggle(centre.id)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-start transition-colors hover:bg-surface"
            >
              <div className="flex items-center gap-2">
                {isOpen ? <ChevronDown className="size-4 text-fg-subtle" /> : <ChevronRight className="size-4 text-fg-subtle" />}
                <span className="text-13p5 font-semibold text-fg">{centre.name}</span>
                <span className="text-11p5 text-fg-subtle">
                  {centre.city ?? '—'} · {centre.region ?? '—'}
                </span>
              </div>
              <Badge variant="neutral" className="text-11">
                {txns.length} transaction{txns.length === 1 ? '' : 's'}
              </Badge>
            </button>
            {isOpen && (
              <div className="border-t border-hairline">
                <Table>
                  <TableHeader>
                    <TableRow className="border-b border-hairline">
                      <TableHead className="w-[10%] pl-4">Date</TableHead>
                      <TableHead className="w-[20%]">Patient</TableHead>
                      <TableHead className="w-[10%]">Phone</TableHead>
                      <TableHead className="w-[10%]">Type</TableHead>
                      <TableHead className="w-[10%]">Mode</TableHead>
                      <TableHead className="w-[8%] text-end">Cash</TableHead>
                      <TableHead className="w-[8%] text-end">Card</TableHead>
                      <TableHead className="w-[8%] text-end">Bank</TableHead>
                      <TableHead className="w-[8%] text-end">Refund</TableHead>
                      <TableHead className="w-[8%] pr-4 text-end">Balance</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {txns.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={10} className="py-6 text-center text-12p5 text-fg-muted">
                          No transactions in this centre.
                        </TableCell>
                      </TableRow>
                    )}
                    {txns.map((tx, idx) => (
                      <TableRow key={`${centre.id}-${idx}-${tx.patient_id ?? idx}`}>
                        <TableCell className="py-2 pl-4 text-fg-muted">
                          <DateTimeCell value={tx.created_at} />
                        </TableCell>
                        <TableCell className="text-12p5 text-fg">
                          <div className="truncate">{tx.patient ?? '—'}</div>
                          {(tx.patient_id != null || tx.gender) && (
                            <div className="flex items-center gap-1 text-11 text-fg-subtle">
                              {tx.patient_id != null && (
                                <CopyableId
                                  value={String(tx.patient_id)}
                                  ariaLabel={`Copy patient id ${tx.patient_id}`}
                                  className="text-11 text-fg-subtle"
                                >
                                  #{tx.patient_id}
                                </CopyableId>
                              )}
                              {tx.patient_id != null && tx.gender && <span>·</span>}
                              {tx.gender && <span>{tx.gender}</span>}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-12 text-fg-muted">
                          {tx.phone ? <PhoneLink phone={tx.phone} /> : '—'}
                        </TableCell>
                        <TableCell className="text-12 text-fg-muted">{tx.transtype ?? '—'}</TableCell>
                        <TableCell className="text-12 text-fg-muted">{tx.payment_mode ?? '—'}</TableCell>
                        <Money value={tx.revenue_cash_in} />
                        <Money value={tx.revenue_card_in} />
                        <Money value={tx.revenue_bank_in} />
                        <Money value={tx.refund_out} negative />
                        <Money value={tx.balance} className="pr-4 text-fg" />
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        );
      })}
      {rows.length > 0 && <TotalsBreakdownPanel totals={response.totals} />}
    </Card>
  );
}
// ---------------------------------------------------------------------------
// Doctor-wise — grouped by doctor; each row expands to show service-wise breakdown.
// ---------------------------------------------------------------------------
export function DoctorWiseTable({
  response,
  showTotal,
}: {
  response: GeneralSalesResponse<DoctorWiseSummaryRow>;
  showTotal: boolean;
}) {
  const rows = response.rows;
  // Sum every service amount across the displayed doctor(s). Surfaced as a
  // footer row only when a single doctor is filtered, so the operator sees
  // that doctor's overall total instead of eyeballing the service lines.
  const total = rows.reduce(
    (sum, doc) => sum + (doc.records ?? []).reduce((s, r) => s + Number(r.amount ?? 0), 0),
    0,
  );
  return (
    <Card className="overflow-hidden">
      <ResultHeader response={response} title="Doctor-wise summary" />
      <Table>
        <TableHeader>
          <TableRow className="border-b border-hairline">
            <TableHead className="w-[40%] pl-4">Doctor</TableHead>
            <TableHead className="w-[40%]">Service</TableHead>
            <TableHead className="w-[20%] pr-4 text-end">Amount</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 && (
            <TableRow>
              <TableCell colSpan={3} className="py-12 text-center text-13 text-fg-muted">
                No data for these filters.
              </TableCell>
            </TableRow>
          )}
          {rows.flatMap((doc) => {
            // Backend can return doctors without a `records` field if no
            // services fall in the date range. Treat that as an empty list.
            const records = doc.records ?? [];
            if (records.length === 0) {
              return [
                <TableRow key={`doc-${doc.id}-empty`}>
                  <TableCell className="py-2 pl-4 text-13 font-medium text-fg">{doc.name}</TableCell>
                  <TableCell colSpan={2} className="py-2 pr-4 text-12p5 text-fg-muted">
                    No services in range
                  </TableCell>
                </TableRow>,
              ];
            }
            return records.map((r, idx) => (
              <TableRow key={`doc-${doc.id}-rec-${r.id}-${idx}`} className="group">
                <TableCell className="py-2 pl-4">
                  {idx === 0 ? (
                    <span className="text-13 font-medium text-fg">{doc.name}</span>
                  ) : (
                    <span className="text-11p5 text-fg-subtle">↳</span>
                  )}
                </TableCell>
                <TableCell className="text-12p5 text-fg-muted">{r.name}</TableCell>
                <Money value={r.amount} className="pr-4 text-fg" bold />
              </TableRow>
            ));
          })}
        </TableBody>
        {showTotal && rows.length > 0 && (
          <tfoot>
            <TableRow className="border-t border-hairline bg-surface/30">
              <TableCell colSpan={2} className="py-2 pl-4 text-12p5 font-semibold uppercase tracking-wide text-fg-subtle">
                Total
              </TableCell>
              <Money value={total} bold className="pr-4" />
            </TableRow>
          </tfoot>
        )}
      </Table>
    </Card>
  );
}
// ---------------------------------------------------------------------------
// Gender-wise — hero summary card + per-centre/service grid. Replaces the
// older flat table with a richer breakdown matching the legacy print view.
// ---------------------------------------------------------------------------
function GenderWiseTable({ response }: { response: GeneralSalesResponse<GenderWiseRevenueRow> }) {
  const rows = response.rows;
  // Roll the row collection into a single grand-total row so the hero card
  // can render Total Male, Total Female, and Grand Total without asking the
  // backend for an extra aggregation.
  const totals = useMemo(() => {
    let male = 0;
    let female = 0;
    let unknown = 0;
    let maleCount = 0;
    let femaleCount = 0;
    let unknownCount = 0;
    let total = 0;
    let totalCount = 0;
    for (const r of rows) {
      male += Number(r.male_revenue ?? 0);
      female += Number(r.female_revenue ?? 0);
      unknown += Number(r.unknown_gender_revenue ?? 0);
      maleCount += Number(r.male_count ?? 0);
      femaleCount += Number(r.female_count ?? 0);
      unknownCount += Number(r.unknown_gender_count ?? 0);
      total += Number(r.total_revenue ?? 0);
      totalCount += Number(r.total_count ?? 0);
    }
    return { male, female, unknown, maleCount, femaleCount, unknownCount, total, totalCount };
  }, [rows]);
  if (rows.length === 0) {
    return (
      <Card className="overflow-hidden">
        <ResultHeader response={response} title="Gender-wise revenue" />
        <div className="py-12 text-center text-13 text-fg-muted">
          No data for these filters.
        </div>
      </Card>
    );
  }
  return (
    <div className="space-y-4">
      <ResultHeader response={response} title="Gender-wise revenue" standalone />
      {/* Overall summary hero */}
      <div className="overflow-hidden rounded-xl bg-gradient-to-br from-brand-blue via-accent-cyan/80 to-accent-cyan p-1 shadow-sm">
        <div className="rounded-[10px] bg-gradient-to-br from-brand-blue to-accent-cyan px-6 py-5">
          <h3 className="text-center text-14 font-semibold tracking-wide text-white">
            Overall Summary
          </h3>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <SummaryTile
              label="Total Male Revenue"
              amount={totals.male}
              count={totals.maleCount}
            />
            <SummaryTile
              label="Total Female Revenue"
              amount={totals.female}
              count={totals.femaleCount}
            />
            <SummaryTile
              label="Grand Total"
              amount={totals.total}
              count={totals.totalCount}
            />
          </div>
        </div>
      </div>
      {/* Per-row cards */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {rows.map((r) => (
          <GenderRowCard key={r.id} row={r} />
        ))}
      </div>
    </div>
  );
}
function SummaryTile({ label, amount, count }: { label: string; amount: number; count: number }) {
  return (
    <div className="rounded-lg bg-white/10 px-4 py-3 text-center text-white ring-1 ring-inset ring-white/10">
      <div className="text-11 font-medium uppercase tracking-wide text-white/80">{label}</div>
      <div className="mt-1 text-22 font-bold tabular-nums">{formatCurrency(amount)}</div>
      <div className="mt-0.5 text-11 text-white/70">
        {count.toLocaleString()} transactions
      </div>
    </div>
  );
}
function GenderRowCard({ row }: { row: GenderWiseRevenueRow }) {
  const male = Number(row.male_revenue ?? 0);
  const female = Number(row.female_revenue ?? 0);
  const unknown = Number(row.unknown_gender_revenue ?? 0);
  const total = Number(row.total_revenue ?? 0);
  return (
    <Card className="px-4 py-4">
      <h4 className="mb-3 text-14 font-semibold text-fg">{row.name}</h4>
      <div className="space-y-2">
        {male > 0 && (
          <GenderStat
            tone="male"
            label="Male Revenue"
            amount={male}
            count={Number(row.male_count ?? 0)}
          />
        )}
        {female > 0 && (
          <GenderStat
            tone="female"
            label="Female Revenue"
            amount={female}
            count={Number(row.female_count ?? 0)}
          />
        )}
        {unknown > 0 && (
          <GenderStat
            tone="unknown"
            label="Unknown Revenue"
            amount={unknown}
            count={Number(row.unknown_gender_count ?? 0)}
          />
        )}
        <GenderStat
          tone="total"
          label="Total Revenue"
          amount={total}
          count={Number(row.total_count ?? 0)}
        />
      </div>
    </Card>
  );
}
function GenderStat({
  tone,
  label,
  amount,
  count,
}: {
  tone: 'male' | 'female' | 'unknown' | 'total';
  label: string;
  amount: number;
  count: number;
}) {
  const palette =
    tone === 'male'
      ? 'bg-accent-cyan/10 text-accent-cyan ring-accent-cyan/20'
      : tone === 'female'
        ? 'bg-rose-500/10 text-rose-500 ring-rose-500/20'
        : tone === 'unknown'
          ? 'bg-warning/10 text-warning ring-warning/20'
          : 'bg-surface text-fg-muted ring-hairline';
  const icon = tone === 'male' ? '👨' : tone === 'female' ? '👩' : tone === 'unknown' ? '❓' : '📊';
  return (
    <div className={cn('flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 ring-1 ring-inset', palette)}>
      <div className="flex items-center gap-1.5">
        <span className="text-14" aria-hidden>
          {icon}
        </span>
        <span className="text-12 font-medium">{label}</span>
      </div>
      <div className="text-end">
        <div className="text-13 font-semibold tabular-nums text-fg">
          {formatCurrency(amount)}
        </div>
        <div className="text-11 text-fg-subtle tabular-nums">
          {count.toLocaleString()} transactions
        </div>
      </div>
    </div>
  );
}
// ---------------------------------------------------------------------------
// Services Sold — header + most/least cards + searchable table with names,
// centre, sold count, and service price.
// ---------------------------------------------------------------------------
function ServicesSoldTable({ response }: { response: GeneralSalesResponse<ServicesSoldRow> }) {
  const rows = response.rows;
  const totals = response.totals;
  const [search, setSearch] = useState('');
  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        (r.service_name ?? '').toLowerCase().includes(q) ||
        (r.centre_name ?? '').toLowerCase().includes(q),
    );
  }, [rows, search]);
  return (
    <div className="space-y-4">
      {/* Title band */}
      <div className="rounded-t-lg bg-fg px-5 py-3 text-white">
        <h2 className="text-15 font-semibold">Services Sales Count Report</h2>
      </div>
      {/* Most / Least sold */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <RankCard
          label="Most Sold Service"
          ranking={totals.most_sold ?? null}
          tone="positive"
        />
        <RankCard
          label="Least Sold Service"
          ranking={totals.least_sold ?? null}
          tone="muted"
        />
      </div>
      {/* Duration & search */}
      <Card className="px-5 py-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="text-12p5 text-fg-muted">
            <div>
              <span className="font-semibold text-fg">Duration:</span>{' '}
              {response.meta.start_date && response.meta.end_date
                ? `${response.meta.start_date} to ${response.meta.end_date}`
                : '—'}
            </div>
            <div className="mt-0.5">
              <span className="font-semibold text-fg">Date:</span>{' '}
              {new Date().toISOString().slice(0, 10)}
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-12p5 text-fg-muted">
            Search:
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter rows…"
              className="h-8 w-56 rounded-md bg-elevated px-2 text-12p5 text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            />
          </label>
        </div>
      </Card>
      {/* Table */}
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[40%] pl-4">Service Name</TableHead>
              <TableHead className="w-[28%]">Centre</TableHead>
              <TableHead className="w-[12%] text-end">Sold</TableHead>
              <TableHead className="w-[20%] pr-4 text-end">Service Price</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredRows.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="py-12 text-center text-13 text-fg-muted">
                  {search ? `No services match "${search}".` : 'No services sold for these filters.'}
                </TableCell>
              </TableRow>
            )}
            {filteredRows.map((r, i) => (
              <TableRow key={`${r.service_id}-${r.location_id ?? 'all'}-${i}`}>
                <TableCell className="py-2 pl-4 text-12p5 font-medium text-accent-cyan">
                  {r.service_name ?? `Service #${r.service_id}`}
                </TableCell>
                <TableCell className="text-12p5 text-fg-muted">
                  {r.centre_name ?? (r.location_id == null ? 'All centres' : `Centre #${r.location_id}`)}
                </TableCell>
                <TableCell className="text-end text-13 font-medium tabular-nums text-fg">
                  {Number(r.total_sold ?? 0).toLocaleString()}
                </TableCell>
                <TableCell className="pr-4 text-end text-13 tabular-nums text-fg-muted">
                  {formatCurrency(Number(r.service_price ?? 0))}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
function RankCard({
  label,
  ranking,
  tone,
}: {
  label: string;
  ranking: { service_id: number; service_name: string | null; total_sold: number } | null;
  tone: 'positive' | 'muted';
}) {
  return (
    <Card className="px-4 py-4 text-center">
      <div className="text-12 font-semibold uppercase tracking-wide text-fg-subtle">{label}</div>
      <div
        className={cn(
          'mt-1 text-16 font-semibold tabular-nums',
          tone === 'positive' ? 'text-accent-cyan' : 'text-fg-muted',
        )}
      >
        {ranking
          ? `${ranking.service_name ?? `Service #${ranking.service_id}`} (${ranking.total_sold})`
          : '—'}
      </div>
    </Card>
  );
}
// ---------------------------------------------------------------------------
// Helpers.
// ---------------------------------------------------------------------------
function ResultHeader({
  response,
  title,
  standalone,
}: {
  response: GeneralSalesResponse<unknown>;
  title: string;
  /** When true, renders as a standalone header (used outside a Card wrapper). */
  standalone?: boolean;
}) {
  const range =
    response.meta.start_date && response.meta.end_date
      ? `${response.meta.start_date} → ${response.meta.end_date}`
      : '';
  return (
    <header
      className={cn(
        'flex items-center justify-between',
        standalone
          ? 'rounded-lg border border-hairline bg-elevated px-4 py-3 shadow-xs'
          : 'border-b border-hairline px-4 py-3',
      )}
    >
      <h2 className="flex items-center gap-2 text-14 font-semibold text-fg">
        <TrendingUp className="size-4 text-accent-cyan" /> {title}
        <span className="text-11p5 font-normal text-fg-subtle">
          {response.rows.length} {response.rows.length === 1 ? 'row' : 'rows'}
        </span>
      </h2>
      {range && <span className="text-11p5 text-fg-subtle">{range}</span>}
    </header>
  );
}
function Money({
  value,
  negative,
  bold,
  className,
}: {
  value: number;
  negative?: boolean;
  bold?: boolean;
  className?: string;
}) {
  return (
    <TableCell
      className={cn(
        'text-end text-12p5 tabular-nums',
        negative ? 'text-danger' : 'text-fg-muted',
        bold && 'font-semibold text-fg',
        className,
      )}
    >
      {formatCurrency(value)}
    </TableCell>
  );
}
function FilterSelect({
  icon: Icon,
  label,
  placeholder,
  value,
  onChange,
  options,
  loading,
}: {
  icon?: typeof Stethoscope;
  label: string;
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  loading: boolean;
}) {
  return (
    <label className="inline-flex h-8 items-center gap-1 rounded-lg bg-elevated px-2 text-12p5 text-fg-muted shadow-xs ring-1 ring-inset ring-hairline">
      {Icon && <Icon className="size-3.5 text-fg-subtle" />}
      <span className="text-11 font-medium text-fg-subtle">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={loading}
        className="bg-transparent pr-1 text-fg focus:outline-none disabled:opacity-50"
      >
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
