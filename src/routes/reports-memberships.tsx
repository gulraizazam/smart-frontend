import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Award,
  CalendarDays,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  Filter,
  Search,
  X,
} from 'lucide-react';
import { ApiError, downloadBlob } from '@/lib/api';
import {
  type MembershipFilters,
  type MembershipReportRow,
  buildDateRange,
  buildMembershipExportUrl,
  fetchMembershipFilters,
  fetchMembershipReport,
} from '@/lib/reports/membership-report-api';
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

const NO_MEMBERSHIP = 'no_membership';

export default function MembershipReportPage() {
  const { has } = usePermissions();
  const canView = has('operations_reports_manage');

  const initial = useMemo(defaultDateRange, []);
  const [dateFrom, setDateFrom] = useState(initial.from);
  const [dateTo, setDateTo] = useState(initial.to);
  const [centreIds, setCentreIds] = useState<number[]>([]);
  const [membershipTypeId, setMembershipTypeId] = useState<string>('');
  const [search, setSearch] = useState('');

  const filters = useQuery({
    queryKey: ['reports', 'memberships', 'filters'] as const,
    queryFn: ({ signal }) => fetchMembershipFilters(signal),
    enabled: canView,
  });

  type ReportOverride = {
    location_id: number[];
    membership_type_id: string;
    date_range: string;
  };

  const buildPayload = (overrides?: Partial<ReportOverride>) => ({
    location_id:
      overrides?.location_id !== undefined ? overrides.location_id : centreIds,
    membership_type_id:
      overrides?.membership_type_id !== undefined
        ? overrides.membership_type_id
        : membershipTypeId,
    date_range:
      overrides?.date_range !== undefined ? overrides.date_range : buildDateRange(dateFrom, dateTo),
  });

  const report = useMutation({
    mutationFn: (overrides?: Partial<ReportOverride>) => fetchMembershipReport(buildPayload(overrides)),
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
        r.user_name.toLowerCase().includes(q) ||
        r.location.toLowerCase().includes(q) ||
        r.service_name.toLowerCase().includes(q) ||
        r.membership_code.toLowerCase().includes(q) ||
        r.membership_type.toLowerCase().includes(q),
    );
  }, [rows, search]);

  // Aggregate KPIs straight from the row collection so the cards always
  // match the table the user is looking at.
  const stats = useMemo(() => {
    const totalRows = rows.length;
    const consumed = rows.filter((r) => r.service_status?.toLowerCase() === 'consumed').length;
    const noMembership = rows.filter((r) => r.membership_type === 'No membership').length;
    const uniqueUsers = new Set(rows.map((r) => r.user_id).filter((id): id is number => typeof id === 'number')).size;
    return { totalRows, consumed, notConsumed: totalRows - consumed, noMembership, uniqueUsers };
  }, [rows]);

  const clearFilters = () => {
    const def = defaultDateRange();
    setDateFrom(def.from);
    setDateTo(def.to);
    setCentreIds([]);
    setMembershipTypeId('');
    setSearch('');
    report.mutate({
      location_id: [],
      membership_type_id: '',
      date_range: buildDateRange(def.from, def.to),
    });
  };

  const hasFilters =
    centreIds.length > 0 ||
    membershipTypeId !== '' ||
    dateFrom !== initial.from ||
    dateTo !== initial.to ||
    search.trim() !== '';

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Membership Reports</h1>
          <p className="mt-2 text-[13px] text-fg-muted">You don't have permission to view this report.</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Membership Reports</h1>
        <p className="text-[12.5px] text-fg-subtle">
          Membership-eligible services delivered, grouped by user. Filter by centre, membership type, or date range.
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
            icon={Award}
            label="Membership"
            placeholder="All types"
            value={membershipTypeId}
            onChange={setMembershipTypeId}
            options={[
              { value: NO_MEMBERSHIP, label: 'No membership' },
              ...(filters.data?.membership_types ?? []).map((m) => ({
                value: String(m.id),
                label: m.name,
              })),
            ]}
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
                  'GET',
                  buildMembershipExportUrl({
                    location_id: centreIds,
                    membership_type_id: membershipTypeId || null,
                    date_range: buildDateRange(dateFrom, dateTo),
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
                  'GET',
                  buildMembershipExportUrl({
                    location_id: centreIds,
                    membership_type_id: membershipTypeId || null,
                    date_range: buildDateRange(dateFrom, dateTo),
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

      {report.data?.meta.truncated && (
        <div className="rounded-lg border border-accent-amber/30 bg-accent-amber/10 px-3 py-2 text-[12.5px] text-accent-amber">
          Showing the first {report.data.meta.returned?.toLocaleString() ?? '5,000'} of{' '}
          {report.data.meta.total.toLocaleString()} matching rows. Tighten the date range or pick
          fewer centres to see the rest.
        </div>
      )}

      {/* KPI tiles */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiTile tone="info" label="Total rows" value={stats.totalRows.toLocaleString()} sub={`${stats.uniqueUsers.toLocaleString()} unique members`} />
        <KpiTile tone="success" label="Consumed" value={stats.consumed.toLocaleString()} />
        <KpiTile tone="warning" label="Not consumed" value={stats.notConsumed.toLocaleString()} />
        <KpiTile tone="danger" label="No membership" value={stats.noMembership.toLocaleString()} sub="Users with eligible services but no membership" />
      </div>

      {/* Table */}
      <Card className="overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
            <Award className="size-4 text-accent-cyan" /> Memberships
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
              placeholder="Search user / service / code…"
              className="h-8 w-64 rounded-md bg-elevated px-2 text-[12.5px] text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            />
          </label>
        </header>
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[20%] pl-4">User</TableHead>
              <TableHead className="w-[14%]">Centre</TableHead>
              <TableHead className="w-[18%]">Service</TableHead>
              <TableHead className="w-[10%]">Service status</TableHead>
              <TableHead className="w-[14%]">Membership</TableHead>
              <TableHead className="w-[14%]">Code</TableHead>
              <TableHead className="w-[10%] pr-4">Assigned</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {report.isPending && rows.length === 0 && (
              <>
                {Array.from({ length: 6 }).map((_, i) => (
                  <TableRow key={`sk-${i}`}>
                    <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-32" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-24" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-32" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-20" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-20" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-24" /></TableCell>
                    <TableCell className="pr-4"><Skeleton className="h-4 w-20" /></TableCell>
                  </TableRow>
                ))}
              </>
            )}

            {!report.isPending && filteredRows.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="py-12 text-center text-[13px] text-fg-muted">
                  {search ? `No rows match "${search}".` : 'No memberships found for these filters.'}
                </TableCell>
              </TableRow>
            )}

            {filteredRows.map((r, i) => (
              <Row key={`${r.user_id ?? 'u'}-${i}`} row={r} />
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------

function Row({ row }: { row: MembershipReportRow }) {
  const consumed = row.service_status?.toLowerCase() === 'consumed';
  const hasMembership = row.membership_type !== 'No membership';
  return (
    <TableRow className="group">
      <TableCell className="py-2.5 pl-4">
        <div className="truncate text-[13px] font-medium text-fg">{row.user_name}</div>
      </TableCell>
      <TableCell className="text-[12.5px] text-fg-muted">{row.location}</TableCell>
      <TableCell className="text-[12.5px] text-fg-muted">
        <span className="line-clamp-1">{row.service_name}</span>
      </TableCell>
      <TableCell>
        <Badge variant={consumed ? 'success' : 'warning'} dot className="text-[10.5px]">
          {row.service_status}
        </Badge>
      </TableCell>
      <TableCell>
        {hasMembership ? (
          <Badge variant="accent" className="text-[10.5px]">{row.membership_type}</Badge>
        ) : (
          <Badge variant="neutral" className="text-[10.5px]">No membership</Badge>
        )}
      </TableCell>
      <TableCell>
        {hasMembership ? (
          <code className="rounded bg-surface/60 px-1.5 py-0.5 font-mono text-[11px] text-fg-muted">
            {row.membership_code}
          </code>
        ) : (
          <span className="text-[12px] text-fg-subtle">—</span>
        )}
      </TableCell>
      <TableCell className="pr-4 text-[12px] text-fg-muted nums-tabular">
        {row.assigned_at ? row.assigned_at.slice(0, 10) : '—'}
      </TableCell>
    </TableRow>
  );
}

// ---------------------------------------------------------------------------
// Filter UI components.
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
  icon?: typeof Award;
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
  options: MembershipFilters['locations'];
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

