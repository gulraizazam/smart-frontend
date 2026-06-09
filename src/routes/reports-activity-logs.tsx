import { useCentreFilterState } from '@/lib/use-centre-filter-state';
import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Activity as ActivityIcon,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { ApiError, downloadBlob } from '@/lib/api';
import {
  type ActivityLogFilters,
  type ActivityLogRow,
  buildActivityLogsExportBody,
  buildDateRange,
  fetchActivityLogs,
  fetchActivityLogsFilters,
} from '@/lib/reports/activity-logs-api';
import { cn } from '@/lib/cn';
import { toLocalISO } from '@/lib/date';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { DescriptionWithTag } from '@/components/ui/activity-tag-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBox } from '@/components/ui/error-box';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';

type Preset = 'today' | 'yesterday' | 'last7' | 'last30' | 'thismonth' | 'lastmonth' | 'custom';

// Resolve preset dates against the user's LOCAL clock. toISOString() would
// emit the date in UTC — and since `today` is set to local midnight, that
// always rolled back a day for users east of GMT (e.g. PKT, UTC+5), so the
// "Today" filter fetched yesterday's rows. toLocalISO() reads the local
// Y/M/D components, never converting.
const isoDate = toLocalISO;

export function rangeForPreset(p: Preset): { from: string; to: string } {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  switch (p) {
    case 'today':
      return { from: isoDate(today), to: isoDate(today) };
    case 'yesterday': {
      const y = new Date(today);
      y.setDate(y.getDate() - 1);
      return { from: isoDate(y), to: isoDate(y) };
    }
    case 'last7': {
      const from = new Date(today);
      from.setDate(from.getDate() - 6);
      return { from: isoDate(from), to: isoDate(today) };
    }
    case 'last30': {
      const from = new Date(today);
      from.setDate(from.getDate() - 29);
      return { from: isoDate(from), to: isoDate(today) };
    }
    case 'thismonth': {
      const from = new Date(today.getFullYear(), today.getMonth(), 1);
      return { from: isoDate(from), to: isoDate(today) };
    }
    case 'lastmonth': {
      const from = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      const to = new Date(today.getFullYear(), today.getMonth(), 0);
      return { from: isoDate(from), to: isoDate(to) };
    }
    default:
      return { from: isoDate(today), to: isoDate(today) };
  }
}

function detectPreset(from: string, to: string): Preset {
  for (const p of ['today', 'yesterday', 'last7', 'last30', 'thismonth', 'lastmonth'] as Preset[]) {
    const r = rangeForPreset(p);
    if (r.from === from && r.to === to) return p;
  }
  return 'custom';
}

const DEFAULT_PRESET: Preset = 'last7';

