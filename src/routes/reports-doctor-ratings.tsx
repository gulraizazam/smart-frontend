import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import {
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  Stethoscope,
  Star,
  X,
} from 'lucide-react';
import { ApiError, downloadBlob } from '@/lib/api';
import {
  type DoctorRatingsRow,
  buildDoctorRatingsExportUrl,
  fetchDoctorRatingsFilters,
  fetchDoctorRatingsReport,
  fetchDoctorsForCentres,
} from '@/lib/reports/doctor-ratings-api';
import { cn } from '@/lib/cn';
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

const DEFAULT_DATE_RANGE_DAYS = 30;

function defaultDateRange(): { from: string; to: string } {
  const to = new Date();
  to.setDate(to.getDate() - 1); // exclude today (matches backend clamp)
  const from = new Date(to);
  from.setDate(from.getDate() - DEFAULT_DATE_RANGE_DAYS + 1);
  return {
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
  };
}

export default function DoctorRatingsReportPage() {
  const { has } = usePermissions();
  const canView = has('feedbacks_manage');

  const initialRange = useMemo(defaultDateRange, []);
  const [dateFrom, setDateFrom] = useState(initialRange.from);
  const [dateTo, setDateTo] = useState(initialRange.to);
  const [centreIds, setCentreIds] = useState<number[]>([]);
  const [doctorId, setDoctorId] = useState<string>('');
  const [serviceId, setServiceId] = useState<string>('');

  const filters = useQuery({
    queryKey: ['reports', 'doctor-ratings', 'filters'] as const,
    queryFn: ({ signal }) => fetchDoctorRatingsFilters(signal),
    enabled: canView,
  });

  // Doctor list re-fetches whenever the centre selection changes — only
  // doctors allocated to those centres remain selectable. When no centre
  // is picked we fall back to the global list returned by `filters`.
  const doctorsForCentres = useQuery({
    queryKey: ['reports', 'doctor-ratings', 'doctors', centreIds] as const,
    queryFn: ({ signal }) => fetchDoctorsForCentres(centreIds, signal),
    enabled: canView && centreIds.length > 0,
    placeholderData: keepPreviousData,
  });

  // Use centre-narrowed list when centres are picked; otherwise the global
  // list from `filters`. Both fall back to [] until loaded.
  const doctorOptions = useMemo(() => {
    if (centreIds.length > 0) return doctorsForCentres.data ?? [];
    return filters.data?.doctors ?? [];
  }, [centreIds, doctorsForCentres.data, filters.data?.doctors]);

  // If the currently-selected doctor disappears from the narrowed list,
  // clear the selection so the form doesn't submit a stale id.
  useEffect(() => {
    if (!doctorId) return;
    if (doctorOptions.length === 0 && centreIds.length > 0 && !doctorsForCentres.isLoading) {
      setDoctorId('');
      return;
    }
    const stillPresent = doctorOptions.some((d) => String(d.id) === doctorId);
    if (!stillPresent && doctorOptions.length > 0) setDoctorId('');
  }, [doctorOptions, doctorId, centreIds.length, doctorsForCentres.isLoading]);

  // The report is run on demand (legacy "Load report" button). The
  // mutation accepts an optional override payload so callers (e.g. Reset)
  // can submit values that aren't yet in React state.
  type ReportOverride = {
    centre_ids: number[];
    doctor_id: number | null;
    service_id: number | null;
    date_from: string;
    date_to: string;
  };
  const report = useMutation({
    mutationFn: (overrides?: ReportOverride) =>
      fetchDoctorRatingsReport(
        overrides ?? {
          centre_ids: centreIds,
          doctor_id: doctorId ? Number(doctorId) : null,
          service_id: serviceId ? Number(serviceId) : null,
          date_from: dateFrom,
          date_to: dateTo,
        },
      ),
    onError: (err) => toast.error((err as ApiError).message || 'Could not load report'),
  });

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Doctor Ratings</h1>
          <p className="mt-2 text-[13px] text-fg-muted">You don't have permission to view this report.</p>
        </Card>
      </div>
    );
  }

  const summary = filters.data?.summary ?? [];
  const result = report.data;
  const rows = result?.rows ?? [];
  const groupBy = result?.group_by ?? 'doctor';
  const showResult = !!result;
  const summaryRows: DoctorRatingsRow[] = showResult ? rows : summary;


  const clearFilters = () => {
    const def = defaultDateRange();
    setCentreIds([]);
    setDoctorId('');
    setServiceId('');
    setDateFrom(def.from);
    setDateTo(def.to);
    // Re-run the report with the defaults instead of waiting for a manual
    // "Load report" click. Pass values explicitly because the setX calls
    // above haven't flushed yet.
    report.mutate({
      centre_ids: [],
      doctor_id: null,
      service_id: null,
      date_from: def.from,
      date_to: def.to,
    });
  };

  const hasFilters =
    centreIds.length > 0 ||
    doctorId !== '' ||
    serviceId !== '' ||
    dateFrom !== initialRange.from ||
    dateTo !== initialRange.to;

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Doctor Ratings</h1>
        <p className="text-[12.5px] text-fg-subtle">
          Average rating (out of 10) and total feedback count, grouped by doctor by default.
        </p>
      </div>

      {/* Filter row */}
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
            <ExportButtons
              format="excel"
              disabled
              onClick={(format) =>
                downloadBlob(
                  'GET',
                  buildDoctorRatingsExportUrl({
                    centre_ids: centreIds,
                    doctor_id: doctorId ? Number(doctorId) : null,
                    service_id: serviceId ? Number(serviceId) : null,
                    date_from: dateFrom,
                    date_to: dateTo,
                    format,
                  }),
                ).catch((e) =>
                  toast.error((e as ApiError).message || `Could not export ${format.toUpperCase()}`),
                )
              }
            />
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
      <Card className="overflow-hidden">
        <header className="flex items-center justify-between border-b border-hairline px-4 py-3">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
            <Star className="size-4 text-accent-amber" /> Ratings
            <span className="text-[11.5px] font-normal text-fg-subtle">
              {summaryRows.length} {summaryRows.length === 1 ? 'row' : 'rows'}
            </span>
          </h2>
          {showResult && (
            <span className="text-[11.5px] text-fg-subtle">
              {`Grouped by `}
              <span className="font-medium text-fg-muted">{groupBy.replace('+', ' + ')}</span>
              {` · ${result?.filters.date_from} → ${result?.filters.date_to}`}
            </span>
          )}
          {!showResult && (
            <span className="text-[11.5px] text-fg-subtle">All-time summary (filtered view appears after loading)</span>
          )}
        </header>
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              {(showResult ? groupBy === 'doctor' : true) && (
                <TableHead className="w-[44%] pl-4">Doctor</TableHead>
              )}
              {showResult && groupBy === 'service' && (
                <TableHead className="w-[44%] pl-4">Service</TableHead>
              )}
              {showResult && groupBy === 'doctor+service' && (
                <>
                  <TableHead className="w-[28%] pl-4">Doctor</TableHead>
                  <TableHead className="w-[28%]">Service</TableHead>
                </>
              )}
              <TableHead className="w-[28%] text-end">Average rating</TableHead>
              <TableHead className="w-[28%] text-end pr-4">Total feedbacks</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(filters.isLoading || report.isPending) && summaryRows.length === 0 && (
              <>
                {Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={`sk-${i}`}>
                    <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-44" /></TableCell>
                    <TableCell className="text-end"><Skeleton className="ml-auto h-4 w-20" /></TableCell>
                    <TableCell className="text-end pr-4"><Skeleton className="ml-auto h-4 w-16" /></TableCell>
                  </TableRow>
                ))}
              </>
            )}

            {!filters.isLoading && !report.isPending && summaryRows.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="py-12 text-center text-[13px] text-fg-muted">
                  No ratings recorded {showResult ? 'for the selected filters.' : 'yet.'}
                </TableCell>
              </TableRow>
            )}

            {summaryRows.map((row, i) => (
              <RatingRow
                key={`${row.doctor_id ?? 'd'}-${row.service_id ?? 's'}-${i}`}
                row={row}
                groupBy={showResult ? groupBy : 'doctor'}
              />
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------

function RatingRow({
  row,
  groupBy,
}: {
  row: DoctorRatingsRow;
  groupBy: 'doctor' | 'service' | 'doctor+service';
}) {
  const ratingTone =
    row.avg_rating >= 8 ? 'success' : row.avg_rating >= 6 ? 'warning' : row.avg_rating > 0 ? 'danger' : 'neutral';
  const linkable = groupBy !== 'service' && row.doctor_id != null;
  return (
    <TableRow className="group">
      {groupBy !== 'service' && (
        <TableCell className="py-2.5 pl-4">
          {linkable ? (
            <Link
              to={`/reports/feedbacks/${row.doctor_id}`}
              className="flex items-center gap-2 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
              aria-label={`View category breakdown for ${row.doctor?.name ?? 'doctor'}`}
            >
              <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent-cyan/10 text-accent-cyan">
                <Stethoscope className="size-3.5" />
              </div>
              <span className="truncate text-[13px] font-medium text-fg transition-colors group-hover:text-accent-cyan-hover group-hover:underline">
                {row.doctor?.name ?? '—'}
              </span>
              <ChevronRight className="size-3.5 shrink-0 text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
            </Link>
          ) : (
            <div className="flex items-center gap-2">
              <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent-cyan/10 text-accent-cyan">
                <Stethoscope className="size-3.5" />
              </div>
              <span className="truncate text-[13px] font-medium text-fg">
                {row.doctor?.name ?? '—'}
              </span>
            </div>
          )}
        </TableCell>
      )}
      {(groupBy === 'service' || groupBy === 'doctor+service') && (
        <TableCell className={cn('text-[12.5px] text-fg-muted', groupBy === 'service' && 'pl-4')}>
          {row.service?.name ?? '—'}
        </TableCell>
      )}
      <TableCell className="text-end">
        <Badge variant={ratingTone} dot className="text-[11.5px] tabular-nums">
          {row.avg_rating.toFixed(2)}
          <span className="ml-0.5 opacity-60">/ 10</span>
        </Badge>
      </TableCell>
      <TableCell className="text-end pr-4 text-[13px] tabular-nums text-fg">
        {row.total_feedbacks.toLocaleString()}
      </TableCell>
    </TableRow>
  );
}

// ---------------------------------------------------------------------------
// Filter UI components.
// ---------------------------------------------------------------------------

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
  options: Array<{ id: number; name: string }>;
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

/**
 * Pair of "PDF" + "Excel" buttons. Both fire `onClick(format)` and the
 * caller is responsible for actually triggering the download (so the URL
 * builder lives next to the report state).
 */
function ExportButtons({
  disabled,
  onClick,
}: {
  /** Default for the icon — kept for consumer side effect compatibility. */
  format?: 'pdf' | 'excel';
  disabled?: boolean;
  onClick: (format: 'pdf' | 'excel') => void;
}) {
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={disabled}
        onClick={() => onClick('pdf')}
        title="Download PDF"
      >
        <FileText className="size-3.5" /> PDF
      </Button>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={disabled}
        onClick={() => onClick('excel')}
        title="Download Excel"
      >
        <FileSpreadsheet className="size-3.5" /> Excel
      </Button>
    </>
  );
}

// Suppress unused-import warning for an icon kept for symmetry with the
// download-arrow style used elsewhere — handy if someone wants a single
// "Export ▾" trigger later.
Download;


