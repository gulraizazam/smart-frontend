import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import {
  CalendarDays,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  Filter,
  Phone,
  Search,
  Stethoscope,
  Tag,
  UserX,
  X,
} from 'lucide-react';
import { ApiError, downloadBlob } from '@/lib/api';
import {
  type NonConvertedFilters,
  type NonConvertedRow,
  buildDateRange,
  buildNonConvertedExportBody,
  fetchDoctorsForCentres,
  fetchNonConvertedFilters,
  fetchNonConvertedReport,
} from '@/lib/reports/non-converted-api';
import { cn } from '@/lib/cn';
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
  const from = new Date(to);
  from.setDate(from.getDate() - 30);
  return {
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
  };
}

export default function NonConvertedReportPage() {
  const { has } = usePermissions();
  const canView = has('non_converted_customers_manage');

  const initial = useMemo(defaultDateRange, []);
  const [dateFrom, setDateFrom] = useState(initial.from);
  const [dateTo, setDateTo] = useState(initial.to);
  const [centreIds, setCentreIds] = useState<number[]>([]);
  const [doctorId, setDoctorId] = useState<string>('');
  const [serviceId, setServiceId] = useState<string>('');
  const [search, setSearch] = useState('');

  const filters = useQuery({
    queryKey: ['reports', 'non-converted', 'filters'] as const,
    queryFn: ({ signal }) => fetchNonConvertedFilters(signal),
    enabled: canView,
  });

  const doctorsForCentres = useQuery({
    queryKey: ['reports', 'non-converted', 'doctors', centreIds] as const,
    queryFn: ({ signal }) => fetchDoctorsForCentres(centreIds, signal),
    enabled: canView && centreIds.length > 0,
    placeholderData: keepPreviousData,
  });

  const doctorOptions = useMemo(() => {
    if (centreIds.length > 0) return doctorsForCentres.data ?? [];
    return filters.data?.doctors ?? [];
  }, [centreIds, doctorsForCentres.data, filters.data?.doctors]);

  // Drop the chosen doctor when it falls out of the narrowed list so we never
  // submit a doctor_id that's no longer valid for the picked centres.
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
    date_range: string;
    location_id: number[];
    doctor_id: number | null;
    service_id: number | null;
  };

  const buildPayload = (overrides?: Partial<ReportOverride>): ReportOverride => ({
    date_range: overrides?.date_range ?? buildDateRange(dateFrom, dateTo),
    location_id: overrides?.location_id ?? centreIds,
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
  });

  const report = useMutation({
    mutationFn: (overrides?: Partial<ReportOverride>) => {
      const p = buildPayload(overrides);
      return fetchNonConvertedReport({
        date_range: p.date_range,
        location_id: p.location_id.length > 0 ? p.location_id : undefined,
        doctor_id: p.doctor_id,
        service_id: p.service_id,
      });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not load report'),
  });

  // Auto-load on first mount so the page isn't empty.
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
        r.patient_name.toLowerCase().includes(q) ||
        r.centre.toLowerCase().includes(q) ||
        r.doctor.toLowerCase().includes(q) ||
        r.service.toLowerCase().includes(q) ||
        (r.phone ?? '').toLowerCase().includes(q) ||
        String(r.patient_id ?? '').includes(q),
    );
  }, [rows, search]);

  const showPhone = useMemo(() => rows.some((r) => r.phone !== undefined), [rows]);

  const clearFilters = () => {
    const def = defaultDateRange();
    setDateFrom(def.from);
    setDateTo(def.to);
    setCentreIds([]);
    setDoctorId('');
    setServiceId('');
    setSearch('');
    report.mutate({
      date_range: buildDateRange(def.from, def.to),
      location_id: [],
      doctor_id: null,
      service_id: null,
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
          <h1 className="text-lg font-semibold text-fg">Non-Converted Customer Report</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to view this report.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Non-Converted Customer Report</h1>
        <p className="text-[12.5px] text-fg-subtle">
          Patients whose consultation arrived/converted in the window but who haven't paid any cash yet.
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
            icon={Tag}
            label="Service"
            placeholder="All services"
            value={serviceId}
            onChange={setServiceId}
            options={(filters.data?.services ?? []).map((s) => ({
              value: String(s.id),
              label: s.name,
            }))}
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
                  '/api/reports/arrived-not-converted/export',
                  buildNonConvertedExportBody({
                    date_range: buildDateRange(dateFrom, dateTo),
                    location_id: centreIds.length > 0 ? centreIds : undefined,
                    doctor_id: doctorId ? Number(doctorId) : null,
                    service_id: serviceId ? Number(serviceId) : null,
                    format: 'pdf',
                  }),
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
                  '/api/reports/arrived-not-converted/export',
                  buildNonConvertedExportBody({
                    date_range: buildDateRange(dateFrom, dateTo),
                    location_id: centreIds.length > 0 ? centreIds : undefined,
                    doctor_id: doctorId ? Number(doctorId) : null,
                    service_id: serviceId ? Number(serviceId) : null,
                    format: 'excel',
                  }),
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

      {/* KPI tiles */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <KpiTile
          tone="danger"
          label="Non-converted patients"
          value={(report.data?.meta.total ?? rows.length).toLocaleString()}
          sub="Zero cash inflow"
        />
        <KpiTile
          tone="info"
          label="Centres"
          value={centreIds.length === 0 ? 'All' : String(centreIds.length)}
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
            <UserX className="size-4 text-danger" /> Patients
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
              placeholder="Search patient / centre / doctor / service…"
              className="h-8 w-72 rounded-md bg-elevated px-2 text-[12.5px] text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            />
          </label>
        </header>
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[8%] pl-4">Patient ID</TableHead>
              <TableHead className={cn(showPhone ? 'w-[18%]' : 'w-[24%]')}>Patient</TableHead>
              {showPhone && <TableHead className="w-[12%]">Phone</TableHead>}
              <TableHead className="w-[18%]">Service</TableHead>
              <TableHead className="w-[16%]">Doctor</TableHead>
              <TableHead className="w-[16%]">Centre</TableHead>
              <TableHead className="w-[12%] pr-4">Scheduled</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {report.isPending && rows.length === 0 && (
              <>
                {Array.from({ length: 6 }).map((_, i) => (
                  <TableRow key={`sk-${i}`}>
                    <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-12" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-32" /></TableCell>
                    {showPhone && <TableCell><Skeleton className="h-4 w-24" /></TableCell>}
                    <TableCell><Skeleton className="h-4 w-28" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-28" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-28" /></TableCell>
                    <TableCell className="pr-4"><Skeleton className="h-4 w-20" /></TableCell>
                  </TableRow>
                ))}
              </>
            )}

            {!report.isPending && filteredRows.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={showPhone ? 7 : 6}
                  className="py-12 text-center text-[13px] text-fg-muted"
                >
                  {search ? `No rows match "${search}".` : 'No non-converted patients found for these filters.'}
                </TableCell>
              </TableRow>
            )}

            {filteredRows.map((r, i) => (
              <Row key={`${r.patient_id ?? 'p'}-${i}`} row={r} showPhone={showPhone} />
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------

function Row({ row, showPhone }: { row: NonConvertedRow; showPhone: boolean }) {
  return (
    <TableRow className="group">
      <TableCell className="py-2.5 pl-4 text-[12.5px] tabular-nums text-fg-muted">
        {row.patient_id ?? '—'}
      </TableCell>
      <TableCell className="py-2.5 text-[13px] font-medium text-fg">
        <div className="truncate">{row.patient_name}</div>
      </TableCell>
      {showPhone && (
        <TableCell className="text-[12.5px] tabular-nums text-fg-muted">
          {row.phone ? (
            <a
              href={`tel:${row.phone}`}
              className="inline-flex items-center gap-1 hover:text-fg"
            >
              <Phone className="size-3 text-fg-subtle" />
              {row.phone}
            </a>
          ) : (
            '—'
          )}
        </TableCell>
      )}
      <TableCell className="text-[12.5px] text-fg-muted">{row.service}</TableCell>
      <TableCell className="text-[12.5px] text-fg-muted">{row.doctor}</TableCell>
      <TableCell className="text-[12.5px] text-fg-muted">{row.centre}</TableCell>
      <TableCell className="pr-4 text-[12px] tabular-nums text-fg-muted">
        {row.scheduled_date ?? '—'}
      </TableCell>
    </TableRow>
  );
}

// ---------------------------------------------------------------------------
// Filter UI components — same shape as other reports pages.
// ---------------------------------------------------------------------------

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
  options: NonConvertedFilters['locations'];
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
