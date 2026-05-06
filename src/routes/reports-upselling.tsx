import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  CalendarDays,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  Filter,
  Search,
  TrendingUp,
  X,
} from 'lucide-react';
import { ApiError, downloadBlob } from '@/lib/api';
import {
  type UpsellingFilters,
  buildDateRange,
  buildExportBody,
  fetchDoctorUpsellingReport,
  fetchUpsellingFilters,
} from '@/lib/reports/upselling-api';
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

export default function DoctorUpsellingReportPage() {
  const { has } = usePermissions();
  const canView = has('upselling_report');

  const initial = useMemo(defaultDateRange, []);
  const [dateFrom, setDateFrom] = useState(initial.from);
  const [dateTo, setDateTo] = useState(initial.to);
  const [centreIds, setCentreIds] = useState<number[]>([]);
  const [search, setSearch] = useState('');

  const filters = useQuery({
    queryKey: ['reports', 'upselling', 'filters'] as const,
    queryFn: ({ signal }) => fetchUpsellingFilters(signal),
    enabled: canView,
  });

  type ReportOverride = { location_id: number[]; date_range: string };

  const buildPayload = (overrides?: Partial<ReportOverride>) => ({
    location_id: overrides?.location_id !== undefined ? overrides.location_id : centreIds,
    date_range: overrides?.date_range !== undefined ? overrides.date_range : buildDateRange(dateFrom, dateTo),
  });

  const report = useMutation({
    mutationFn: (overrides?: Partial<ReportOverride>) => fetchDoctorUpsellingReport(buildPayload(overrides)),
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
    return rows.filter((r) => r.doctor_name.toLowerCase().includes(q));
  }, [rows, search]);

  const totals = useMemo(() => {
    const total = rows.reduce((sum, r) => sum + Number(r.total_upselling_amount ?? 0), 0);
    const top = rows[0];
    const max = rows.reduce((m, r) => Math.max(m, Number(r.total_upselling_amount ?? 0)), 0);
    return { total, top, max };
  }, [rows]);

  const clearFilters = () => {
    const def = defaultDateRange();
    setDateFrom(def.from);
    setDateTo(def.to);
    setCentreIds([]);
    setSearch('');
    report.mutate({ location_id: [], date_range: buildDateRange(def.from, def.to) });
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
          <h1 className="text-lg font-semibold text-fg">Doctor Upselling Report</h1>
          <p className="mt-2 text-[13px] text-fg-muted">You don't have permission to view this report.</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Doctor Upselling Report</h1>
        <p className="text-[12.5px] text-fg-subtle">
          Total upsells closed by each doctor across the selected centres and date range.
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
              onClick={() =>
                downloadBlob(
                  'POST',
                  '/api/reports/upselling/doctor/export',
                  buildExportBody({ ...buildPayload(), format: 'pdf' }),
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
                  buildExportBody({ ...buildPayload(), format: 'excel' }),
                ).catch((e) => toast.error((e as ApiError).message || 'Could not export Excel'))
              }
            >
              <FileSpreadsheet className="size-3.5" /> Excel
            </Button>
            <Button size="sm" onClick={() => report.mutate(undefined)} disabled={report.isPending}>
              {report.isPending && <Spinner />} Load report
            </Button>
          </div>
        </div>
      </Card>

      {filters.error && (
        <ErrorBox>Couldn't load filters: {(filters.error as Error).message}</ErrorBox>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <KpiTile tone="info" label="Doctors" value={rows.length.toLocaleString()} />
        <KpiTile tone="success" label="Total upselling" value={formatCurrency(totals.total)} />
        <KpiTile
          tone="warning"
          label="Top doctor"
          value={totals.top ? `${totals.top.doctor_name}` : '—'}
          sub={totals.top ? formatCurrency(Number(totals.top.total_upselling_amount)) : undefined}
        />
      </div>

      <Card className="overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
            <TrendingUp className="size-4 text-accent-cyan" /> Doctors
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
              <TableHead className="w-[8%] pl-4">#</TableHead>
              <TableHead className="w-[52%]">Doctor</TableHead>
              <TableHead className="w-[40%] pr-4 text-end">Total upselling</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {report.isPending && rows.length === 0 && (
              <>
                {Array.from({ length: 6 }).map((_, i) => (
                  <TableRow key={`sk-${i}`}>
                    {Array.from({ length: 3 }).map((__, j) => (
                      <TableCell key={j} className="py-2.5">
                        <Skeleton className="h-4 w-32" />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </>
            )}
            {!report.isPending && filteredRows.length === 0 && (
              <TableRow>
                <TableCell colSpan={3} className="py-12 text-center text-[13px] text-fg-muted">
                  {search ? `No doctors match "${search}".` : 'No upselling activity for these filters.'}
                </TableCell>
              </TableRow>
            )}
            {filteredRows.map((r, i) => {
              const pct = totals.max > 0 ? (r.total_upselling_amount / totals.max) * 100 : 0;
              const detailParams = new URLSearchParams();
              detailParams.set('from', dateFrom);
              detailParams.set('to', dateTo);
              if (centreIds.length > 0) detailParams.set('centres', centreIds.join(','));
              const detailHref = `/reports/upselling/doctor/${r.doctor_id}?${detailParams.toString()}`;
              return (
                <TableRow key={r.doctor_id}>
                  <TableCell className="py-2 pl-4 text-[12px] tabular-nums text-fg-subtle">{i + 1}</TableCell>
                  <TableCell className="text-[13px] font-medium text-fg">
                    <Link to={detailHref} className="text-accent-cyan hover:underline">
                      {r.doctor_name}
                    </Link>
                    <div className="mt-1 h-1 w-full max-w-[260px] overflow-hidden rounded-full bg-surface">
                      <div className="h-full rounded-full bg-accent-cyan" style={{ width: `${Math.max(pct, 2)}%` }} />
                    </div>
                  </TableCell>
                  <TableCell className="pr-4 text-end text-[13px] font-semibold tabular-nums text-fg">
                    {formatCurrency(r.total_upselling_amount)}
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
      <div className="mt-0.5 truncate text-[18px] font-semibold tabular-nums text-fg">{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-fg-subtle">{sub}</div>}
    </Card>
  );
}

function CentresPill({
  options,
  value,
  onChange,
  loading,
}: {
  options: UpsellingFilters['locations'];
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
