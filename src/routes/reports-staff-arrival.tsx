import { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  CalendarDays,
  ChevronDown,
  Filter,
  Footprints,
  PieChart,
  TrendingUp,
  UserCheck,
  UserCog,
  Users as UsersIcon,
  X,
} from 'lucide-react';
import { ApiError } from '@/lib/api';
import {
  type StaffArrivalFilters,
  type StaffArrivalStats,
  buildDateRange,
  fetchStaffArrivalFilters,
  fetchStaffArrivalReport,
} from '@/lib/reports/staff-arrival-api';
import { cn } from '@/lib/cn';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBox } from '@/components/ui/error-box';
import { Spinner } from '@/components/ui/spinner';
import { FilterPill } from '@/components/filters/filter-pill';
import { DateRangePicker, formatDateRangeLabel } from '@/components/filters/date-range-picker';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';

type ReportType = 'consultancy' | 'treatment';

function defaultDateRange(): { from: string; to: string } {
  const to = new Date();
  to.setDate(to.getDate() - 1);
  const from = new Date(to);
  from.setDate(from.getDate() - 7);
  return {
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
  };
}

export default function StaffArrivalReportPage() {
  const { has } = usePermissions();
  const canView = has('staff_wise_arrival_manage') || has('reports_staff_arrival_manage');

  const initial = useMemo(defaultDateRange, []);
  const [dateFrom, setDateFrom] = useState(initial.from);
  const [dateTo, setDateTo] = useState(initial.to);
  const [centreIds, setCentreIds] = useState<number[]>([]);
  const [createdBy, setCreatedBy] = useState<string>('');
  // Report type is preserved from the legacy form. The backend doesn't
  // currently differentiate consultancy vs treatment in the staff-wise
  // arrival aggregation, but we keep the control wired so the UI matches
  // the existing report and the API can use it later without a frontend
  // change.
  const [reportType, setReportType] = useState<ReportType>('consultancy');

  const filters = useQuery({
    queryKey: ['reports', 'staff-arrival', 'filters'] as const,
    queryFn: ({ signal }) => fetchStaffArrivalFilters(signal),
    enabled: canView,
  });

  type ReportOverride = {
    date_range: string;
    location_id: number[];
    created_by: number | null;
  };

  const buildPayload = (overrides?: Partial<ReportOverride>): ReportOverride => ({
    date_range: overrides?.date_range ?? buildDateRange(dateFrom, dateTo),
    location_id: overrides?.location_id ?? centreIds,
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
      return fetchStaffArrivalReport({
        date_range: p.date_range,
        location_id: p.location_id.length > 0 ? p.location_id : undefined,
        created_by: p.created_by,
      });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not load report'),
  });

  const stats = report.data?.stats;

  const clearFilters = () => {
    const def = defaultDateRange();
    setDateFrom(def.from);
    setDateTo(def.to);
    setCentreIds([]);
    setCreatedBy('');
    setReportType('consultancy');
  };

  const hasFilters =
    centreIds.length > 0 ||
    createdBy !== '' ||
    reportType !== 'consultancy' ||
    dateFrom !== initial.from ||
    dateTo !== initial.to;

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Staff Wise Arrival Report</h1>
          <p className="mt-2 text-[13px] text-fg-muted">You don't have permission to view this report.</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1200px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Staff Wise Arrival Report</h1>
        <p className="text-[12.5px] text-fg-subtle">
          Scheduled vs arrived appointments per staff member, with walk-in adjustments and arrival ratios.
        </p>
      </div>

      {/* Filters */}
      <Card className="px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <FilterSelect
            icon={PieChart}
            label="Type"
            value={reportType}
            onChange={(v) => setReportType(v as ReportType)}
            options={[
              { value: 'consultancy', label: 'Consultancy' },
              { value: 'treatment', label: 'Treatment' },
            ]}
            loading={false}
          />
          <CentresPill
            options={filters.data?.locations ?? []}
            value={centreIds}
            onChange={setCentreIds}
            loading={filters.isLoading}
          />
          <FilterPill
            icon={CalendarDays}
            label="Scheduled date"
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
          <FilterSelect
            icon={UserCog}
            label="Created by"
            placeholder="All users"
            value={createdBy}
            onChange={setCreatedBy}
            options={(filters.data?.users ?? []).map((u) => ({ value: String(u.id), label: u.name }))}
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
          <div className="ml-auto">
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

      {!stats && !report.isPending && (
        <Card className="px-4 py-12 text-center text-[13px] text-fg-muted">
          Choose a date range and click <span className="font-medium text-fg">Load report</span> to fetch results.
        </Card>
      )}

      {stats && <StatsPanel stats={stats} />}
    </div>
  );
}

