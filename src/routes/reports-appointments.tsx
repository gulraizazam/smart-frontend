import { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  CalendarClock,
  CalendarDays,
  ChevronDown,
  Clock,
  FileSpreadsheet,
  FileText,
  Filter,
  Search,
  UserCog,
  X,
} from 'lucide-react';
import { ApiError, downloadBlob } from '@/lib/api';
import {
  type AppointmentsFilters,
  type AppointmentsReportRow,
  type TimeInterval,
  buildAppointmentsExportBody,
  buildDateRange,
  fetchAppointmentsFilters,
  fetchAppointmentsReport,
} from '@/lib/reports/appointments-api';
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

const TIME_OPTIONS: ReadonlyArray<{ value: TimeInterval; label: string }> = [
  { value: 10, label: '10 minutes' },
  { value: 20, label: '20 minutes' },
  { value: 30, label: '30 minutes' },
];

function defaultDateRange(): { from: string; to: string } {
  // Short default — the underlying SQL uses TIMESTAMPDIFF in HAVING which
  // can't be indexed, so wide date ranges scan a lot. Users can widen it.
  const to = new Date();
  to.setDate(to.getDate() - 1);
  const from = new Date(to);
  from.setDate(from.getDate() - 7);
  return {
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
  };
}

export default function AppointmentsReportPage() {
  const { has } = usePermissions();
  const canView = has('appointments_reports_manage') || has('reports_appointments_manage');

  const initial = useMemo(defaultDateRange, []);
  const [dateFrom, setDateFrom] = useState(initial.from);
  const [dateTo, setDateTo] = useState(initial.to);
  const [centreIds, setCentreIds] = useState<number[]>([]);
  const [time, setTime] = useState<TimeInterval>(10);
  const [createdBy, setCreatedBy] = useState<string>('');
  const [search, setSearch] = useState('');

  const filters = useQuery({
    queryKey: ['reports', 'appointments', 'filters'] as const,
    queryFn: ({ signal }) => fetchAppointmentsFilters(signal),
    enabled: canView,
  });

  type ReportOverride = {
    date_range: string;
    time: TimeInterval;
    centre_id: number[];
    created_by: number | null;
  };

  const buildPayload = (overrides?: Partial<ReportOverride>): ReportOverride => ({
    date_range: overrides?.date_range ?? buildDateRange(dateFrom, dateTo),
    time: overrides?.time ?? time,
    centre_id: overrides?.centre_id ?? centreIds,
    created_by:
      overrides?.created_by !== undefined
        ? overrides.created_by
        : createdBy
          ? Number(createdBy)
          : null,
  });

  const report = useMutation({
    mutationFn: (overrides?: Partial<ReportOverride>) => {
      const p = buildPayload(overrides);
      return fetchAppointmentsReport({
        date_range: p.date_range,
        time: p.time,
        centre_id: p.centre_id.length > 0 ? p.centre_id : undefined,
        created_by: p.created_by,
      });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not load report'),
  });

  // No auto-load — the report's underlying query is expensive (HAVING with
  // TIMESTAMPDIFF can't use indexes), so we wait for the user to click
  // "Load report" with their chosen filters rather than firing the heaviest
  // possible default on page open.

  const rows = report.data?.rows ?? [];

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.patient_name.toLowerCase().includes(q) ||
        r.location.toLowerCase().includes(q) ||
        r.created_by.toLowerCase().includes(q) ||
        String(r.patient_id ?? '').includes(q),
    );
  }, [rows, search]);

  const clearFilters = () => {
    const def = defaultDateRange();
    setDateFrom(def.from);
    setDateTo(def.to);
    setCentreIds([]);
    setTime(10);
    setCreatedBy('');
    setSearch('');
    report.mutate({
      date_range: buildDateRange(def.from, def.to),
      time: 10,
      centre_id: [],
      created_by: null,
    });
  };

  const hasFilters =
    centreIds.length > 0 ||
    createdBy !== '' ||
    time !== 10 ||
    dateFrom !== initial.from ||
    dateTo !== initial.to ||
    search.trim() !== '';

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Appointments Report</h1>
          <p className="mt-2 text-[13px] text-fg-muted">You don't have permission to view this report.</p>
        </Card>
      </div>
    );
  }

  const exportPayload = (format: 'pdf' | 'excel') =>
    buildAppointmentsExportBody({
      date_range: buildDateRange(dateFrom, dateTo),
      time,
      centre_id: centreIds.length > 0 ? centreIds : undefined,
      created_by: createdBy ? Number(createdBy) : null,
      format,
    });

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Appointments Report</h1>
        <p className="text-[12.5px] text-fg-subtle">
          Consultations whose first invoice was raised within the chosen window of the appointment being created.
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
            icon={Clock}
            label="Time"
            value={String(time)}
            onChange={(v) => setTime(Number(v) as TimeInterval)}
            options={TIME_OPTIONS.map((o) => ({ value: String(o.value), label: o.label }))}
            loading={false}
          />
          <FilterSelect
            icon={UserCog}
            label="Created by"
            placeholder="All users"
            value={createdBy}
            onChange={setCreatedBy}
            options={(filters.data?.users ?? []).map((u) => ({ value: String(u.id), label: u.name }))}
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
                downloadBlob('POST', '/api/reports/appointments/export', exportPayload('pdf')).catch(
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
                downloadBlob('POST', '/api/reports/appointments/export', exportPayload('excel')).catch(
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

      {/* KPI tiles */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <KpiTile
          tone="info"
          label="Total appointments"
          value={(report.data?.meta.total ?? rows.length).toLocaleString()}
        />
        <KpiTile
          tone="success"
          label="Time interval"
          value={`${report.data?.meta.time_interval ?? time} min`}
          sub="Appointment → first invoice"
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
            <CalendarClock className="size-4 text-accent-cyan" /> Appointments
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
              placeholder="Search patient / centre / user…"
              className="h-8 w-64 rounded-md bg-elevated px-2 text-[12.5px] text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            />
          </label>
        </header>
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[8%] pl-4">Patient ID</TableHead>
              <TableHead className="w-[18%]">Patient</TableHead>
              <TableHead className="w-[10%]">Schedule date</TableHead>
              <TableHead className="w-[8%]">Schedule time</TableHead>
              <TableHead className="w-[16%]">Centre</TableHead>
              <TableHead className="w-[14%]">Created at</TableHead>
              <TableHead className="w-[14%]">Arrival</TableHead>
              <TableHead className="w-[12%] pr-4">Created by</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {report.isPending && rows.length === 0 && (
              <>
                {Array.from({ length: 6 }).map((_, i) => (
                  <TableRow key={`sk-${i}`}>
                    <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-12" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-32" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-20" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-16" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-28" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-28" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-28" /></TableCell>
                    <TableCell className="pr-4"><Skeleton className="h-4 w-24" /></TableCell>
                  </TableRow>
                ))}
              </>
            )}

            {!report.isPending && filteredRows.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="py-12 text-center text-[13px] text-fg-muted">
                  {search ? `No rows match "${search}".` : 'No appointments found for these filters.'}
                </TableCell>
              </TableRow>
            )}

            {filteredRows.map((r, i) => (
              <Row key={`${r.patient_id ?? 'p'}-${i}`} row={r} />
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------

function Row({ row }: { row: AppointmentsReportRow }) {
  return (
    <TableRow className="group">
      <TableCell className="py-2.5 pl-4 text-[12.5px] tabular-nums text-fg-muted">
        {row.patient_id ?? '—'}
      </TableCell>
      <TableCell className="py-2.5 text-[13px] font-medium text-fg">
        <div className="truncate">{row.patient_name}</div>
      </TableCell>
      <TableCell className="text-[12.5px] tabular-nums text-fg-muted">
        {row.scheduled_date ?? '—'}
      </TableCell>
      <TableCell className="text-[12.5px] tabular-nums text-fg-muted">
        {row.scheduled_time ?? '—'}
      </TableCell>
      <TableCell className="text-[12.5px] text-fg-muted">{row.location}</TableCell>
      <TableCell className="text-[12px] tabular-nums text-fg-muted">
        {row.created_at ?? '—'}
      </TableCell>
      <TableCell className="text-[12px] tabular-nums text-fg-muted">
        {row.arrival_date_time ?? '—'}
      </TableCell>
      <TableCell className="pr-4 text-[12.5px] text-fg-muted">{row.created_by}</TableCell>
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
  icon?: typeof Clock;
  label: string;
  placeholder?: string;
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
        {placeholder !== undefined && <option value="">{placeholder}</option>}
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
  options: AppointmentsFilters['locations'];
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
      <PopoverContent inline className="p-0 w-[260px]">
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