export default function ActivityLogsReportPage() {
  const { has } = usePermissions();
  const canView = has('activity_logs_manage');

  const initial = useMemo(() => rangeForPreset(DEFAULT_PRESET), []);
  const [dateFrom, setDateFrom] = useState(initial.from);
  const [dateTo, setDateTo] = useState(initial.to);
  const { centreIds, setCentreIds } = useCentreFilterState();
  const [actorId, setActorId] = useState<string>('');
  const [eventTag, setEventTag] = useState<string>('');
  const [search, setSearch] = useState('');

  const filters = useQuery({
    queryKey: ['reports', 'activity-logs', 'filters'] as const,
    queryFn: ({ signal }) => fetchActivityLogsFilters(signal),
    enabled: canView,
  });

  type ReportOverride = {
    location_id: number[];
    user_id: string;
    tags: string[];
    search: string;
    date_range: string;
    cursor: string | null;
  };

  const buildPayload = (overrides?: Partial<ReportOverride>) => {
    const o = overrides ?? {};
    return {
      location_id: o.location_id !== undefined ? o.location_id : centreIds,
      user_id: o.user_id !== undefined ? o.user_id : actorId,
      tags: o.tags !== undefined ? o.tags : eventTag ? [eventTag] : [],
      search: o.search !== undefined ? o.search : search,
      date_range: o.date_range !== undefined ? o.date_range : buildDateRange(dateFrom, dateTo),
      cursor: o.cursor !== undefined ? o.cursor : null,
    };
  };

  const [rows, setRows] = useState<ActivityLogRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [total, setTotal] = useState<number | null>(null);

  const report = useMutation({
    mutationFn: (overrides?: Partial<ReportOverride>) => fetchActivityLogs(buildPayload(overrides)),
    onSuccess: (res, vars) => {
      const isLoadMore = vars?.cursor != null;
      setRows((prev) => (isLoadMore ? [...prev, ...res.rows] : res.rows));
      setNextCursor(res.next_cursor);
      if (!isLoadMore) setTotal(res.total ?? null);
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not load activity logs'),
  });

  useEffect(() => {
    if (canView) report.mutate(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canView]);

  const activePreset = detectPreset(dateFrom, dateTo);

  const applyPreset = (p: Preset) => {
    if (p === 'custom') return;
    const r = rangeForPreset(p);
    setDateFrom(r.from);
    setDateTo(r.to);
    report.mutate({
      date_range: buildDateRange(r.from, r.to),
      cursor: null,
    });
  };

  const clearFilters = () => {
    const def = rangeForPreset(DEFAULT_PRESET);
    setDateFrom(def.from);
    setDateTo(def.to);
    setCentreIds([]);
    setActorId('');
    setEventTag('');
    setSearch('');
    report.mutate({
      location_id: [],
      user_id: '',
      tags: [],
      search: '',
      date_range: buildDateRange(def.from, def.to),
      cursor: null,
    });
  };

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Activity Logs</h1>
          <p className="mt-2 text-13 text-fg-muted">You don't have permission to view this report.</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <Card className="overflow-hidden">
        <header className="border-b border-hairline px-5 py-3.5">
          <h1 className="text-18 font-semibold tracking-tight text-fg">Activity Logs</h1>
        </header>

        <Card className="m-4 px-4 py-3.5">
          {/* Preset row + Export */}
          <div className="flex flex-wrap items-center gap-2">
            <PresetPill label="Today" active={activePreset === 'today'} onClick={() => applyPreset('today')} />
            <PresetPill label="Yesterday" active={activePreset === 'yesterday'} onClick={() => applyPreset('yesterday')} />
            <PresetPill label="Last 7 days" active={activePreset === 'last7'} onClick={() => applyPreset('last7')} />
            <PresetPill label="Last 30 days" active={activePreset === 'last30'} onClick={() => applyPreset('last30')} />
            <PresetPill label="This month" active={activePreset === 'thismonth'} onClick={() => applyPreset('thismonth')} />
            <PresetPill label="Last month" active={activePreset === 'lastmonth'} onClick={() => applyPreset('lastmonth')} />
            <CustomRangePill
              from={dateFrom}
              to={dateTo}
              active={activePreset === 'custom'}
              onChange={(from, to) => {
                setDateFrom(from);
                setDateTo(to);
                report.mutate({
                  date_range: buildDateRange(from, to),
                  cursor: null,
                });
              }}
            />
            <div className="ml-auto flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() =>
                  downloadBlob(
                    'POST',
                    '/api/reports/activity-logs/export',
                    buildActivityLogsExportBody({ ...buildPayload({ cursor: null }), format: 'pdf' }),
                  ).catch((e) => toast.error((e as ApiError).message || 'Could not export PDF'))
                }
              >
                <FileText className="size-3.5" /> Export PDF
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() =>
                  downloadBlob(
                    'POST',
                    '/api/reports/activity-logs/export',
                    buildActivityLogsExportBody({ ...buildPayload({ cursor: null }), format: 'excel' }),
                  ).catch((e) => toast.error((e as ApiError).message || 'Could not export Excel'))
                }
              >
                <FileSpreadsheet className="size-3.5" /> Export Excel
              </Button>
            </div>
          </div>

          {/* Labeled fields */}
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <FieldGroup label="SEARCH" className="min-w-[260px] flex-1">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') report.mutate({ cursor: null });
                  }}
                  placeholder="Patient name, plan #, description…"
                  className="h-9 w-full rounded-md bg-elevated pl-8 pr-2 text-12p5 text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                />
              </div>
            </FieldGroup>

            <FieldGroup label="EVENT TYPE" className="w-[180px]">
              <PlainSelect
                value={eventTag}
                onChange={setEventTag}
                placeholder="All events"
                options={(filters.data?.tags ?? []).map((t) => ({ value: t.id, label: t.name }))}
                loading={filters.isLoading}
              />
            </FieldGroup>

            <FieldGroup label="CENTRE" className="w-[200px]">
              <CentresField
                options={filters.data?.locations ?? []}
                value={centreIds}
                onChange={setCentreIds}
                loading={filters.isLoading}
              />
            </FieldGroup>

            <FieldGroup label="ACTOR" className="w-[200px]">
              <PlainSelect
                value={actorId}
                onChange={setActorId}
                placeholder="All"
                options={(filters.data?.users ?? []).map((u) => ({ value: String(u.id), label: u.name }))}
                loading={filters.isLoading}
              />
            </FieldGroup>

            <button
              type="button"
              onClick={() => report.mutate({ cursor: null })}
              disabled={report.isPending || filters.isLoading}
              className="inline-flex h-9 w-9 items-center justify-center rounded-md bg-accent-cyan text-white shadow-xs transition-colors hover:bg-accent-cyan/90 disabled:opacity-60"
              aria-label="Apply filters"
            >
              {report.isPending ? <Spinner /> : <Search className="size-4" />}
            </button>
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex h-9 w-9 items-center justify-center rounded-md bg-surface text-fg-muted shadow-xs ring-1 ring-inset ring-hairline transition-colors hover:bg-elevated hover:text-fg"
              aria-label="Reset filters"
            >
              <RotateCcw className="size-4" />
            </button>
          </div>

          {/* Active filter chips + total */}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {activeChips({
              centreIds,
              centres: filters.data?.locations ?? [],
              actorId,
              actors: filters.data?.users ?? [],
              eventTag,
              tags: filters.data?.tags ?? [],
              search,
              onClearCentre: () => {
                setCentreIds([]);
                report.mutate({ location_id: [], cursor: null });
              },
              onClearActor: () => {
                setActorId('');
                report.mutate({ user_id: '', cursor: null });
              },
              onClearEvent: () => {
                setEventTag('');
                report.mutate({ tags: [], cursor: null });
              },
              onClearSearch: () => {
                setSearch('');
                report.mutate({ search: '', cursor: null });
              },
            })}
            <span className="ml-auto text-12 text-fg-subtle">
              Total:{' '}
              <strong className="font-semibold text-fg">
                {total != null ? total.toLocaleString() : rows.length.toLocaleString()}
              </strong>{' '}
              records
            </span>
          </div>
        </Card>
      </Card>

      {filters.error && (
        <ErrorBox>Couldn't load filters: {(filters.error as Error).message}</ErrorBox>
      )}

      <Result
        rows={rows}
        nextCursor={nextCursor}
        isPending={report.isPending}
        onLoadMore={() => nextCursor && report.mutate({ cursor: nextCursor })}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------

