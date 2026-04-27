import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import {
  Building2,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  List as ListIcon,
  Loader2,
  MessageCircle,
  MessageSquare,
  Pencil,
  PencilLine,
  Plus,
  Receipt,
  Search,
  Stethoscope,
  Tag,
  Trash2,
  UserCog,
  UserPlus,
  UserRound,
  X,
} from 'lucide-react';
import { ComboPicker, FilterPill } from '@/components/filters/filter-pill';
import { DateRangePicker, formatDateRangeLabel } from '@/components/filters/date-range-picker';
import { AddFilterMenu, type AddFilterItem } from '@/components/filters/add-filter-menu';
import { TextFilterEditor } from '@/components/filters/text-filter-editor';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import {
  consultationsApi,
  type Consultancy,
  type ConsultancyListFilters,
} from '@/lib/consultations-api';
import {
  useAllAppointmentStatuses,
  useDoctors,
  useLocations,
  useServiceCategories,
} from '@/lib/lookups';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { ConsultationScheduleDialog } from '@/components/consultations/consultation-schedule-dialog';
import { ConsultationStatusDialog } from '@/components/consultations/consultation-status-dialog';
import { ConsultationDetailDialog } from '@/components/consultations/consultation-detail-dialog';
import { ConsultationFormDialog } from '@/components/consultations/consultation-form-dialog';
import { ConsultationSmsLogsDialog } from '@/components/consultations/consultation-sms-logs-dialog';
import { ConsultationResourceCalendar } from '@/components/consultations/consultation-resource-calendar';
import { ConsultationStatsBar } from '@/components/consultations/consultation-stats-bar';
import { ConsultationWhatsappDialog } from '@/components/consultations/consultation-whatsapp-dialog';
import { ConsultationInvoiceDialog } from '@/components/consultations/consultation-invoice-dialog';
import { Link } from 'react-router';

/**
 * Consultations listing + actions — feature parity with the legacy
 * `/admin/consultancy` Bootstrap page.
 *
 * Wired to /api/consultancy/*:
 *   GET list (paginated) + statistics, create/update, schedule/status/
 *   delete row actions, detail view, invoice subsystem, WhatsApp prefill,
 *   xlsx export. Scheduled/non-scheduled filter toggle maps to the
 *   backend `scheduled=true|false` query parameter (the dedicated
 *   scheduled/list and non-scheduled/list endpoints return un-paginated
 *   data and are intentionally unused here — the filtered
 *   /api/consultancy index is the user-facing table).
 *
 * Header surfaces the stats strip and the New + Export actions; row
 * actions cover view/edit/invoice/whatsapp/sms-logs/delete. Status and
 * schedule remain inline-clickable on the badge / scheduled-at cell.
 */

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

type BadgeTone = React.ComponentProps<typeof Badge>['variant'];

/**
 * Shared status→badge-tone mapping. Kept in sync with the detail dialog.
 * Don't extract yet — two callers is not enough to warrant a module.
 */
function statusTone(name: string | undefined | null): BadgeTone {
  if (!name) return 'neutral';
  const n = name.toLowerCase();
  if (n.includes('cancel')) return 'danger';
  if (n.includes('no-show') || n.includes('no show') || n.includes('reschedule')) return 'warning';
  if (n.includes('convert') || n.includes('complete')) return 'success';
  if (n.includes('arriv')) return 'accent';
  if (n.includes('confirm') || n.includes('book')) return 'brand';
  return 'brand';
}

/** Advanced-filter keys surfaced behind the "+ Add filter" menu. */
type AdvancedFilterKey = 'created_at' | 'created_by' | 'updated_by' | 'rescheduled_by';

const ADVANCED_FILTERS: AddFilterItem<AdvancedFilterKey>[] = [
  { key: 'created_at', label: 'Created at', icon: CalendarPlus },
  { key: 'created_by', label: 'Created by', icon: UserPlus },
  { key: 'updated_by', label: 'Updated by', icon: UserCog },
  { key: 'rescheduled_by', label: 'Rescheduled by', icon: PencilLine },
];