// ---------------------------------------------------------------------------

function StatsPanel({ stats }: { stats: StaffArrivalStats }) {
  const heading = stats.user_name?.trim() ? stats.user_name : stats.centre_label;
  const showWalkin = stats.walkin_customers > 0 || stats.arrival_ratio_without_walkin !== stats.arrival_ratio;

  return (
    <div className="space-y-3">
      <Card className="px-4 py-3">
        <h2 className="text-[15px] font-semibold text-fg">{heading || 'All centres'}</h2>
      </Card>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiTile
          tone="info"
          icon={UsersIcon}
          label={showWalkin ? 'Total scheduled (excl. walk-in)' : 'Total scheduled'}
          value={(showWalkin ? stats.total_scheduled_without_walkin : stats.total_scheduled).toLocaleString()}
        />
        <KpiTile
          tone="success"
          icon={UserCheck}
          label={showWalkin ? 'Arrived (excl. walk-in)' : 'Arrived'}
          value={(showWalkin ? stats.arrived_without_walkin : stats.arrived).toLocaleString()}
        />
        {showWalkin && (
          <KpiTile
            tone="warning"
            icon={Footprints}
            label="Walk-in customers"
            value={stats.walkin_customers.toLocaleString()}
          />
        )}
        <KpiTile
          tone="accent"
          icon={TrendingUp}
          label={showWalkin ? 'Arrival ratio (excl. walk-in)' : 'Arrival ratio'}
          value={`${(showWalkin ? stats.arrival_ratio_without_walkin : stats.arrival_ratio).toFixed(2)}%`}
        />
      </div>

      {showWalkin && (
        <Card className="px-4 py-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <DetailRow label="Total scheduled (raw)" value={stats.total_scheduled.toLocaleString()} />
            <DetailRow label="Arrived (raw)" value={stats.arrived.toLocaleString()} />
            <DetailRow
              label="Arrival ratio (raw)"
              value={`${stats.arrival_ratio.toFixed(2)}%`}
            />
          </div>
        </Card>
      )}
    </div>
  );
}

function KpiTile({
  tone,
  icon: Icon,
  label,
  value,
}: {
  tone: 'info' | 'success' | 'warning' | 'accent';
  icon: typeof UsersIcon;
  label: string;
  value: string;
}) {
  const accent =
    tone === 'success'
      ? 'border-l-success'
      : tone === 'warning'
        ? 'border-l-accent-amber'
        : tone === 'accent'
          ? 'border-l-accent-cyan'
          : 'border-l-accent-cyan';
  return (
    <Card className={cn('border-l-4 px-3 py-3', accent)}>
      <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
        <Icon className="size-3.5" /> {label}
      </div>
      <div className="mt-1 text-[20px] font-semibold tabular-nums text-fg">{value}</div>
    </Card>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2 border-b border-hairline pb-1.5 last:border-b-0 last:pb-0">
      <span className="text-[11.5px] font-medium text-fg-subtle">{label}</span>
      <span className="text-[13px] font-semibold tabular-nums text-fg">{value}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Filter UI components — same shape as the appointments and memberships pages.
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
  icon?: typeof UsersIcon;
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
  options: StaffArrivalFilters['locations'];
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