function activeChips({
  centreIds,
  centres,
  actorId,
  actors,
  eventTag,
  tags,
  search,
  onClearCentre,
  onClearActor,
  onClearEvent,
  onClearSearch,
}: {
  centreIds: number[];
  centres: ActivityLogFilters['locations'];
  actorId: string;
  actors: ActivityLogFilters['users'];
  eventTag: string;
  tags: ActivityLogFilters['tags'];
  search: string;
  onClearCentre: () => void;
  onClearActor: () => void;
  onClearEvent: () => void;
  onClearSearch: () => void;
}) {
  const chips: React.ReactElement[] = [];
  // Always show "Centre: All Centres" chip when none selected, mirroring the
  // reference design where the active scope is always visible.
  const centreLabel =
    centreIds.length === 0
      ? 'All Centres'
      : centreIds.length === 1
        ? centres.find((c) => c.id === centreIds[0])?.name ?? `${centreIds.length} centre`
        : `${centreIds.length} centres`;
  chips.push(<Chip key="centre" label="Centre" value={centreLabel} onClear={onClearCentre} />);

  if (actorId) {
    const name = actors.find((u) => String(u.id) === actorId)?.name ?? 'Selected actor';
    chips.push(<Chip key="actor" label="Actor" value={name} onClear={onClearActor} />);
  }
  if (eventTag) {
    const name = tags.find((t) => t.id === eventTag)?.name ?? eventTag;
    chips.push(<Chip key="event" label="Event" value={name} onClear={onClearEvent} />);
  }
  if (search.trim()) {
    chips.push(<Chip key="search" label="Search" value={`"${search.trim()}"`} onClear={onClearSearch} />);
  }
  return chips;
}

