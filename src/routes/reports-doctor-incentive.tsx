import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import {
  CalendarDays,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  Filter,
  Stethoscope,
  TrendingUp,
  X,
} from 'lucide-react';
import { ApiError, downloadBlob } from '@/lib/api';
import {
  type DoctorIncentiveFilters,
  type DoctorIncentiveResponse,
  buildDateRange,
  buildDoctorIncentiveExportBody,
  fetchDoctorIncentiveFilters,
  fetchDoctorIncentiveReport,
  fetchDoctorsForCentres,
} from '@/lib/reports/doctor-incentive-api';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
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

export default function DoctorIncentiveReportPage() {
  const { has } = usePermissions();
  const canView = has('staff_wise_arrival_manage');

  const initial = useMemo(defaultDateRange, []);
  const [dateFrom, setDateFrom] = useState(initial.from);
  const [dateTo, setDateTo] = useState(initial.to);
  const [centreIds, setCentreIds] = useState<number[]>([]);
  const [doctorId, setDoctorId] = useState<string>('');

  const filters = useQuery({
    queryKey: ['reports', 'doctor-incentive', 'filters'] as const,
    queryFn: ({ signal }) => fetchDoctorIncentiveFilters(signal),
    enabled: canView,
  });

  const doctorsForCentres = useQuery({
    queryKey: ['reports', 'doctor-incentive', 'doctors', centreIds] as const,
    queryFn: ({ signal }) => fetchDoctorsForCentres(centreIds, signal),
    enabled: canView && centreIds.length > 0,
    placeholderData: keepPreviousData,
  });

  const doctorOptions = useMemo(() => {
    if (centreIds.length > 0) return doctorsForCentres.data ?? [];
    return filters.data?.doctors ?? [];
  }, [centreIds, doctorsForCentres.data, filters.data?.doctors]);

  // Drop the picked doctor when it disappears from the narrowed list so we
  // never submit a doctor_id that no longer matches the selected centres.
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
    location_id: number[];
    doctor_id: number | null;
    date_range: string;
  };

  const buildPayload = (overrides?: Partial<ReportOverride>): ReportOverride => ({
    location_id:
      overrides?.location_id !== undefined ? overrides.location_id : centreIds,
    doctor_id:
      overrides?.doctor_id !== undefined
        ? overrides.doctor_id
        : doctorId
          ? Number(doctorId)
          : null,
    date_range:
      overrides?.date_range !== undefined ? overrides.date_range : buildDateRange(dateFrom, dateTo),
  });

  const report = useMutation({
    mutationFn: (overrides?: Partial<ReportOverride>) =>
      fetchDoctorIncentiveReport(buildPayload(overrides)),
    onError: (err) => toast.error((err as ApiError).message || 'Could not load report'),
  });

  useEffect(() => {
    if (canView) report.mutate(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canView]);

  const clearFilters = () => {
    const def = defaultDateRange();
    setDateFrom(def.from);
    setDateTo(def.to);
    setCentreIds([]);
    setDoctorId('');
    report.mutate({
      location_id: [],
      doctor_id: null,
      date_range: buildDateRange(def.from, def.to),
    });
  };

  const hasFilters =
    centreIds.length > 0 ||
    doctorId !== '' ||
    dateFrom !== initial.from ||
    dateTo !== initial.to;

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Doctor Incentive Report</h1>
          <p className="mt-2 text-[13px] text-fg-muted">You don't have permission to view this report.</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Doctor Incentive Report</h1>
        <p className="text-[12.5px] text-fg-subtle">
          Revenue and conversion across the selected centres. Pick a doctor to drill into their patient ledger.
        </p>
      </div>

      <Card className="px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <CentresPill
            options={filters.data?.locations ?? []}
            value={centreIds}
            onChange={setCentreIds}
            loading={filters.isLoading}
          />
          <FilterSelect
            icon={Stethoscope}
            label="Doctor"
            placeholder={
              centreIds.length > 0 && doctorOptions.length === 0 && !doctorsForCentres.isLoading
                ? 'No doctors in selected centres'
                : 'All doctors'
            }
            value={doctorId}
            onChange={setDoctorId}
            options={doctorOptions.map((d) => ({ value: String(d.id), label: d.name }))}
            loading={filters.isLoading || doctorsForCentres.isLoading}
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
                downloadBlob(
                  'POST',
                  '/api/reports/doctor-incentive/export',
                  buildDoctorIncentiveExportBody({ ...buildPayload(), format: 'pdf' }),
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
                  '/api/reports/doctor-incentive/export',
                  buildDoctorIncentiveExportBody({ ...buildPayload(), format: 'excel' }),
                ).catch((e) => toast.error((e as ApiError).message || 'Could not export Excel'))
              }
            >
              <FileSpreadsheet className="size-3.5" /> Excel
            </Button>
            <Button
              size="sm"
              onClick={() => report.mutate(undefined)}
              disabled={report.isPending || filters.isLoading}
            >
              {report.isPending && <Spinner />} Load report
            </Button>
          </div>
        </div>
      </Card>

      {filters.error && (
        <ErrorBox>Couldn't load filters: {(filters.error as Error).message}</ErrorBox>
      )}

      <ReportResult response={report.data} isPending={report.isPending} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Result switch — different shape per mode (aggregate vs doctor).
// ---------------------------------------------------------------------------

function ReportResult({
  response,
  isPending,
}: {
  response: DoctorIncentiveResponse | undefined;
  isPending: boolean;
}) {
  if (!response && isPending) {
    return (
      <Card className="space-y-3 px-4 py-6">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-32 w-full" />
      </Card>
    );
  }
  if (!response) {
    return (
      <Card className="px-4 py-12 text-center text-[13px] text-fg-muted">
        Click <span className="font-medium text-fg">Load report</span> to fetch results.
      </Card>
    );
  }
  if (response.mode === 'doctor') return <DoctorView data={response} />;
  return <AggregateView data={response} />;
}

