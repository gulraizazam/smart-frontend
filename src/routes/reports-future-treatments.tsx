import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  CalendarClock,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  Filter,
  ListChecks,
  Search,
  X,
} from 'lucide-react';
import { ApiError, downloadBlob } from '@/lib/api';
import {
  type FutureTreatmentsFilters,
  buildFutureTreatmentsExportBody,
  fetchFutureTreatmentsFilters,
  fetchFutureTreatmentsReport,
} from '@/lib/reports/future-treatments-api';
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
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';

export default function FutureTreatmentsReportPage() {
  const { has } = usePermissions();
  const canView = has('followuppatient_manage');

  const [centreIds, setCentreIds] = useState<number[]>([]);
  const [serviceId, setServiceId] = useState<string>('');
  const [search, setSearch] = useState('');

  const filters = useQuery({
    queryKey: ['reports', 'future-treatments', 'filters'] as const,
    queryFn: ({ signal }) => fetchFutureTreatmentsFilters(signal),
    enabled: canView,
  });

  type ReportOverride = {
    location_id: number[];
    service_id: string;
  };

  const buildPayload = (overrides?: Partial<ReportOverride>) => ({
    location_id: overrides?.location_id !== undefined ? overrides.location_id : centreIds,
    service_id: overrides?.service_id !== undefined ? overrides.service_id : serviceId,
  });

  const report = useMutation({
    mutationFn: (overrides?: Partial<ReportOverride>) =>
      fetchFutureTreatmentsReport({
        location_id: buildPayload(overrides).location_id,
        service_id: buildPayload(overrides).service_id || null,
      }),
    onError: (err) => toast.error((err as ApiError).message || 'Could not load report'),
  });

  useEffect(() => {
    if (canView) report.mutate(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canView]);

  const rows = report.data?.rows ?? [];
  const meta = report.data?.meta;
  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.patient_name.toLowerCase().includes(q) ||
        r.service_name.toLowerCase().includes(q) ||
        r.appointment_status.toLowerCase().includes(q),
    );
  }, [rows, search]);

  const clearFilters = () => {
    setCentreIds([]);
    setServiceId('');
    setSearch('');
    report.mutate({ location_id: [], service_id: '' });
  };

  const hasFilters = centreIds.length > 0 || serviceId !== '' || search.trim() !== '';

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Future Treatments Report</h1>
          <p className="mt-2 text-[13px] text-fg-muted">You don't have permission to view this report.</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Future Treatments Report</h1>
        <p className="text-[12.5px] text-fg-subtle">
          Treatments scheduled in the next 7 days. {meta?.start_date && meta?.end_date && (
            <span>
              <span className="text-fg-muted">Period:</span>{' '}
              <span className="text-fg">{meta.start_date} → {meta.end_date}</span>
            </span>
          )}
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
            icon={ListChecks}
            label="Service"
            placeholder="All services"
            value={serviceId}
            onChange={setServiceId}
            options={(filters.data?.services ?? []).map((s) => ({ value: String(s.id), label: s.name }))}
            loading={filters.isLoading}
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
                  '/api/reports/future-treatments/export',
                  buildFutureTreatmentsExportBody({
                    location_id: centreIds,
                    service_id: serviceId || null,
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
              onClick={() =>
                downloadBlob(
                  'POST',
                  '/api/reports/future-treatments/export',
                  buildFutureTreatmentsExportBody({
                    location_id: centreIds,
                    service_id: serviceId || null,
                    format: 'excel',
                  }),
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

      <Card className="overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
            <CalendarClock className="size-4 text-accent-cyan" /> Scheduled treatments
            <span className="text-[11.5px] font-normal text-fg-subtle">
              {filteredRows.length} of {rows.length} {rows.length === 1 ? 'appointment' : 'appointments'}
            </span>
          </h2>
          <label className="inline-flex items-center gap-1.5 text-[12px] text-fg-muted">
            <Search className="size-3.5 text-fg-subtle" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search patient / service…"
              className="h-8 w-64 rounded-md bg-elevated px-2 text-[12.5px] text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            />
          </label>
        </header>
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[28%] pl-4">Patient</TableHead>
              <TableHead className="w-[28%]">Service</TableHead>
              <TableHead className="w-[24%]">Scheduled</TableHead>
              <TableHead className="w-[20%] pr-4">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {report.isPending && rows.length === 0 && (
              <>
                {Array.from({ length: 6 }).map((_, i) => (
                  <TableRow key={`sk-${i}`}>
                    {Array.from({ length: 4 }).map((__, j) => (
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
                <TableCell colSpan={4} className="py-12 text-center text-[13px] text-fg-muted">
                  {search ? `No rows match "${search}".` : 'No treatments scheduled in the next 7 days.'}
                </TableCell>
              </TableRow>
            )}
            {filteredRows.map((r, i) => (
              <TableRow key={`${r.patient_name}-${r.scheduled_date}-${i}`}>
                <TableCell className="py-2 pl-4 text-[13px] font-medium text-fg">{r.patient_name}</TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">{r.service_name}</TableCell>
                <TableCell className="text-[12.5px] text-fg-muted nums-tabular">
                  {r.scheduled_date ? formatDateTime(r.scheduled_date) : '—'}
                </TableCell>
                <TableCell className="pr-4">
                  <Badge variant="neutral" className="text-[10.5px]">
                    {r.appointment_status}
                  </Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}

function formatDateTime(s: string): string {
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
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
  icon?: typeof ListChecks;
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
  options: FutureTreatmentsFilters['locations'];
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