function Chip({
  label,
  value,
  onClear,
}: {
  label: string;
  value: string;
  onClear: () => void;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-surface px-2.5 py-1 text-11p5 text-fg-muted ring-1 ring-inset ring-hairline">
      <span className="font-medium text-fg-subtle">{label}:</span>
      <span className="text-fg">{value}</span>
      <button
        type="button"
        onClick={onClear}
        className="ml-0.5 inline-flex size-3.5 items-center justify-center rounded-full text-fg-subtle hover:bg-hairline hover:text-fg"
        aria-label={`Clear ${label}`}
      >
        <X className="size-3" />
      </button>
    </span>
  );
}

function FieldGroup({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <span className="text-11 font-semibold uppercase tracking-wide text-fg-subtle">{label}</span>
      {children}
    </div>
  );
}

function PresetPill({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex h-8 items-center rounded-full px-3.5 text-12 font-medium transition-colors',
        active
          ? 'bg-accent-cyan text-white shadow-sm'
          : 'bg-surface text-fg-muted ring-1 ring-inset ring-hairline hover:bg-elevated hover:text-fg',
      )}
    >
      {label}
    </button>
  );
}

function CustomRangePill({
  from,
  to,
  active,
  onChange,
}: {
  from: string;
  to: string;
  active: boolean;
  onChange: (from: string, to: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draftFrom, setDraftFrom] = useState(from);
  const [draftTo, setDraftTo] = useState(to);
  useEffect(() => {
    setDraftFrom(from);
    setDraftTo(to);
  }, [from, to]);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'inline-flex h-8 items-center gap-1 rounded-full px-3.5 text-12 font-medium transition-colors',
            active
              ? 'bg-accent-cyan text-white shadow-sm'
              : 'bg-surface text-fg-muted ring-1 ring-inset ring-hairline hover:bg-elevated hover:text-fg',
          )}
        >
          {active ? `${from} → ${to}` : 'Custom…'}
        </button>
      </PopoverTrigger>
      <PopoverContent inline className="w-[280px] p-3">
        <div className="space-y-2">
          <label className="block text-11 font-semibold uppercase tracking-wide text-fg-subtle">From</label>
          <input
            type="date"
            value={draftFrom}
            onChange={(e) => setDraftFrom(e.target.value)}
            className="h-8 w-full rounded-md bg-elevated px-2 text-12p5 text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none"
          />
          <label className="block pt-1 text-11 font-semibold uppercase tracking-wide text-fg-subtle">To</label>
          <input
            type="date"
            value={draftTo}
            onChange={(e) => setDraftTo(e.target.value)}
            className="h-8 w-full rounded-md bg-elevated px-2 text-12p5 text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none"
          />
          <div className="flex justify-end gap-1.5 pt-2">
            <Button size="sm" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              size="sm"
              onClick={() => {
                onChange(draftFrom, draftTo);
                setOpen(false);
              }}
              disabled={!draftFrom || !draftTo || draftFrom > draftTo}
            >
              Apply
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function PlainSelect({
  value,
  onChange,
  placeholder,
  options,
  loading,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  options: { value: string; label: string }[];
  loading: boolean;
}) {
  return (
    <div className="relative">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={loading}
        className="h-9 w-full appearance-none rounded-md bg-elevated px-2.5 pr-7 text-12p5 text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50 disabled:opacity-50"
      >
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
    </div>
  );
}

