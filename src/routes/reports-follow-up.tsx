import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  CalendarDays,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  Filter,
  PhoneCall,
  Search,
  X,
} from 'lucide-react';
import { ApiError, downloadBlob } from '@/lib/api';
import {
  type FollowUpFilters,
  type FollowUpReportType,
  buildDateRange,
  buildFollowUpExportBody,
  fetchFollowUpFilters,
  fetchFollowUpReport,
} from '@/lib/reports/follow-up-api';
import { FilterPill } from '@/components/filters/filter-pill';
import { DateRangePicker, formatDateRangeLabel } from '@/components/filters/date-range-picker';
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
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';

const TABS: ReadonlyArray<{ key: FollowUpReportType; label: string; sub: string }> = [
  { key: 'default', label: 'Consultancy Follow-up', sub: 'Consulted >7 days ago, no treatment, balance > 100' },
  { key: 'monthly', label: 'Treatment Follow-up', sub: 'Last treatment 31+ days ago, no future visit' },
];

export default function FollowUpReportPage() {
  const { has } = usePermissions();
  const canView = has('follow_up_manage');

  const [reportType, setReportType] = useState<FollowUpReportType>('default');
  const [centreIds, setCentreIds] = useState<number[]>([]);
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const filters = useQuery({
    queryKey: ['reports', 'follow-up', 'filters'] as const,
    queryFn: ({ signal }) => fetchFollowUpFilters(signal),
    enabled: canView,
  });

  type ReportOverride = {
    report_type: FollowUpReportType;
    location_id: number[];
    search: string;
    date_range: string;
  };

  const buildPayload = (overrides?: Partial<ReportOverride>) => ({
    report_type: overrides?.report_type !== undefined ? overrides.report_type : reportType,
    location_id: overrides?.location_id !== undefined ? overrides.location_id : centreIds,
    search: overrides?.search !== undefined ? overrides.search : search,
    date_range:
      overrides?.date_range !== undefined
        ? overrides.date_range
        : dateFrom && dateTo
          ? buildDateRange(dateFrom, dateTo)
          : '',
  });

  const report = useMutation({
    mutationFn: (overrides?: Partial<ReportOverride>) => {
      const p = buildPayload(overrides);
      return fetchFollowUpReport({
        report_type: p.report_type,
        location_id: p.location_id,
        search: p.search,
        date_range: p.date_range || undefined,
      });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not load report'),
  });

  useEffect(() => {
    if (canView) report.mutate(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canView, reportType]);

  const rows = report.data?.rows ?? [];

  const totals = useMemo(() => {
    let cashIn = 0;
    let cashOut = 0;
    for (const r of rows) {
      cashIn += Number(r.cash_receive ?? 0);
      cashOut += Number(r.settle_amount_with_tax ?? 0);
    }
    return { count: rows.length, cashIn, cashOut, balance: cashIn - cashOut };
  }, [rows]);

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Follow Up Report</h1>
          <p className="mt-2 text-[13px] text-fg-muted">You don't have permission to view this report.</p>
        </Card>
      </div>
    );
  }

  const isMonthly = reportType === 'monthly';

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Follow Up Report</h1>
        <p className="text-[12.5px] text-fg-subtle">
          Patients who paid but went silent — bring them back before the balance ages out.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-1 border-b border-hairline">
        {TABS.map((t) => {
          const active = reportType === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setReportType(t.key)}
              className={cn(
                '-mb-px inline-flex flex-col items-start gap-0.5 border-b-2 px-3 py-2 text-left transition-colors',
                active ? 'border-accent-cyan text-fg' : 'border-transparent text-fg-muted hover:text-fg',
              )}
            >
              <span className="text-[12.5px] font-medium">{t.label}</span>
              <span className="text-[10.5px] text-fg-subtle">{t.sub}</span>
            </button>
          );
        })}
      </div>

      <Card className="px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <label className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-elevated px-2 text-[12.5px] text-fg-muted shadow-xs ring-1 ring-inset ring-hairline focus-within:ring-accent-cyan/40">
            <Search className="size-3.5 text-fg-subtle" />
            <span className="text-[11px] font-medium text-fg-subtle">Patient</span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') report.mutate(undefined);
              }}
              placeholder="Name or phone…"
              className="h-7 w-44 bg-transparent text-fg focus:outline-none"
            />
          </label>
          <CentresPill
            options={filters.data?.locations ?? []}
            value={centreIds}
            onChange={setCentreIds}
            loading={filters.isLoading}
          />
          <FilterPill
            icon={CalendarDays}
            label="Date"
            value={dateFrom && dateTo ? formatDateRangeLabel(dateFrom, dateTo) : undefined}
            onClear={() => {
              setDateFrom('');
              setDateTo('');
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
          {(centreIds.length > 0 || search.trim() !== '' || dateFrom || dateTo) && (
            <button
              type="button"
              onClick={() => {
                setCentreIds([]);
                setSearch('');
                setDateFrom('');
                setDateTo('');
                report.mutate({ location_id: [], search: '', date_range: '' });
              }}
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
                  '/api/reports/follow-up/export',
                  buildFollowUpExportBody({ ...buildPayload(), format: 'pdf' }),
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
                  '/api/reports/follow-up/export',
                  buildFollowUpExportBody({ ...buildPayload(), format: 'excel' }),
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

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiTile tone="info" label="Patients to follow up" value={totals.count.toLocaleString()} />
        <KpiTile tone="success" label="Cash received" value={formatCurrency(totals.cashIn)} />
        <KpiTile tone="warning" label="Settled" value={formatCurrency(totals.cashOut)} />
        <KpiTile tone="danger" label="Outstanding balance" value={formatCurrency(totals.balance)} />
      </div>

      <Card className="overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
            <PhoneCall className="size-4 text-accent-cyan" /> Follow up list
            <span className="text-[11.5px] font-normal text-fg-subtle">
              {rows.length} {rows.length === 1 ? 'patient' : 'patients'}
            </span>
          </h2>
        </header>
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[10%] pl-4">Patient ID</TableHead>
              <TableHead className="w-[22%]">Patient</TableHead>
              <TableHead className="w-[14%]">Phone</TableHead>
              <TableHead className="w-[16%]">Centre</TableHead>
              <TableHead className="w-[12%]">{isMonthly ? 'Last treatment' : 'Conversion date'}</TableHead>
              <TableHead className="w-[8%] text-end">Cash in</TableHead>
              <TableHead className="w-[8%] text-end">Settled</TableHead>
              <TableHead className="w-[10%] pr-4 text-end">Balance</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {report.isPending && rows.length === 0 && (
              <>
                {Array.from({ length: 6 }).map((_, i) => (
                  <TableRow key={`sk-${i}`}>
                    {Array.from({ length: 8 }).map((__, j) => (
                      <TableCell key={j} className="py-2.5">
                        <Skeleton className="h-4 w-20" />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </>
            )}
            {!report.isPending && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="py-12 text-center text-[13px] text-fg-muted">
                  No patients to follow up for these filters.
                </TableCell>
              </TableRow>
            )}
            {rows.map((r, i) => {
              const dateField = isMonthly ? r.scheduled_date : r.created_at;
              return (
                <TableRow key={`${r.patient_id}-${i}`}>
                  <TableCell className="py-2 pl-4 text-[12.5px] tabular-nums text-fg-muted">{r.patient_id}</TableCell>
                  <TableCell className="text-[13px] font-medium text-fg">{r.name}</TableCell>
                  <TableCell className="text-[12.5px] text-fg-muted">{r.phone ?? '—'}</TableCell>
                  <TableCell className="text-[12.5px] text-fg-muted">{r.centre ?? '—'}</TableCell>
                  <TableCell className="text-[12.5px] text-fg-muted nums-tabular">
                    {dateField ? String(dateField).slice(0, 10) : '—'}
                  </TableCell>
                  <TableCell className="text-end text-[12.5px] tabular-nums text-fg-muted">
                    {formatCurrency(r.cash_receive)}
                  </TableCell>
                  <TableCell className="text-end text-[12.5px] tabular-nums text-fg-muted">
                    {formatCurrency(r.settle_amount_with_tax)}
                  </TableCell>
                  <TableCell className="pr-4 text-end text-[13px] font-semibold tabular-nums text-fg">
                    {formatCurrency(r.balance)}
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

function CentresPill({
  options,
  value,
  onChange,
  loading,
}: {
  options: FollowUpFilters['locations'];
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
