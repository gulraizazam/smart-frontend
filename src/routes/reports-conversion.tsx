import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import {
  CalendarDays,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  Filter,
  ListChecks,
  Search,
  Stethoscope,
  TrendingUp,
  X,
} from 'lucide-react';
import { ApiError, downloadBlob } from '@/lib/api';
import {
  type ConversionFilters,
  type ConversionResponse,
  buildConversionExportBody,
  buildDateRange,
  fetchConversionFilters,
  fetchConversionReport,
  fetchDoctorsForCentres,
} from '@/lib/reports/conversion-api';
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

export default function ConversionReportPage() {
  const { has } = usePermissions();
  const canView = has('conversion_report_manage');

  const initial = useMemo(defaultDateRange, []);
  const [dateFrom, setDateFrom] = useState(initial.from);
  const [dateTo, setDateTo] = useState(initial.to);
  const [centreIds, setCentreIds] = useState<number[]>([]);
  const [doctorId, setDoctorId] = useState<string>('');
  const [serviceId, setServiceId] = useState<string>('');
  const [search, setSearch] = useState('');

  const filters = useQuery({
    queryKey: ['reports', 'conversion', 'filters'] as const,
    queryFn: ({ signal }) => fetchConversionFilters(signal),
    enabled: canView,
  });

  const doctorsForCentres = useQuery({
    queryKey: ['reports', 'conversion', 'doctors', centreIds] as const,
    queryFn: ({ signal }) => fetchDoctorsForCentres(centreIds, signal),
    enabled: canView && centreIds.length > 0,
    placeholderData: keepPreviousData,
  });

  const doctorOptions = useMemo(() => {
    if (centreIds.length > 0) return doctorsForCentres.data ?? [];
    return filters.data?.doctors ?? [];
  }, [centreIds, doctorsForCentres.data, filters.data?.doctors]);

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
    service_id: number | null;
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
    service_id:
      overrides?.service_id !== undefined
        ? overrides.service_id
        : serviceId
          ? Number(serviceId)
          : null,
    date_range:
      overrides?.date_range !== undefined ? overrides.date_range : buildDateRange(dateFrom, dateTo),
  });

  const report = useMutation({
    mutationFn: (overrides?: Partial<ReportOverride>) =>
      fetchConversionReport(buildPayload(overrides)),
    onError: (err) => toast.error((err as ApiError).message || 'Could not load report'),
  });

  useEffect(() => {
    if (canView) report.mutate(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canView]);

  const rows = report.data?.rows ?? [];
  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        (r.client ?? '').toLowerCase().includes(q) ||
        (r.doctor ?? '').toLowerCase().includes(q) ||
        (r.service ?? '').toLowerCase().includes(q) ||
        (r.centre ?? '').toLowerCase().includes(q) ||
        String(r.patient_id ?? '').includes(q),
    );
  }, [rows, search]);

  const clearFilters = () => {
    const def = defaultDateRange();
    setDateFrom(def.from);
    setDateTo(def.to);
    setCentreIds([]);
    setDoctorId('');
    setServiceId('');
    setSearch('');
    report.mutate({
      location_id: [],
      doctor_id: null,
      service_id: null,
      date_range: buildDateRange(def.from, def.to),
    });
  };

  const hasFilters =
    centreIds.length > 0 ||
    doctorId !== '' ||
    serviceId !== '' ||
    dateFrom !== initial.from ||
    dateTo !== initial.to ||
    search.trim() !== '';

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Conversion Report</h1>
          <p className="mt-2 text-[13px] text-fg-muted">You don't have permission to view this report.</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Conversion Report</h1>
        <p className="text-[12.5px] text-fg-subtle">
          Consultancies that converted to spend in the selected window. KPIs, per-service breakdown, and the full conversion ledger.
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
          <FilterSelect
            icon={ListChecks}
            label="Service"
            placeholder="All services"
            value={serviceId}
            onChange={setServiceId}
            options={(filters.data?.services ?? []).map((s) => ({ value: String(s.id), label: s.name }))}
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
                downloadBlob(
                  'POST',
                  '/api/reports/conversion/export',
                  buildConversionExportBody({ ...buildPayload(), format: 'pdf' }),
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
                  '/api/reports/conversion/export',
                  buildConversionExportBody({ ...buildPayload(), format: 'excel' }),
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

      <ReportResult
        response={report.data}
        isPending={report.isPending}
        rows={rows}
        filteredRows={filteredRows}
        search={search}
        setSearch={setSearch}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------

function ReportResult({
  response,
  isPending,
  rows,
  filteredRows,
  search,
  setSearch,
}: {
  response: ConversionResponse | undefined;
  isPending: boolean;
  rows: ConversionResponse['rows'];
  filteredRows: ConversionResponse['rows'];
  search: string;
  setSearch: (v: string) => void;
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

  const { stats, category_data, location_data } = response;
  const ratio = stats.arrival_to_conversion_ratio;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <KpiTile tone="info" label="Total arrival" value={stats.total_arrival.toLocaleString()} />
        <KpiTile tone="success" label="Total conversion" value={stats.total_conversion.toLocaleString()} />
        <KpiTile tone="warning" label="Conversion ratio" value={`${ratio.toFixed(2)}%`} />
        <KpiTile tone="info" label="Avg client conversion" value={formatCurrency(stats.average_client_conversion)} />
        <KpiTile tone="success" label="Highest conversion" value={formatCurrency(stats.max_conversion ?? 0)} />
        <KpiTile tone="warning" label="Lowest conversion" value={formatCurrency(stats.min_conversion ?? 0)} />
      </div>

      {category_data.length > 0 && (
        <section className="space-y-2">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
            <ListChecks className="size-4 text-accent-cyan" /> Service breakdown
            <span className="text-[11.5px] font-normal text-fg-subtle">{category_data.length} services</span>
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {category_data.map((c, i) => (
              <Card key={`${c.service}-${i}`} className="border-l-4 border-l-accent-cyan px-4 py-3">
                <div className="text-[13.5px] font-semibold text-fg">{c.service}</div>
                <dl className="mt-2 space-y-1.5 text-[12.5px]">
                  <Stat
                    label="Conversions / Arrivals"
                    value={`${c.total_conversion.toLocaleString()} / ${c.total_arrival.toLocaleString()}`}
                  />
                  <Stat label="Total value" value={formatCurrency(c.sum)} bold />
                  <Stat label="Average" value={formatCurrency(c.avg)} />
                </dl>
              </Card>
            ))}
          </div>
        </section>
      )}

      {location_data.length > 0 && (
        <section className="space-y-2">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
            <TrendingUp className="size-4 text-accent-cyan" /> Centre summary
            <span className="text-[11.5px] font-normal text-fg-subtle">{location_data.length} centres</span>
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {location_data.map((l, i) => (
              <Card key={`${l.centre}-${i}`} className="border-l-4 border-l-success px-4 py-3">
                <div className="text-[13.5px] font-semibold text-fg">{l.centre}</div>
                <dl className="mt-2 space-y-1.5 text-[12.5px]">
                  <Stat label="Conversions" value={l.total_count.toLocaleString()} />
                  <Stat label="Total value" value={formatCurrency(l.total)} bold />
                </dl>
              </Card>
            ))}
          </div>
        </section>
      )}

      <Card className="overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
            <TrendingUp className="size-4 text-accent-cyan" /> Conversions
            <span className="text-[11.5px] font-normal text-fg-subtle">
              {filteredRows.length} of {rows.length} {rows.length === 1 ? 'row' : 'rows'}
            </span>
          </h2>
          <label className="inline-flex items-center gap-1.5 text-[12px] text-fg-muted">
            <Search className="size-3.5 text-fg-subtle" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search client / doctor / service…"
              className="h-8 w-64 rounded-md bg-elevated px-2 text-[12.5px] text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            />
          </label>
        </header>
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[8%] pl-4">Patient ID</TableHead>
              <TableHead className="w-[18%]">Patient</TableHead>
              <TableHead className="w-[16%]">Doctor</TableHead>
              <TableHead className="w-[16%]">Service</TableHead>
              <TableHead className="w-[12%] text-end">Spend</TableHead>
              <TableHead className="w-[12%]">Conversion date</TableHead>
              <TableHead className="w-[12%]">Centre</TableHead>
              <TableHead className="w-[10%] pr-4 text-end">Client value</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredRows.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="py-12 text-center text-[13px] text-fg-muted">
                  {search ? `No rows match "${search}".` : 'No conversions for these filters.'}
                </TableCell>
              </TableRow>
            )}
            {filteredRows.map((r, i) => (
              <TableRow key={`${r.appointment_id ?? 'a'}-${i}`}>
                <TableCell className="py-2 pl-4 text-[12.5px] tabular-nums text-fg-muted">{r.patient_id ?? '—'}</TableCell>
                <TableCell className="text-[13px] font-medium text-fg">{r.client ?? '—'}</TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">{r.doctor ?? '—'}</TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">{r.service ?? '—'}</TableCell>
                <TableCell className="text-end text-[13px] tabular-nums text-fg">{formatCurrency(r.conversion_spend)}</TableCell>
                <TableCell className="text-[12.5px] text-fg-muted nums-tabular">
                  {r.conversion_date ? r.conversion_date.slice(0, 10) : '—'}
                </TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">{r.centre ?? '—'}</TableCell>
                <TableCell className="pr-4 text-end text-[13px] tabular-nums text-fg-muted">{formatCurrency(r.client_value)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------

function Stat({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-fg-subtle">{label}</dt>
      <dd className={cn('tabular-nums text-fg-muted', bold && 'font-semibold text-fg')}>{value}</dd>
    </div>
  );
}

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
  options: ConversionFilters['locations'];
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
