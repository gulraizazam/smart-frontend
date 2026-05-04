import { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  CalendarDays,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  Filter,
  Search,
  Stethoscope,
  X,
} from 'lucide-react';
import { ApiError, downloadBlob } from '@/lib/api';
import {
  type DoctorRevenueFilters,
  type DoctorRevenueRow,
  type DoctorRevenueDetailResponse,
  buildDateRange,
  buildDoctorRevenueExportBody,
  fetchDoctorRevenueDetail,
  fetchDoctorRevenueFilters,
  fetchDoctorRevenueReport,
} from '@/lib/reports/doctor-revenue-api';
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { FilterPill } from '@/components/filters/filter-pill';
import { DateRangePicker, formatDateRangeLabel } from '@/components/filters/date-range-picker';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';

function defaultDateRange(): { from: string; to: string } {
  const to = new Date();
  to.setDate(to.getDate() - 1);
  const from = new Date(to);
  from.setDate(from.getDate() - 30);
  return {
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
  };
}

export default function DoctorRevenueReportPage() {
  const { has } = usePermissions();
  const canView = has('doctor_revenue_manage') || has('finance_doctor_revenue_manage');

  const initial = useMemo(defaultDateRange, []);
  const [dateFrom, setDateFrom] = useState(initial.from);
  const [dateTo, setDateTo] = useState(initial.to);
  const [centreIds, setCentreIds] = useState<number[]>([]);
  const [search, setSearch] = useState('');
  const [drilldown, setDrilldown] = useState<{ id: number; name: string } | null>(null);

  const filters = useQuery({
    queryKey: ['reports', 'doctor-revenue', 'filters'] as const,
    queryFn: ({ signal }) => fetchDoctorRevenueFilters(signal),
    enabled: canView,
  });

  type ReportOverride = {
    date_range: string;
    centre_id: number[];
  };

  const buildPayload = (overrides?: Partial<ReportOverride>): ReportOverride => ({
    date_range: overrides?.date_range ?? buildDateRange(dateFrom, dateTo),
    centre_id: overrides?.centre_id ?? centreIds,
  });

  const report = useMutation({
    mutationFn: (overrides?: Partial<ReportOverride>) => {
      const p = buildPayload(overrides);
      return fetchDoctorRevenueReport({
        date_range: p.date_range,
        centre_id: p.centre_id.length > 0 ? p.centre_id : undefined,
      });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not load report'),
  });

  const detail = useMutation({
    mutationFn: (doctorId: number) => {
      const p = buildPayload();
      return fetchDoctorRevenueDetail({
        date_range: p.date_range,
        centre_id: p.centre_id.length > 0 ? p.centre_id : undefined,
        doctor_id: doctorId,
      });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not load detail'),
  });

  const rows = report.data?.rows ?? [];
  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => r.doctor_name.toLowerCase().includes(q));
  }, [rows, search]);

  const clearFilters = () => {
    const def = defaultDateRange();
    setDateFrom(def.from);
    setDateTo(def.to);
    setCentreIds([]);
    setSearch('');
  };

  const hasFilters =
    centreIds.length > 0 ||
    search.trim() !== '' ||
    dateFrom !== initial.from ||
    dateTo !== initial.to;

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Doctor Revenue Report</h1>
          <p className="mt-2 text-[13px] text-fg-muted">You don't have permission to view this report.</p>
        </Card>
      </div>
    );
  }

  const exportPayload = (format: 'pdf' | 'excel') =>
    buildDoctorRevenueExportBody({
      date_range: buildDateRange(dateFrom, dateTo),
      centre_id: centreIds.length > 0 ? centreIds : undefined,
      format,
    });

  const openDoctor = (row: DoctorRevenueRow) => {
    setDrilldown({ id: row.doctor_id, name: row.doctor_name });
    detail.mutate(row.doctor_id);
  };

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Doctor Revenue Report</h1>
        <p className="text-[12.5px] text-fg-subtle">
          Package payments attributed to each doctor, with refunds netted out.
        </p>
      </div>

      {/* Filters */}
      <Card className="px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <CentresPill
            options={filters.data?.locations ?? []}
            value={centreIds}
            onChange={setCentreIds}
            loading={filters.isLoading}
          />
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
                presets={['last7days', 'thisweek', 'thismonth', 'lastmonth', 'last30days']}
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
              onClick={clearFilters}
              className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[12.5px] font-medium text-fg-muted transition-colors hover:bg-surface hover:text-fg"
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
                downloadBlob('POST', '/api/reports/doctor-revenue/export', exportPayload('pdf')).catch(
                  (e) => toast.error((e as ApiError).message || 'Could not export PDF'),
                )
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
                downloadBlob('POST', '/api/reports/doctor-revenue/export', exportPayload('excel')).catch(
                  (e) => toast.error((e as ApiError).message || 'Could not export Excel'),
                )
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

      {report.data?.meta.message && rows.length === 0 && (
        <div className="rounded-lg border border-accent-amber/30 bg-accent-amber/10 px-3 py-2 text-[12.5px] text-accent-amber">
          {report.data.meta.message}
        </div>
      )}

      {/* KPI tiles */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <KpiTile
          tone="info"
          label="Doctors with revenue"
          value={(report.data?.totals.doctor_count ?? rows.length).toLocaleString()}
        />
        <KpiTile
          tone="success"
          label="Total revenue"
          value={formatCurrency(report.data?.totals.total_revenue ?? 0)}
        />
        <KpiTile
          tone="warning"
          label="Date range"
          value={
            report.data?.meta.start_date && report.data.meta.end_date
              ? `${report.data.meta.start_date.slice(0, 10)} → ${report.data.meta.end_date.slice(0, 10)}`
              : `${dateFrom} → ${dateTo}`
          }
        />
      </div>

      {/* Table */}
      <Card className="overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
            <Stethoscope className="size-4 text-accent-cyan" /> Doctor revenue
            <span className="text-[11.5px] font-normal text-fg-subtle">
              {filteredRows.length} of {rows.length} {rows.length === 1 ? 'doctor' : 'doctors'}
            </span>
          </h2>
          <label className="inline-flex items-center gap-1.5 text-[12px] text-fg-muted">
            <Search className="size-3.5 text-fg-subtle" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search doctor…"
              className="h-8 w-56 rounded-md bg-elevated px-2 text-[12.5px] text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            />
          </label>
        </header>
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[60%] pl-4">Doctor</TableHead>
              <TableHead className="w-[25%] text-end">Revenue (net of refunds)</TableHead>
              <TableHead className="w-[15%] pr-4 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {report.isPending && rows.length === 0 && (
              <>
                {Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={`sk-${i}`}>
                    <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-44" /></TableCell>
                    <TableCell><Skeleton className="ml-auto h-4 w-24" /></TableCell>
                    <TableCell className="pr-4"><Skeleton className="ml-auto h-4 w-12" /></TableCell>
                  </TableRow>
                ))}
              </>
            )}
            {!report.isPending && filteredRows.length === 0 && (
              <TableRow>
                <TableCell colSpan={3} className="py-12 text-center text-[13px] text-fg-muted">
                  {search ? `No doctors match "${search}".` : 'No revenue recorded for these filters.'}
                </TableCell>
              </TableRow>
            )}
            {filteredRows.map((r) => (
              <TableRow key={`d-${r.doctor_id}`}>
                <TableCell className="py-2 pl-4 text-[13px] font-medium text-fg">
                  {r.doctor_name}
                  {r.doctor_id === 0 && (
                    <Badge variant="neutral" className="ml-2 text-[10.5px]">
                      Unassigned
                    </Badge>
                  )}
                </TableCell>
                <TableCell className="text-end text-[13px] font-semibold tabular-nums text-fg">
                  {formatCurrency(r.total_revenue)}
                </TableCell>
                <TableCell className="pr-4 text-end">
                  <button
                    type="button"
                    onClick={() => openDoctor(r)}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium text-accent-cyan hover:bg-accent-cyan/10"
                  >
                    Detail
                  </button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      {drilldown && (
        <DetailDrawer
          doctorName={drilldown.name}
          response={detail.data}
          isPending={detail.isPending}
          onClose={() => setDrilldown(null)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function DetailDrawer({
  doctorName,
  response,
  isPending,
  onClose,
}: {
  doctorName: string;
  response: DoctorRevenueDetailResponse | undefined;
  isPending: boolean;
  onClose: () => void;
}) {
  const totals = response?.totals;
  const tx = response?.transactions ?? [];

  return (
    <Card className="overflow-hidden">
      <header className="flex flex-wrap items-center gap-2 border-b border-hairline px-4 py-3">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[12.5px] font-medium text-fg-muted hover:bg-surface hover:text-fg"
        >
          <ArrowLeft className="size-3.5" /> Back
        </button>
        <h2 className="text-[14px] font-semibold text-fg">{doctorName}</h2>
        {isPending && <Spinner />}
      </header>

      {totals && (
        <div className="grid grid-cols-2 gap-3 border-b border-hairline px-4 py-3 sm:grid-cols-4">
          <DetailKpi label="Net revenue" value={formatCurrency(totals.total_revenue)} accent="success" />
          <DetailKpi label="Payments" value={totals.total_payments.toLocaleString()} accent="info" />
          <DetailKpi label="Refunds" value={formatCurrency(totals.total_refunds)} accent="danger" />
          <DetailKpi label="Unique packages" value={totals.unique_packages.toLocaleString()} accent="info" />
        </div>
      )}

      <Table>
        <TableHeader>
          <TableRow className="border-b border-hairline">
            <TableHead className="w-[14%] pl-4">Date</TableHead>
            <TableHead className="w-[20%]">Patient</TableHead>
            <TableHead className="w-[24%]">Package</TableHead>
            <TableHead className="w-[14%]">Mode</TableHead>
            <TableHead className="w-[14%]">Type</TableHead>
            <TableHead className="w-[14%] pr-4 text-end">Amount</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {isPending && tx.length === 0 && (
            <>
              {Array.from({ length: 4 }).map((_, i) => (
                <TableRow key={`dt-${i}`}>
                  {Array.from({ length: 6 }).map((__, j) => (
                    <TableCell key={j}><Skeleton className="h-4 w-16" /></TableCell>
                  ))}
                </TableRow>
              ))}
            </>
          )}
          {!isPending && tx.length === 0 && (
            <TableRow>
              <TableCell colSpan={6} className="py-10 text-center text-[13px] text-fg-muted">
                No transactions for this doctor in the selected window.
              </TableCell>
            </TableRow>
          )}
          {tx.map((t) => {
            const isRefund = t.cash_flow === 'out';
            return (
              <TableRow key={`tx-${t.id}`}>
                <TableCell className="py-2 pl-4 text-[12px] tabular-nums text-fg-muted">
                  {t.created_at?.slice(0, 16) ?? '—'}
                </TableCell>
                <TableCell className="text-[12.5px] text-fg">{t.patient_name ?? '—'}</TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">
                  <span className="line-clamp-1">{t.package_name ?? '—'}</span>
                </TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">{t.payment_mode ?? '—'}</TableCell>
                <TableCell>
                  <Badge variant={isRefund ? 'danger' : 'success'} dot className="text-[10.5px]">
                    {isRefund ? 'Refund' : 'Payment'}
                  </Badge>
                </TableCell>
                <TableCell
                  className={cn(
                    'pr-4 text-end text-[13px] tabular-nums',
                    isRefund ? 'text-danger' : 'text-fg',
                  )}
                >
                  {isRefund ? '−' : ''}{formatCurrency(t.cash_amount)}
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

function KpiTile({
  tone,
  label,
  value,
}: {
  tone: 'info' | 'success' | 'warning' | 'danger';
  label: string;
  value: string;
}) {
  const accent =
    tone === 'success'
      ? 'border-l-success'
      : tone === 'warning'
        ? 'border-l-accent-amber'
        : tone === 'danger'
          ? 'border-l-danger'
          : 'border-l-accent-cyan';
  return (
    <Card className={cn('border-l-4 px-3 py-2.5', accent)}>
      <div className="text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">{label}</div>
      <div className="mt-0.5 text-[18px] font-semibold tabular-nums text-fg">{value}</div>
    </Card>
  );
}

function DetailKpi({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent: 'info' | 'success' | 'danger';
}) {
  const tone =
    accent === 'success'
      ? 'text-success'
      : accent === 'danger'
        ? 'text-danger'
        : 'text-accent-cyan';
  return (
    <div>
      <div className="text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">{label}</div>
      <div className={cn('mt-0.5 text-[16px] font-semibold tabular-nums', tone)}>{value}</div>
    </div>
  );
}

function CentresPill({
  options,
  value,
  onChange,
  loading,
}: {
  options: DoctorRevenueFilters['locations'];
  value: number[];
  onChange: (next: number[]) => void;
  loading: boolean;
}) {
  const [open, setOpen] = useState(false);
  const allSelected = value.length === 0;
  const triggerLabel =
    allSelected
      ? 'All centres'
      : value.length === 1
        ? options.find((o) => o.id === value[0])?.name ?? `${value.length} centre`
        : `${value.length} centres`;
  const toggle = (id: number) => {
    if (value.includes(id)) onChange(value.filter((v) => v !== id));
    else onChange([...value, id]);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={loading}
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] shadow-xs ring-1 ring-inset transition-colors',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
            !allSelected
              ? 'bg-accent-cyan/10 ring-accent-cyan/30 text-fg'
              : 'bg-elevated ring-hairline text-fg-muted hover:text-fg',
            'disabled:opacity-50',
          )}
        >
          <Filter className="size-3.5" />
          <span className="font-medium text-fg-subtle text-[11px]">Centres</span>
          <span className="text-fg">{triggerLabel}</span>
          <ChevronDown className="size-3 text-fg-subtle" />
        </button>
      </PopoverTrigger>
      <PopoverContent inline className="w-[260px] p-0">
        <div className="border-b border-hairline px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
          Centres
        </div>
        <div className="max-h-[280px] overflow-y-auto py-1">
          <button
            type="button"
            onClick={() => onChange([])}
            className={cn(
              'flex w-full items-center gap-2 px-3 py-1.5 text-[12.5px] hover:bg-surface',
              allSelected && 'font-medium text-accent-cyan',
            )}
          >
            <input type="checkbox" readOnly checked={allSelected} className="size-3.5" />
            All centres
          </button>
          {options.map((o) => {
            const checked = value.includes(o.id);
            return (
              <button
                key={o.id}
                type="button"
                onClick={() => toggle(o.id)}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-[12.5px] hover:bg-surface"
              >
                <input type="checkbox" readOnly checked={checked} className="size-3.5" />
                <span className="truncate text-fg">{o.name}</span>
              </button>
            );
          })}
          {options.length === 0 && (
            <p className="px-3 py-3 text-center text-[12px] text-fg-subtle">No centres available.</p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