export default function ConsultationsPage() {
  const qc = useQueryClient();

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [locationFilter, setLocationFilter] = useState<string>('');
  const [doctorFilter, setDoctorFilter] = useState<string>('');
  const [serviceFilter, setServiceFilter] = useState<string>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [createdFrom, setCreatedFrom] = useState('');
  const [createdTo, setCreatedTo] = useState('');
  const [createdByFilter, setCreatedByFilter] = useState<string>('');
  const [updatedByFilter, setUpdatedByFilter] = useState<string>('');
  const [rescheduledByFilter, setRescheduledByFilter] = useState<string>('');
  const [revealedAdvanced, setRevealedAdvanced] = useState<AdvancedFilterKey[]>([]);

  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);

  const [detailId, setDetailId] = useState<number | null>(null);
  const [scheduleTarget, setScheduleTarget] = useState<Consultancy | null>(null);
  const [statusTarget, setStatusTarget] = useState<Consultancy | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Consultancy | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [smsLogId, setSmsLogId] = useState<number | null>(null);
  const [invoiceId, setInvoiceId] = useState<number | null>(null);
  const [whatsappId, setWhatsappId] = useState<number | null>(null);
  const [exportLoading, setExportLoading] = useState(false);
  const [tab, setTab] = useState<'list' | 'calendar'>('list');
  const [createPrefill, setCreatePrefill] = useState<{
    location_id: number;
    doctor_id: number;
    scheduled_date: string;
    scheduled_time: string;
  } | undefined>(undefined);

  // Debounce search.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Reset page whenever filters change.
  useEffect(() => {
    setPage(1);
  }, [
    debouncedSearch,
    statusFilter,
    locationFilter,
    doctorFilter,
    serviceFilter,
    dateFrom,
    dateTo,
    createdFrom,
    createdTo,
    createdByFilter,
    updatedByFilter,
    rescheduledByFilter,
    perPage,
  ]);

  // When the user changes location, drop any doctor choice — the new
  // location may not offer the previously-picked doctor.
  useEffect(() => {
    setDoctorFilter('');
  }, [locationFilter]);

  const filters: ConsultancyListFilters = useMemo(() => {
    const f: ConsultancyListFilters = { page, per_page: perPage };
    // Treat the search box as a phone query — no name-search filter on
    // the backend today. Patient autocomplete is a follow-up.
    if (debouncedSearch) f.phone = debouncedSearch;
    if (statusFilter) f.appointment_status_id = statusFilter;
    if (locationFilter) f.location_id = locationFilter;
    if (doctorFilter) f.doctor_id = doctorFilter;
    if (serviceFilter) f.service_id = serviceFilter;
    if (dateFrom) f.scheduled_date_from = dateFrom;
    if (dateTo) f.scheduled_date_to = dateTo;
    if (createdFrom) f.created_date_from = createdFrom;
    if (createdTo) f.created_date_to = createdTo;
    if (createdByFilter) f.created_by = createdByFilter;
    if (updatedByFilter) f.updated_by = updatedByFilter;
    if (rescheduledByFilter) f.rescheduled_by = rescheduledByFilter;
    return f;
  }, [
    page,
    perPage,
    debouncedSearch,
    statusFilter,
    locationFilter,
    doctorFilter,
    serviceFilter,
    dateFrom,
    dateTo,
    createdFrom,
    createdTo,
    createdByFilter,
    updatedByFilter,
    rescheduledByFilter,
  ]);

  const list = useQuery({
    queryKey: ['consultations', 'list', filters],
    placeholderData: keepPreviousData,
    queryFn: () => consultationsApi.list(filters),
  });

  const statusOptions = useAllAppointmentStatuses();
  const locationOptions = useLocations();
  const doctorOptions = useDoctors(locationFilter ? Number(locationFilter) : undefined);
  const serviceOptions = useServiceCategories();

  const deleteMut = useMutation({
    mutationFn: (id: number) => consultationsApi.remove(id),
    onSuccess: () => {
      toast.success('Consultation deleted.');
      setDeleteTarget(null);
      qc.invalidateQueries({ queryKey: ['consultations'] });
      qc.invalidateQueries({ queryKey: ['calendar', 'scheduled'] });
    },
    onError: (err) => {
      const e = err as ApiError;
      toast.error(e.message || 'Could not delete consultation.');
    },
  });

  /** Stream the current filtered list as an .xlsx. We don't useMutation
   * here because the binary download is fire-and-forget — there's no
   * cache to invalidate and React Query's "data" channel doesn't fit a
   * void return. Just track a local loading flag for the spinner. */
  const handleExport = async () => {
    if (exportLoading) return;
    setExportLoading(true);
    try {
      // Strip pagination — the export should always cover the full
      // filtered set, not just the current visible page.
      const { page: _p, per_page: _pp, ...rest } = filters;
      await consultationsApi.exportXlsx(rest);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : (err as Error).message;
      toast.error(msg || 'Could not export consultations.');
    } finally {
      setExportLoading(false);
    }
  };


  const rows: Consultancy[] = list.data?.data ?? [];
  const total = list.data?.meta?.total ?? rows.length;
  const lastPage = list.data?.meta?.last_page ?? 1;
  const totalPages = Math.max(1, lastPage);

  const statusById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of statusOptions.data ?? []) map.set(String(s.id), s.name);
    return map;
  }, [statusOptions.data]);

  const hasFilters = !!(
    debouncedSearch ||
    statusFilter ||
    locationFilter ||
    doctorFilter ||
    serviceFilter ||
    dateFrom ||
    dateTo ||
    createdFrom ||
    createdTo ||
    createdByFilter ||
    updatedByFilter ||
    rescheduledByFilter
  );

  const clearFilters = () => {
    setSearchInput('');
    setStatusFilter('');
    setLocationFilter('');
    setDoctorFilter('');
    setServiceFilter('');
    setDateFrom('');
    setDateTo('');
    setCreatedFrom('');
    setCreatedTo('');
    setCreatedByFilter('');
    setUpdatedByFilter('');
    setRescheduledByFilter('');
    setRevealedAdvanced([]);
  };

  const locationLabel = locationOptions.data?.find((l) => String(l.id) === locationFilter)?.name;
  const doctorLabel = doctorOptions.data?.find((d) => String(d.id) === doctorFilter)?.name;
  const serviceLabel = serviceOptions.data?.find((s) => String(s.id) === serviceFilter)?.name;

  /** Keep revealed advanced filters in sync with their values — when a
   * user clears an advanced filter we also hide the pill so the shelf
   * doesn't end up dotted with empty pills. */
  const hideAdvanced = (key: AdvancedFilterKey) => {
    setRevealedAdvanced((prev) => prev.filter((k) => k !== key));
    if (key === 'created_at') {
      setCreatedFrom('');
      setCreatedTo('');
    }
    if (key === 'created_by') setCreatedByFilter('');
    if (key === 'updated_by') setUpdatedByFilter('');
    if (key === 'rescheduled_by') setRescheduledByFilter('');
  };

  return (
    <div className="mx-auto max-w-[1400px] space-y-4 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0">
          <div className="flex items-baseline gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight">Consultations</h1>
            {total > 0 && (
              <span className="rounded-full bg-surface px-2 py-0.5 text-[11.5px] font-medium text-fg-muted ring-1 ring-inset ring-hairline nums-tabular">
                {total.toLocaleString()}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[12.5px] text-fg-muted">
            Schedule and track consultations. Click Calendar to view the resource grid.
          </p>
        </div>
        {/* Right-side action cluster — Export + New live alongside the
            tab switcher. Tab switcher remains the visual anchor on the
            far right so the page's primary navigation stays predictable. */}
        <div className="ml-auto flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={handleExport}
            disabled={exportLoading}
            title="Download filtered list as .xlsx"
          >
            {exportLoading ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
            Export
          </Button>
          <Button
            size="sm"
            onClick={() => setAddOpen(true)}
            title="Create a new consultancy"
          >
            <Plus className="size-3.5" /> New consultancy
          </Button>
          <div className="inline-flex rounded-xl bg-elevated p-1 ring-1 ring-inset ring-hairline shadow-xs">
            <button
              type="button"
              onClick={() => setTab('list')}
              aria-pressed={tab === 'list'}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[13px] font-medium transition-all',
                tab === 'list'
                  ? 'bg-accent-cyan/10 text-accent-cyan-hover ring-1 ring-inset ring-accent-cyan/30 shadow-xs'
                  : 'text-fg-muted hover:text-fg hover:bg-surface',
              )}
            >
              <ListIcon className="size-4" />
              List
            </button>
            <button
              type="button"
              onClick={() => setTab('calendar')}
              aria-pressed={tab === 'calendar'}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[13px] font-medium transition-all',
                tab === 'calendar'
                  ? 'bg-accent-cyan/10 text-accent-cyan-hover ring-1 ring-inset ring-accent-cyan/30 shadow-xs'
                  : 'text-fg-muted hover:text-fg hover:bg-surface',
              )}
            >
              <CalendarRange className="size-4" />
              Calendar
            </button>
          </div>
        </div>
      </div>

      {/* Live counts strip — six tiles fed by /statistics/data, scoped
          to the same filters as the table so they always agree. */}
      {tab === 'list' && <ConsultationStatsBar filters={filters} />}

      {tab === 'calendar' && (
        <ConsultationResourceCalendar
          onOpenEvent={(id) => setDetailId(id)}
          onCreateInSlot={({ locationId, doctorId, date, time }) => {
            setCreatePrefill({
              location_id: locationId,
              doctor_id: doctorId,
              scheduled_date: date,
              scheduled_time: time,
            });
            setAddOpen(true);
          }}
        />
      )}

      {tab === 'list' && (
      <>
      <div className="flex flex-wrap items-center gap-1.5">
        <div className="relative min-w-[220px] flex-1 basis-[260px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by phone…"
            aria-label="Search consultations"
            className="h-9 w-full rounded-lg bg-elevated pl-9 pr-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          />
        </div>

        {/* Scheduled date — primary filter, directly alongside the search.
            Standalone scheduled_date_from / scheduled_date_to window. */}
        <FilterPill
          icon={CalendarDays}
          label="Scheduled date"
          value={formatDateRangeLabel(dateFrom, dateTo)}
          onClear={() => {
            setDateFrom('');
            setDateTo('');
          }}
          popoverWidth="w-[300px]"
          popover={
            <DateRangePicker
              from={dateFrom}
              to={dateTo}
              presets={['today', 'yesterday', 'last7days', 'thisweek', 'thismonth', 'lastmonth']}
              onChange={(from, to) => {
                setDateFrom(from);
                setDateTo(to);
              }}
            />
          }
        />

        <FilterPill
          icon={Tag}
          label="Status"
          value={statusFilter ? statusById.get(statusFilter) : undefined}
          onClear={() => setStatusFilter('')}
          popover={
            <ComboPicker
              title="Status"
              options={(statusOptions.data ?? []).map((s) => ({ id: String(s.id), name: s.name }))}
              value={statusFilter}
              onChange={setStatusFilter}
            />
          }
        />

        <FilterPill
          icon={Building2}
          label="Location"
          value={locationLabel}
          onClear={() => setLocationFilter('')}
          popover={
            <ComboPicker
              title="Location"
              options={(locationOptions.data ?? []).map((l) => ({ id: String(l.id), name: l.name }))}
              value={locationFilter}
              onChange={setLocationFilter}
            />
          }
        />

        <FilterPill
          icon={UserRound}
          label="Doctor"
          value={doctorLabel}
          onClear={() => setDoctorFilter('')}
          popover={
            locationFilter ? (
              <ComboPicker
                title="Doctor"
                options={(doctorOptions.data ?? []).map((d) => ({ id: String(d.id), name: d.name }))}
                value={doctorFilter}
                onChange={setDoctorFilter}
              />
            ) : (
              <div className="px-3 py-6 text-center text-[12.5px] text-fg-muted">
                Pick a location first to load doctors.
              </div>
            )
          }
        />

        <FilterPill
          icon={Stethoscope}
          label="Service"
          value={serviceLabel}
          onClear={() => setServiceFilter('')}
          popover={
            <ComboPicker
              title="Service category"
              options={(serviceOptions.data ?? []).map((s) => ({ id: String(s.id), name: s.name }))}
              value={serviceFilter}
              onChange={setServiceFilter}
            />
          }
        />

        {/* Advanced filters — revealed on demand from the "+ Add filter"
            menu. Date range uses the shared picker; the 3 user-ref
            filters use a plain text input (user id) for now since no
            /api/users dropdown endpoint exists yet. */}
        {revealedAdvanced.includes('created_at') && (
          <FilterPill
            icon={CalendarPlus}
            label="Created at"
            value={formatDateRangeLabel(createdFrom, createdTo)}
            onClear={() => {
              setCreatedFrom('');
              setCreatedTo('');
            }}
            removable
            onRemove={() => hideAdvanced('created_at')}
            popoverWidth="w-[300px]"
            popover={
              <DateRangePicker
                from={createdFrom}
                to={createdTo}
                presets={['today', 'yesterday', 'last7days', 'thisweek', 'thismonth', 'lastmonth']}
                onChange={(from, to) => {
                  setCreatedFrom(from);
                  setCreatedTo(to);
                }}
              />
            }
          />
        )}
        {revealedAdvanced.includes('created_by') && (
          <FilterPill
            icon={UserPlus}
            label="Created by"
            value={createdByFilter || undefined}
            onClear={() => setCreatedByFilter('')}
            removable
            onRemove={() => hideAdvanced('created_by')}
            popover={
              <TextFilterEditor
                title="Created by user ID"
                value={createdByFilter}
                onSubmit={setCreatedByFilter}
                placeholder="e.g. 54321"
                inputMode="numeric"
              />
            }
          />
        )}
        {revealedAdvanced.includes('updated_by') && (
          <FilterPill
            icon={UserCog}
            label="Updated by"
            value={updatedByFilter || undefined}
            onClear={() => setUpdatedByFilter('')}
            removable
            onRemove={() => hideAdvanced('updated_by')}
            popover={
              <TextFilterEditor
                title="Updated by user ID"
                value={updatedByFilter}
                onSubmit={setUpdatedByFilter}
                placeholder="e.g. 54321"
                inputMode="numeric"
              />
            }
          />
        )}
        {revealedAdvanced.includes('rescheduled_by') && (
          <FilterPill
            icon={PencilLine}
            label="Rescheduled by"
            value={rescheduledByFilter || undefined}
            onClear={() => setRescheduledByFilter('')}
            removable
            onRemove={() => hideAdvanced('rescheduled_by')}
            popover={
              <TextFilterEditor
                title="Rescheduled by user ID"
                value={rescheduledByFilter}
                onSubmit={setRescheduledByFilter}
                placeholder="e.g. 54321"
                inputMode="numeric"
              />
            }
          />
        )}

        <AddFilterMenu
          items={ADVANCED_FILTERS}
          revealed={revealedAdvanced}
          onAdd={(k) => setRevealedAdvanced((prev) => [...prev, k])}
        />

        {hasFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[12.5px] font-medium text-fg-muted transition-colors hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          >
            <X className="size-3.5" /> Clear
          </button>
        )}
      </div>

      <Card className="overflow-hidden">
        <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow className="border-b border-hairline bg-surface/40">
                <TableHead className="h-10 pl-4 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Patient</TableHead>
                <TableHead className="h-10 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Doctor</TableHead>
                <TableHead className="hidden h-10 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle lg:table-cell">Location</TableHead>
                <TableHead className="h-10 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Status</TableHead>
                <TableHead className="h-10 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Scheduled</TableHead>
                <TableHead className="hidden h-10 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle xl:table-cell">Created</TableHead>
                <TableHead className="h-10 w-[160px] pr-3 text-end" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.isLoading && Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-40" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell className="hidden py-2.5 lg:table-cell"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-28" /></TableCell>
                  <TableCell className="hidden py-2.5 xl:table-cell"><Skeleton className="h-4 w-20" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
              {!list.isLoading && rows.map((row) => {
                const statusName = row.appointment_status?.name?.toLowerCase() ?? '';
                const isTerminalStatus = statusName.includes('arriv') || statusName.includes('convert');
                const scheduleClickable = !isTerminalStatus;
                return (
                  <TableRow key={row.id} className="transition-colors hover:bg-surface/40">
                    <TableCell className="py-2.5 pl-4">
                      <div className="min-w-0">
                        {row.patient_id ? (
                          <Link
                            to={`/patients/${row.patient_id}`}
                            className="inline-block truncate text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan-hover hover:underline"
                          >
                            {row.patient?.name ?? row.name ?? '—'}
                          </Link>
                        ) : (
                          <div className="truncate text-[13px] font-medium text-fg">
                            {row.patient?.name ?? row.name ?? <span className="text-fg-subtle">—</span>}
                          </div>
                        )}
                        <div className="mt-0.5 flex items-center gap-2 text-[11.5px] text-fg-subtle">
                          {row.phone && <span className="nums-tabular">{row.phone}</span>}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="py-2.5 text-[13px] text-fg-muted">
                      {row.doctor?.name ?? '—'}
                    </TableCell>
                    <TableCell className="hidden py-2.5 text-[13px] text-fg-muted lg:table-cell">
                      {row.location?.name ?? '—'}
                    </TableCell>
                    <TableCell className="py-2.5">
                      {row.appointment_status?.name ? (
                        scheduleClickable ? (
                          <button
                            type="button"
                            onClick={() => setStatusTarget(row)}
                            title="Update status"
                            className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                          >
                            <Badge variant={statusTone(row.appointment_status.name)} dot>
                              {row.appointment_status.name}
                            </Badge>
                          </button>
                        ) : (
                          <Badge variant={statusTone(row.appointment_status.name)} dot>
                            {row.appointment_status.name}
                          </Badge>
                        )
                      ) : (
                        <span className="text-fg-subtle">—</span>
                      )}
                    </TableCell>
                    <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
                      {row.scheduled_at ? (
                        scheduleClickable ? (
                          <button
                            type="button"
                            onClick={() => setScheduleTarget(row)}
                            className="inline-flex items-center gap-1 rounded-md text-fg-muted transition-colors hover:text-accent-cyan-hover hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                            title="Reschedule"
                          >
                            <CalendarClock className="size-3 text-fg-subtle" />
                            {row.scheduled_at}
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1">
                            <CalendarClock className="size-3 text-fg-subtle" />
                            {row.scheduled_at}
                          </span>
                        )
                      ) : scheduleClickable ? (
                        <button
                          type="button"
                          onClick={() => setScheduleTarget(row)}
                          className="text-fg-subtle italic transition-colors hover:text-accent-cyan-hover hover:underline"
                        >
                          Not scheduled
                        </button>
                      ) : (
                        <span className="text-fg-subtle italic">Not scheduled</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden py-2.5 text-[12.5px] text-fg-subtle xl:table-cell">
                      {row.created_at ?? '—'}
                    </TableCell>
                    <TableCell className="py-2.5 pr-3 text-end">
                      <div className="flex items-center justify-end gap-0.5">
                        <RowIconAction icon={Eye} label="View" onClick={() => setDetailId(row.id)} />
                        <RowIconAction icon={Pencil} label="Edit" onClick={() => setEditId(row.id)} />
                        <RowIconAction icon={Receipt} label="Invoice" onClick={() => setInvoiceId(row.id)} />
                        <RowIconAction icon={MessageCircle} label="WhatsApp" onClick={() => setWhatsappId(row.id)} />
                        <RowIconAction icon={MessageSquare} label="SMS logs" onClick={() => setSmsLogId(row.id)} />
                        <RowIconAction icon={Trash2} label="Delete" destructive onClick={() => setDeleteTarget(row)} />
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        {/* Mobile */}
        <div className="divide-y divide-hairline/70 md:hidden">
          {list.isLoading && Array.from({ length: 4 }).map((_, i) => (
            <div key={`m-sk-${i}`} className="p-4"><Skeleton className="h-14 w-full" /></div>
          ))}
          {!list.isLoading && rows.map((row) => {
            const statusName = row.appointment_status?.name?.toLowerCase() ?? '';
            const scheduleClickable = !(statusName.includes('arriv') || statusName.includes('convert'));
            return (
              <div key={row.id} className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    {row.patient_id ? (
                      <Link
                        to={`/patients/${row.patient_id}`}
                        className="inline-block truncate text-[14px] font-medium text-fg transition-colors hover:text-accent-cyan-hover hover:underline"
                      >
                        {row.patient?.name ?? row.name ?? '—'}
                      </Link>
                    ) : (
                      <div className="truncate text-[14px] font-medium text-fg">
                        {row.patient?.name ?? row.name ?? '—'}
                      </div>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-fg-subtle">
                      {row.phone && <span className="nums-tabular">{row.phone}</span>}
                      {row.doctor?.name && <span>· {row.doctor.name}</span>}
                      {row.appointment_status?.name && (
                        scheduleClickable ? (
                          <button
                            type="button"
                            onClick={() => setStatusTarget(row)}
                            className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                          >
                            <Badge variant={statusTone(row.appointment_status.name)} dot>
                              {row.appointment_status.name}
                            </Badge>
                          </button>
                        ) : (
                          <Badge variant={statusTone(row.appointment_status.name)} dot>
                            {row.appointment_status.name}
                          </Badge>
                        )
                      )}
                    </div>
                    <div className="mt-0.5 text-[11.5px] text-fg-muted">
                      {row.scheduled_at
                        ? scheduleClickable ? (
                            <button
                              type="button"
                              onClick={() => setScheduleTarget(row)}
                              className="hover:text-accent-cyan-hover hover:underline"
                            >
                              {row.scheduled_at}
                            </button>
                          ) : (
                            <span>{row.scheduled_at}</span>
                          )
                        : 'Not scheduled'}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <RowIconAction icon={Eye} label="View" onClick={() => setDetailId(row.id)} />
                    <RowIconAction icon={Trash2} label="Delete" destructive onClick={() => setDeleteTarget(row)} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {!list.isLoading && rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <Stethoscope className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">
              {hasFilters ? 'No consultations match your filters' : 'No consultations yet'}
            </h3>
            <p className="mt-1 max-w-xs text-[12.5px] text-fg-muted">
              {hasFilters
                ? 'Try clearing filters or adjusting your search.'
                : 'Consultations are created from leads or directly for walk-ins.'}
            </p>
            {hasFilters && (
              <Button size="sm" variant="secondary" className="mt-4" onClick={clearFilters}>
                Clear filters
              </Button>
            )}
          </div>
        )}

        {list.error && (
          <div className="border-t border-hairline bg-danger-soft px-4 py-3 text-[12.5px] text-danger">
            Couldn’t load consultations: {(list.error as Error).message}
          </div>
        )}

        {rows.length > 0 && (
          <div className="flex flex-col items-center justify-between gap-3 border-t border-hairline bg-surface/30 px-4 py-3 sm:flex-row">
            <div className="flex items-center gap-2 text-[12.5px] text-fg-muted">
              <span>Rows</span>
              <Select
                value={String(perPage)}
                onChange={(e) => setPerPage(Number(e.target.value))}
                className="h-8 w-20"
              >
                {PAGE_SIZE_OPTIONS.map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </Select>
              <span className="ml-2 nums-tabular">
                {(page - 1) * perPage + 1}–{Math.min(page * perPage, total)} of {total.toLocaleString()}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <Button variant="secondary" size="sm" disabled={page <= 1 || list.isFetching} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                <ChevronLeft className="size-3.5" /> Prev
              </Button>
              <div className="px-2 text-[12.5px] text-fg-muted nums-tabular">
                Page <span className="font-medium text-fg">{page}</span> of {totalPages}
              </div>
              <Button variant="secondary" size="sm" disabled={page >= totalPages || list.isFetching} onClick={() => setPage((p) => p + 1)}>
                Next <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        )}
      </Card>
      </>
      )}

      <ConsultationFormDialog
        mode="create"
        open={addOpen}
        onOpenChange={(o) => {
          setAddOpen(o);
          if (!o) setCreatePrefill(undefined);
        }}
        prefill={createPrefill}
      />
      <ConsultationFormDialog
        mode="edit"
        consultancyId={editId ?? undefined}
        open={editId !== null}
        onOpenChange={(o) => !o && setEditId(null)}
      />

      <ConsultationDetailDialog
        id={detailId}
        onOpenChange={() => setDetailId(null)}
      />

      <ConsultationSmsLogsDialog id={smsLogId} onOpenChange={() => setSmsLogId(null)} />

      <ConsultationInvoiceDialog
        consultancyId={invoiceId}
        onOpenChange={(o) => !o && setInvoiceId(null)}
      />

      <ConsultationWhatsappDialog
        consultancyId={whatsappId}
        onOpenChange={(o) => !o && setWhatsappId(null)}
      />

      <ConsultationScheduleDialog
        target={scheduleTarget}
        onOpenChange={() => setScheduleTarget(null)}
      />

      <ConsultationStatusDialog
        target={statusTarget}
        onOpenChange={() => setStatusTarget(null)}
      />

      <Dialog open={deleteTarget !== null} onOpenChange={(o) => !o && !deleteMut.isPending && setDeleteTarget(null)}>
        <DialogContent className="max-w-md p-0 overflow-hidden">
          <DialogHero
            icon={Trash2}
            tone="danger"
            title="Delete consultation?"
            description={deleteTarget
              ? <>This will permanently remove the consultation for <span className="font-medium text-fg">{deleteTarget.patient?.name ?? deleteTarget.name ?? `#${deleteTarget.id}`}</span>.</>
              : undefined}
          />
          {deleteMut.error && (
            <div role="alert" className="mx-5 mt-3 rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              {(deleteMut.error as Error).message}
            </div>
          )}
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button variant="secondary" size="sm" onClick={() => setDeleteTarget(null)} disabled={deleteMut.isPending}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => deleteTarget && deleteMut.mutate(deleteTarget.id)}
              disabled={deleteMut.isPending}
            >
              {deleteMut.isPending && <Loader2 className="size-4 animate-spin" />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function RowIconAction({
  icon: Icon,
  label,
  onClick,
  destructive,
}: {
  icon: typeof Eye;
  label: string;
  onClick: () => void;
  destructive?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        'inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors',
        'hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
        destructive ? 'hover:text-danger' : 'hover:text-fg',
      )}
    >
      <Icon className="size-3.5" />
    </button>
  );
}