function CentresField({
  options,
  value,
  onChange,
  loading,
}: {
  options: ActivityLogFilters['locations'];
  value: number[];
  onChange: (next: number[]) => void;
  loading: boolean;
}) {
  const [open, setOpen] = useState(false);
  const allSelected = value.length === 0;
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
          className="inline-flex h-9 w-full items-center gap-1 rounded-md bg-elevated px-2.5 text-12p5 shadow-xs ring-1 ring-inset ring-hairline transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50 disabled:opacity-50"
        >
          {!allSelected ? (
            <span className="flex items-center gap-1 truncate rounded-full bg-surface px-2 py-0.5 text-11p5 text-fg ring-1 ring-inset ring-hairline">
              <X className="size-3" />
              {value.length === 1
                ? options.find((o) => o.id === value[0])?.name ?? '1 centre'
                : `${value.length} centres`}
            </span>
          ) : (
            <span className="flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-11p5 text-fg ring-1 ring-inset ring-hairline">
              <X className="size-3" />
              All Centres
            </span>
          )}
          <ChevronDown className="ml-auto size-3.5 text-fg-subtle" />
        </button>
      </PopoverTrigger>
      <PopoverContent inline className="w-[260px] p-0">
        <div className="border-b border-hairline px-3 py-2 text-11 font-semibold uppercase tracking-wide text-fg-subtle">
          Centres
        </div>
        <div className="max-h-[280px] overflow-y-auto py-1">
          <button
            type="button"
            onClick={() => onChange([])}
            className={cn(
              'flex w-full items-center gap-2 px-3 py-1.5 text-12p5 hover:bg-surface',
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
                className="flex w-full items-center gap-2 px-3 py-1.5 text-12p5 hover:bg-surface"
              >
                <input type="checkbox" readOnly checked={checked} className="size-3.5" />
                <span className="truncate text-fg">{o.name}</span>
              </button>
            );
          })}
          {options.length === 0 && (
            <p className="px-3 py-3 text-center text-12 text-fg-subtle">No centres available.</p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function Result({
  rows,
  nextCursor,
  isPending,
  onLoadMore,
}: {
  rows: ActivityLogRow[];
  nextCursor: string | null;
  isPending: boolean;
  onLoadMore: () => void;
}) {
  if (isPending && rows.length === 0) {
    return (
      <Card className="space-y-3 px-4 py-6">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-32 w-full" />
      </Card>
    );
  }

  return (
    <Card className="overflow-hidden">
      <header className="flex items-center justify-between border-b border-hairline px-4 py-3">
        <h2 className="flex items-center gap-2 text-14 font-semibold text-fg">
          <ActivityIcon className="size-4 text-accent-cyan" /> Activity feed
          <span className="text-11p5 font-normal text-fg-subtle">
            {rows.length} {rows.length === 1 ? 'entry' : 'entries'}
          </span>
        </h2>
      </header>

      {rows.length === 0 ? (
        <p className="py-12 text-center text-13 text-fg-muted">No activity for these filters.</p>
      ) : (
        <ol className="divide-y divide-hairline">
          {rows.map((row, i) => (
            <li key={`${row.created_at ?? 'r'}-${i}`} className="flex gap-3 px-4 py-2.5">
              <div className="w-[150px] shrink-0 text-11p5 tabular-nums text-fg-subtle">
                {row.time_formatted ?? row.time_short ?? '—'}
              </div>
              <div className="w-[140px] shrink-0">
                {row.type ? (
                  <Badge variant="neutral" className="text-11">
                    {row.type}
                  </Badge>
                ) : (
                  <span className="text-11 text-fg-subtle">—</span>
                )}
              </div>
              <div className="min-w-0 flex-1 text-12p5 text-fg">
                <DescriptionWithTag text={row.description ?? ''} />
              </div>
            </li>
          ))}
        </ol>
      )}

      {nextCursor && (
        <div className="border-t border-hairline px-4 py-3 text-center">
          <Button size="sm" variant="secondary" onClick={onLoadMore} disabled={isPending}>
            {isPending && <Spinner />} Load more
          </Button>
        </div>
      )}
    </Card>
  );
}

// `DescriptionWithTag` and the tag→variant map live in
// `src/components/ui/activity-tag-badge.tsx` so the per-consultation
// timeline panel can reuse the same renderer without duplication.