function AggregateView({
  data,
}: {
  data: Extract<DoctorIncentiveResponse, { mode: 'aggregate' }>;
}) {
  const { total_revenue, total_revenue_in, total_refund, month_wise_revenue } = data;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <KpiTile tone="success" label="Total revenue" value={formatCurrency(total_revenue)} sub="Net of refunds" />
        <KpiTile tone="info" label="Cash in" value={formatCurrency(total_revenue_in)} />
        <KpiTile tone="danger" label="Refund out" value={formatCurrency(total_refund)} />
      </div>

      <Card className="overflow-hidden">
        <header className="flex items-center justify-between border-b border-hairline px-4 py-3">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
            <TrendingUp className="size-4 text-accent-cyan" /> Month-wise revenue
            <span className="text-[11.5px] font-normal text-fg-subtle">
              {month_wise_revenue.length} {month_wise_revenue.length === 1 ? 'month' : 'months'}
            </span>
          </h2>
        </header>
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[60%] pl-4">Month</TableHead>
              <TableHead className="w-[40%] pr-4 text-end">Revenue</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {month_wise_revenue.length === 0 && (
              <TableRow>
                <TableCell colSpan={2} className="py-12 text-center text-[13px] text-fg-muted">
                  No revenue recorded for these filters.
                </TableCell>
              </TableRow>
            )}
            {month_wise_revenue.map((r) => (
              <TableRow key={r.month}>
                <TableCell className="py-2 pl-4 text-[13px] font-medium text-fg">
                  {formatMonth(r.month)}
                </TableCell>
                <TableCell className="pr-4 text-end text-[13px] tabular-nums text-fg">
                  {formatCurrency(r.monthly_total)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}

function DoctorView({
  data,
}: {
  data: Extract<DoctorIncentiveResponse, { mode: 'doctor' }>;
}) {
  const { total_doctor_revenue, total_cash_amount, diff, patients } = data;
  return (
    <div className="space-y-3">
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-1/3 pl-4">Total Amount In Given Range</TableHead>
              <TableHead className="w-1/3">Total Conversion Amount</TableHead>
              <TableHead className="w-1/3 pr-4">Difference</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell className="py-3 pl-4 text-[14px] font-semibold tabular-nums text-fg">
                {formatCurrency(total_doctor_revenue)}
              </TableCell>
              <TableCell className="text-[14px] font-semibold tabular-nums text-fg">
                {formatCurrency(total_cash_amount)}
              </TableCell>
              <TableCell className="pr-4 text-[14px] font-semibold tabular-nums text-fg">
                {formatCurrency(diff)}
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </Card>

      <Card className="overflow-hidden">
        <header className="flex items-center justify-between border-b border-hairline px-4 py-3">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
            <TrendingUp className="size-4 text-accent-cyan" /> Patient payments
            <span className="text-[11.5px] font-normal text-fg-subtle">
              {patients.length} {patients.length === 1 ? 'row' : 'rows'}
            </span>
          </h2>
        </header>
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[10%] pl-4">Patient ID</TableHead>
              <TableHead className="w-[30%]">Patient</TableHead>
              <TableHead className="w-[20%]">Appointment date</TableHead>
              <TableHead className="w-[20%]">Payment date</TableHead>
              <TableHead className="w-[20%] pr-4 text-end">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {patients.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="py-12 text-center text-[13px] text-fg-muted">
                  No patient payments for these filters.
                </TableCell>
              </TableRow>
            )}
            {patients.map((p, i) => (
              <TableRow key={`${p.patient_id ?? 'p'}-${i}`}>
                <TableCell className="py-2 pl-4 text-[12.5px] tabular-nums text-fg-muted">
                  {p.patient_id ?? '—'}
                </TableCell>
                <TableCell className="text-[13px] font-medium text-fg">{p.patient_name || '—'}</TableCell>
                <TableCell className="text-[12.5px] text-fg-muted nums-tabular">
                  {p.scheduled_date ? p.scheduled_date.slice(0, 10) : '—'}
                </TableCell>
                <TableCell className="text-[12.5px] text-fg-muted nums-tabular">
                  {p.payment_date ? p.payment_date.slice(0, 10) : '—'}
                </TableCell>
                <TableCell className="pr-4 text-end text-[13px] tabular-nums text-fg">
                  {formatCurrency(p.cash_amount)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Helpers.
// ---------------------------------------------------------------------------

function formatMonth(ym: string): string {
  // ym = "YYYY-MM" — render "Month YYYY".
  const d = new Date(`${ym}-01T00:00:00`);
  if (Number.isNaN(d.getTime())) return ym;
  return d.toLocaleString(undefined, { month: 'long', year: 'numeric' });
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
        ? 'border-l-accent-amber'
        : tone === 'danger'
          ? 'border-l-danger'
          : 'border-l-accent-cyan';
  return (
    <Card className={cn('border-l-4 px-3 py-2.5', accent)}>
      <div className="text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">{label}</div>
      <div className="mt-0.5 text-[18px] font-semibold tabular-nums text-fg">{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-fg-subtle">{sub}</div>}
    </Card>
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
    <label className="inline-flex h-8 items-center gap-1 rounded-lg bg-elevated px-2 text-[12.5px] text-fg-muted shadow-xs ring-1 ring-inset ring-hairline">
      {Icon && <Icon className="size-3.5 text-fg-subtle" />}
      <span className="text-[11px] font-medium text-fg-subtle">{label}</span>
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

function CentresPill({
  options,
  value,
  onChange,
  loading,
}: {
  options: DoctorIncentiveFilters['locations'];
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
