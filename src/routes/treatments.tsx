import { Fragment, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import {
  Building2,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  List as ListIcon,
  Loader2,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  PencilLine,
  Receipt,
  Search,
  Star,
  Stethoscope,
  Tag,
  Trash2,
  UserCog,
  UserPlus,
  UserRound,
  X,
} from 'lucide-react';
import { ComboPicker, FilterPill } from '@/components/filters/filter-pill';
import { ServiceTreePicker } from '@/components/filters/service-tree-picker';
import { DateRangePicker, formatDateRangeLabel } from '@/components/filters/date-range-picker';
import { AddFilterMenu, type AddFilterItem } from '@/components/filters/add-filter-menu';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import {
  treatmentsApi,
  type Treatment,
  type TreatmentListFilters,
  type TreatmentSort,
  type TreatmentSortField,
} from '@/lib/treatments-api';
import {
  useAllAppointmentStatuses,
  useApplicationUsers,
  useDoctors,
  useLocations,
  useServiceTree,
} from '@/lib/lookups';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { initials } from '@/lib/format';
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
import { TreatmentScheduleDialog } from '@/components/treatments/treatment-schedule-dialog';
import { TreatmentStatusDialog } from '@/components/treatments/treatment-status-dialog';
import { TreatmentDetailDialog } from '@/components/treatments/treatment-detail-dialog';
import { TreatmentSmsLogsDialog } from '@/components/treatments/treatment-sms-logs-dialog';
import { TreatmentInvoiceDialog } from '@/components/treatments/treatment-invoice-dialog';
import { TreatmentResourceCalendar } from '@/components/treatments/treatment-resource-calendar';
import { TreatmentFormDialog } from '@/components/treatments/treatment-form-dialog';
import { TreatmentFeedbackDialog } from '@/components/treatments/treatment-feedback-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Link } from 'react-router';

/**
 * Treatments listing + actions — feature parity with the legacy
 * `/admin/treatment` Bootstrap page.
 *
 * Wired to /api/treatment/*:
 *   GET list (paginated) + statistics, create/update, schedule/status/
 *   delete row actions, detail view, invoice subsystem, "copy WhatsApp
 *   message" inline action, xlsx export. Scheduled/non-scheduled
 *   filter toggle maps to the
 *   backend `scheduled=true|false` query parameter (the dedicated
 *   scheduled/list and non-scheduled/list endpoints return un-paginated
 *   data and are intentionally unused here — the filtered
 *   /api/treatment index is the user-facing table).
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

export default function TreatmentsPage() {
  const qc = useQueryClient();

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [locationFilter, setLocationFilter] = useState<string>('');
  const [doctorFilter, setDoctorFilter] = useState<string>('');
  // Service filter is a tree pick — null = no filter, otherwise either
  // a parent id (server expands to children via `service_parent_id`) or
  // a child id (exact match via `service_id`).
  const [serviceFilter, setServiceFilter] = useState<{ kind: 'parent' | 'child'; id: number } | null>(null);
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
  // Default mirrors the backend's fallback (`appointments.created_at DESC`)
  // so an unsorted server matches the initial UI indicator.
  const [sort, setSort] = useState<TreatmentSort>({ field: 'created_at', sort: 'desc' });

  const [detailId, setDetailId] = useState<number | null>(null);
  const [scheduleTarget, setScheduleTarget] = useState<Treatment | null>(null);
  const [statusTarget, setStatusTarget] = useState<Treatment | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Treatment | null>(null);
  const [smsLogId, setSmsLogId] = useState<number | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  /** Slot-click prefill from the calendar; passed to the form dialog
   * so the "create" view opens with the right doctor/date/time set. */
  const [createPrefill, setCreatePrefill] = useState<{
    location_id: number;
    doctor_id: number;
    scheduled_date: string;
    scheduled_time: string;
  } | undefined>(undefined);
  const [invoiceId, setInvoiceId] = useState<number | null>(null);
  /** Holds the row whose feedback dialog is open. Only ever set for
   * arrived treatments — the menu item that triggers it is hidden
   * otherwise. */
  const [feedbackTarget, setFeedbackTarget] = useState<Treatment | null>(null);
  /** Tracks which row's "Copy message" action is in flight so we can
   * disable / show a spinner only on that button — not on every row's
   * copy icon at once. Null when no copy is pending. */
  const [copyingId, setCopyingId] = useState<number | null>(null);

  /**
   * Mirror of the legacy `copyWhatsAppMessage()` from
   * /admin/treatment: fetch the templated WhatsApp message for this
   * treatment and write it to the clipboard so the operator can
   * paste it into WhatsApp Web / app themselves.
   *
   * Why inline (not a dialog): the message is a one-off copy — opening
   * a modal just to expose a "Copy" button doubles the click count.
   */
  const handleCopyWhatsappMessage = async (id: number) => {
    if (copyingId !== null) return;
    setCopyingId(id);
    try {
      const data = await treatmentsApi.whatsappData(id);
      if (!data?.message) {
        toast.error('No WhatsApp message available for this treatment.');
        return;
      }
      try {
        await navigator.clipboard.writeText(data.message);
        toast.success('WhatsApp message copied to clipboard.');
      } catch {
        toast.error('Could not copy to clipboard.');
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : (err as Error).message;
      toast.error(msg || 'Could not load WhatsApp message.');
    } finally {
      setCopyingId(null);
    }
  };
  const [exportLoading, setExportLoading] = useState(false);
  const [tab, setTab] = useState<'list' | 'calendar'>('list');
  /** Expanded row ids — the leading chevron toggles a small inline
   * audit panel for that row. */
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  const toggleExpanded = (id: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Debounce search.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Reset page whenever filters or sort change — otherwise a sort flip
  // can land the user on a page that no longer exists in the new order.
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
    sort.field,
    sort.sort,
  ]);

  // When the user changes location, drop any doctor choice — the new
  // location may not offer the previously-picked doctor.
  useEffect(() => {
    setDoctorFilter('');
  }, [locationFilter]);

  const filters: TreatmentListFilters = useMemo(() => {
    const f: TreatmentListFilters = { page, per_page: perPage, sort };
    // Unified `q` search — same engine the Patients / Plans / Consultations
    // datatables use (PatientSearchService::applyPatientFilter classifies
    // and routes to id / phone_normalized / FT name).
    if (debouncedSearch) f.q = debouncedSearch;
    if (statusFilter) f.appointment_status_id = statusFilter;
    if (locationFilter) f.location_id = locationFilter;
    if (doctorFilter) f.doctor_id = doctorFilter;
    if (serviceFilter?.kind === 'child') f.service_id = serviceFilter.id;
    else if (serviceFilter?.kind === 'parent') f.service_parent_id = serviceFilter.id;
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
    sort,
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

  /**
   * Click handler for the sortable column headers.
   *
   * - First click on a new column: switch to it ascending.
   * - Click on the active column: flip direction.
   *
   * No "clear sort" affordance — the backend always sorts something
   * (defaults to created_at DESC), so a tri-state UI would just be lying.
   */
  const toggleSort = (field: TreatmentSortField) => {
    setSort((prev) =>
      prev.field === field
        ? { field, sort: prev.sort === 'asc' ? 'desc' : 'asc' }
        : { field, sort: 'asc' },
    );
  };

  const list = useQuery({
    queryKey: ['treatments', 'list', filters],
    placeholderData: keepPreviousData,
    queryFn: () => treatmentsApi.list(filters),
  });

  const statusOptions = useAllAppointmentStatuses();
  const applicationUserOptions = useApplicationUsers();
  const locationOptions = useLocations();
  const doctorOptions = useDoctors(locationFilter ? Number(locationFilter) : undefined);
  const serviceOptions = useServiceTree();

  const deleteMut = useMutation({
    mutationFn: (id: number) => treatmentsApi.remove(id),
    onSuccess: () => {
      toast.success('Treatment deleted.');
      setDeleteTarget(null);
      qc.invalidateQueries({ queryKey: ['treatments'] });
      qc.invalidateQueries({ queryKey: ['calendar', 'scheduled-treatments'] });
    },
    onError: (err) => {
      const e = err as ApiError;
      toast.error(e.message || 'Could not delete treatment.');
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
      await treatmentsApi.exportXlsx(rest);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : (err as Error).message;
      toast.error(msg || 'Could not export treatments.');
    } finally {
      setExportLoading(false);
    }
  };


  const rows: Treatment[] = list.data?.data ?? [];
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
    setServiceFilter(null);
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
  // Resolve a friendly pill label from the current selection. Parent
  // selections show the parent name; child selections show "Parent · Child"
  // so the operator can see both levels at a glance.
  const serviceLabel = useMemo(() => {
    if (!serviceFilter || !serviceOptions.data) return undefined;
    if (serviceFilter.kind === 'parent') {
      return serviceOptions.data.find((p) => p.id === serviceFilter.id)?.name;
    }
    for (const p of serviceOptions.data) {
      const child = p.children.find((c) => c.id === serviceFilter.id);
      if (child) return `${p.name} · ${child.name}`;
    }
    return undefined;
  }, [serviceFilter, serviceOptions.data]);
  const userNameById = (id: string) =>
    applicationUserOptions.data?.find((u) => String(u.id) === id)?.name;
  const createdByLabel = createdByFilter ? userNameById(createdByFilter) : undefined;
  const updatedByLabel = updatedByFilter ? userNameById(updatedByFilter) : undefined;
  const rescheduledByLabel = rescheduledByFilter ? userNameById(rescheduledByFilter) : undefined;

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
            <h1 className="text-2xl font-semibold tracking-tight">Treatments</h1>
            {total > 0 && (
              <span className="rounded-full bg-surface px-2 py-0.5 text-[11.5px] font-medium text-fg-muted ring-1 ring-inset ring-hairline nums-tabular">
                {total.toLocaleString()}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[12.5px] text-fg-muted">
            Schedule and track treatments. Click Calendar to view the resource grid.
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

      {tab === 'calendar' && (
        <TreatmentResourceCalendar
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
            aria-label="Search treatments"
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
          onClear={() => setServiceFilter(null)}
          popover={
            <ServiceTreePicker
              title="Service"
              options={serviceOptions.data}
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
            value={createdByLabel}
            onClear={() => setCreatedByFilter('')}
            removable
            onRemove={() => hideAdvanced('created_by')}
            popover={
              <ComboPicker
                title="Created by"
                options={(applicationUserOptions.data ?? []).map((u) => ({ id: String(u.id), name: u.name }))}
                value={createdByFilter}
                onChange={setCreatedByFilter}
              />
            }
          />
        )}
        {revealedAdvanced.includes('updated_by') && (
          <FilterPill
            icon={UserCog}
            label="Updated by"
            value={updatedByLabel}
            onClear={() => setUpdatedByFilter('')}
            removable
            onRemove={() => hideAdvanced('updated_by')}
            popover={
              <ComboPicker
                title="Updated by"
                options={(applicationUserOptions.data ?? []).map((u) => ({ id: String(u.id), name: u.name }))}
                value={updatedByFilter}
                onChange={setUpdatedByFilter}
              />
            }
          />
        )}
        {revealedAdvanced.includes('rescheduled_by') && (
          <FilterPill
            icon={PencilLine}
            label="Rescheduled by"
            value={rescheduledByLabel}
            onClear={() => setRescheduledByFilter('')}
            removable
            onRemove={() => hideAdvanced('rescheduled_by')}
            popover={
              <ComboPicker
                title="Rescheduled by"
                options={(applicationUserOptions.data ?? []).map((u) => ({ id: String(u.id), name: u.name }))}
                value={rescheduledByFilter}
                onChange={setRescheduledByFilter}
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
              <TableRow className="border-b border-hairline">
                <TableHead className="h-10 w-[32px] pl-3 pr-1" aria-label="Toggle audit info" />
                <TableHead className="h-10 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                  <SortHeader label="Patient" field="name" sort={sort} onToggle={toggleSort} />
                </TableHead>
                <TableHead className="h-10 w-[150px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                  <SortHeader label="Doctor" field="doctor_id" sort={sort} onToggle={toggleSort} />
                </TableHead>
                <TableHead className="hidden h-10 w-[150px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle lg:table-cell">
                  <SortHeader label="Location" field="location_id" sort={sort} onToggle={toggleSort} />
                </TableHead>
                <TableHead className="hidden h-10 w-[160px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle md:table-cell">
                  <SortHeader label="Service" field="service_id" sort={sort} onToggle={toggleSort} />
                </TableHead>
                <TableHead className="h-10 w-[110px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                  <SortHeader label="Status" field="appointment_status_id" sort={sort} onToggle={toggleSort} />
                </TableHead>
                <TableHead className="h-10 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                  <SortHeader label="Scheduled" field="scheduled_date" sort={sort} onToggle={toggleSort} />
                </TableHead>
                <TableHead className="hidden h-10 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle xl:table-cell">
                  <SortHeader label="Created" field="created_at" sort={sort} onToggle={toggleSort} />
                </TableHead>
                <TableHead className="h-10 w-[160px] pr-3 text-end" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.isLoading && Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-3 pr-1" />
                  <TableCell className="py-2.5">
                    <div className="flex items-center gap-3">
                      <Skeleton className="size-8 rounded-full" />
                      <Skeleton className="h-4 w-40" />
                    </div>
                  </TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell className="hidden py-2.5 lg:table-cell"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell className="hidden py-2.5 md:table-cell"><Skeleton className="h-4 w-28" /></TableCell>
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
                const isExpanded = expanded.has(row.id);
                return (
                  <Fragment key={row.id}>
                  <TableRow className="transition-colors hover:bg-surface/40">
                    <TableCell className="py-2.5 pl-3 pr-1 align-middle">
                      <button
                        type="button"
                        onClick={() => toggleExpanded(row.id)}
                        aria-expanded={isExpanded}
                        aria-label={isExpanded ? 'Hide audit info' : 'Show audit info'}
                        title={isExpanded ? 'Hide audit info' : 'Show audit info'}
                        className={cn(
                          'inline-flex size-5 items-center justify-center rounded text-fg-subtle transition-all',
                          'hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
                          isExpanded && 'bg-surface text-fg',
                        )}
                      >
                        <ChevronDown
                          className={cn(
                            'size-3 transition-transform duration-150',
                            isExpanded ? 'rotate-0' : '-rotate-90',
                          )}
                        />
                      </button>
                    </TableCell>
                    <TableCell className="py-2.5">
                      <div className="flex items-center gap-3">
                        {/* Gradient initials chip — same primitive the
                            leads table uses, kept on the treatment
                            row so the two surfaces look like one
                            family. Falls back to a single placeholder
                            character when the row has no patient name. */}
                        <Avatar className="size-8 shrink-0">
                          <AvatarFallback>
                            {initials(row.patient?.name ?? row.name ?? '')}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          {row.patient_id ? (
                            <Link
                              to={`/patients/${row.patient_id}`}
                              className="block truncate text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan-hover hover:underline"
                            >
                              {row.patient?.name ?? row.name ?? '—'}
                            </Link>
                          ) : (
                            <div className="truncate text-[13px] font-medium text-fg">
                              {row.patient?.name ?? row.name ?? <span className="text-fg-subtle">—</span>}
                            </div>
                          )}
                          {row.phone && (
                            <div className="mt-0.5 truncate text-[11.5px] text-fg-subtle nums-tabular">
                              {row.phone}
                            </div>
                          )}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="max-w-[150px] py-2.5 text-[13px] text-fg-muted">
                      <div className="truncate" title={row.doctor?.name ?? undefined}>
                        {row.doctor?.name ?? '—'}
                      </div>
                    </TableCell>
                    <TableCell className="hidden max-w-[150px] py-2.5 text-[13px] text-fg-muted lg:table-cell">
                      <div className="truncate" title={row.location?.name ?? undefined}>
                        {row.location?.name ?? '—'}
                      </div>
                    </TableCell>
                    <TableCell className="hidden max-w-[160px] py-2.5 text-[13px] text-fg-muted md:table-cell">
                      <div className="truncate" title={row.service?.name ?? undefined}>
                        {row.service?.name ?? '—'}
                      </div>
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
                    <TableCell className="whitespace-nowrap py-2.5 text-[12.5px]">
                      {row.scheduled_at ? (
                        scheduleClickable ? (
                          <button
                            type="button"
                            onClick={() => setScheduleTarget(row)}
                            // Cyan default state signals interactivity;
                            // hover deepens to the cyan-hover token.
                            // Read-only (terminal status) rows fall back
                            // to plain muted text below.
                            //
                            // `whitespace-nowrap` on the date keeps
                            // "Apr 25, 2026 at 12:30 PM" on a single
                            // line so it never wraps mid-string. The
                            // shrink-0 icon stays glued to the text so
                            // clickable + read-only rows align on the
                            // same x-axis regardless of variant.
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-md text-accent-cyan-hover transition-colors hover:text-accent-cyan hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                            title="Reschedule"
                          >
                            <CalendarClock className="size-3 shrink-0" />
                            <span>{row.scheduled_at}</span>
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 whitespace-nowrap text-fg-muted">
                            <CalendarClock className="size-3 shrink-0 text-fg-subtle" />
                            <span>{row.scheduled_at}</span>
                          </span>
                        )
                      ) : scheduleClickable ? (
                        <button
                          type="button"
                          onClick={() => setScheduleTarget(row)}
                          className="italic text-accent-cyan-hover transition-colors hover:text-accent-cyan hover:underline"
                        >
                          Not scheduled
                        </button>
                      ) : (
                        <span className="text-fg-subtle italic">Not scheduled</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden whitespace-nowrap py-2.5 text-[12.5px] text-fg-subtle xl:table-cell">
                      {row.created_at ?? '—'}
                    </TableCell>
                    <TableCell className="py-2.5 pr-3 text-end">
                      <div className="flex items-center justify-end gap-0.5">
                        <RowIconAction icon={Receipt} label="Invoice" onClick={() => setInvoiceId(row.id)} />
                        <RowIconAction icon={MessageSquare} label="SMS logs" onClick={() => setSmsLogId(row.id)} />
                        <RowIconAction
                          icon={copyingId === row.id ? Loader2 : Copy}
                          label="Copy WhatsApp message"
                          spinning={copyingId === row.id}
                          onClick={() => handleCopyWhatsappMessage(row.id)}
                        />
                        <RowOverflowMenu
                          onView={() => setDetailId(row.id)}
                          onEdit={() => setEditId(row.id)}
                          onDelete={() => setDeleteTarget(row)}
                          // Feedback is only meaningful once the
                          // treatment has happened (status === arrived).
                          // The mobile mirror below uses the same gate.
                          onFeedback={
                            statusName.includes('arriv')
                              ? () => setFeedbackTarget(row)
                              : undefined
                          }
                        />
                      </div>
                    </TableCell>
                  </TableRow>
                  {isExpanded && (
                    <TableRow className="border-b border-hairline bg-surface/30">
                      {/* Indent under the chevron, then a tight inline
                          card so the panel reads as scoped to the row
                          above rather than its own top-level item. */}
                      <TableCell />
                      <TableCell colSpan={8} className="py-2 pr-3">
                        <div className="inline-flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md bg-elevated px-3 py-1.5 ring-1 ring-inset ring-hairline">
                          <AuditChip label="Created by" name={row.created_by?.name} />
                          <AuditChip label="Updated by" name={row.updated_by?.name} />
                          <AuditChip label="Rescheduled by" name={row.rescheduled_by?.name} />
                        </div>
                      </TableCell>
                    </TableRow>
                  )}
                  </Fragment>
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
                <div className="flex items-start justify-between gap-3">
                  <Avatar className="size-9 shrink-0">
                    <AvatarFallback>
                      {initials(row.patient?.name ?? row.name ?? '')}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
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
                    <div className="mt-0.5 text-[11.5px]">
                      {row.scheduled_at
                        ? scheduleClickable ? (
                            <button
                              type="button"
                              onClick={() => setScheduleTarget(row)}
                              className="text-accent-cyan-hover hover:text-accent-cyan hover:underline"
                            >
                              {row.scheduled_at}
                            </button>
                          ) : (
                            <span className="text-fg-muted">{row.scheduled_at}</span>
                          )
                        : <span className="text-fg-muted">Not scheduled</span>}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <RowIconAction icon={Receipt} label="Invoice" onClick={() => setInvoiceId(row.id)} />
                    <RowIconAction
                      icon={copyingId === row.id ? Loader2 : Copy}
                      label="Copy WhatsApp message"
                      spinning={copyingId === row.id}
                      onClick={() => handleCopyWhatsappMessage(row.id)}
                    />
                    <RowOverflowMenu
                      onView={() => setDetailId(row.id)}
                      onEdit={() => setEditId(row.id)}
                      onDelete={() => setDeleteTarget(row)}
                      onSmsLogs={() => setSmsLogId(row.id)}
                      onFeedback={
                        statusName.includes('arriv')
                          ? () => setFeedbackTarget(row)
                          : undefined
                      }
                    />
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
              {hasFilters ? 'No treatments match your filters' : 'No treatments yet'}
            </h3>
            <p className="mt-1 max-w-xs text-[12.5px] text-fg-muted">
              {hasFilters
                ? 'Try clearing filters or adjusting your search.'
                : 'Treatments are created from leads or directly for walk-ins.'}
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
            Couldn’t load treatments: {(list.error as Error).message}
          </div>
        )}

        {rows.length > 0 && (
          <div className="flex flex-col items-center justify-between gap-3 border-t border-hairline px-4 py-3 sm:flex-row">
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

      <TreatmentFormDialog
        mode="create"
        open={addOpen}
        onOpenChange={(o) => {
          setAddOpen(o);
          if (!o) setCreatePrefill(undefined);
        }}
        prefill={createPrefill}
      />
      <TreatmentFormDialog
        mode="edit"
        treatmentId={editId ?? undefined}
        open={editId !== null}
        onOpenChange={(o) => !o && setEditId(null)}
      />

      <TreatmentDetailDialog
        id={detailId}
        onOpenChange={() => setDetailId(null)}
      />

      <TreatmentSmsLogsDialog id={smsLogId} onOpenChange={() => setSmsLogId(null)} />

      <TreatmentInvoiceDialog
        treatmentId={invoiceId}
        onOpenChange={(o) => !o && setInvoiceId(null)}
      />

      <TreatmentFeedbackDialog
        target={feedbackTarget}
        onOpenChange={(o) => !o && setFeedbackTarget(null)}
      />


      <TreatmentScheduleDialog
        target={scheduleTarget}
        onOpenChange={() => setScheduleTarget(null)}
      />

      <TreatmentStatusDialog
        target={statusTarget}
        onOpenChange={() => setStatusTarget(null)}
      />

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(o) => {
          if (o || deleteMut.isPending) return;
          // Wipe any error from the previous attempt so it doesn't bleed
          // into the next treatment the operator picks. Without this
          // the mutation state survives the close → next-open cycle and
          // the dialog reopens already showing a stale red banner.
          deleteMut.reset();
          setDeleteTarget(null);
        }}
      >
        <DialogContent className="max-w-md p-0 overflow-hidden">
          <DialogHero
            icon={Trash2}
            tone="danger"
            title="Delete treatment?"
            description={deleteTarget
              ? <>This will permanently remove the treatment for <span className="font-medium text-fg">{deleteTarget.patient?.name ?? deleteTarget.name ?? `#${deleteTarget.id}`}</span>.</>
              : undefined}
          />
          {deleteMut.error && (
            <div role="alert" className="mx-5 mt-3 rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              {(deleteMut.error as Error).message}
            </div>
          )}
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                deleteMut.reset();
                setDeleteTarget(null);
              }}
              disabled={deleteMut.isPending}
            >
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

/**
 * Clickable column header with a tri-state arrow indicator: neutral
 * up-down for inactive columns, solid up/down arrow for the active one.
 *
 * The button is keyboard-accessible (real `<button>`, not a div) and
 * carries `aria-sort` so AT users hear "ascending" / "descending" /
 * "none" without us having to roll a separate live region.
 */
function SortHeader({
  label,
  field,
  sort,
  onToggle,
}: {
  label: string;
  field: TreatmentSortField;
  sort: TreatmentSort;
  onToggle: (field: TreatmentSortField) => void;
}) {
  const active = sort.field === field;
  const Icon = !active ? ArrowUpDown : sort.sort === 'asc' ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => onToggle(field)}
      aria-sort={active ? (sort.sort === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 -mx-1.5 transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
        active ? 'text-accent-cyan-hover' : 'hover:text-fg',
      )}
    >
      {label}
      <Icon className={cn('size-3', active ? 'opacity-100' : 'opacity-40')} />
    </button>
  );
}

/**
 * "Three dots" overflow menu for the secondary row actions.
 *
 * Inline icons cover the high-frequency, single-tap actions (Invoice,
 * SMS, WhatsApp). Lower-frequency actions — open the detail drawer,
 * edit the record, delete — live behind a `MoreHorizontal` trigger so
 * the row stays visually quiet without losing capability.
 *
 * On the mobile card layout we also push SMS into the menu since there
 * isn't horizontal room for it; pass `onSmsLogs` from that callsite.
 * The destructive Delete item gets the dropdown's red styling so it
 * reads as dangerous before the operator commits.
 */
function RowOverflowMenu({
  onView,
  onEdit,
  onDelete,
  onSmsLogs,
  onFeedback,
}: {
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onSmsLogs?: () => void;
  /** Pass only when the row is in an "arrived" state — the menu item
   * for adding feedback is conditionally rendered on truthy. */
  onFeedback?: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="More actions"
          title="More actions"
          className={cn(
            'inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors',
            'hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
            'data-[state=open]:bg-surface data-[state=open]:text-fg',
          )}
        >
          <MoreHorizontal className="size-3.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[9rem]">
        <DropdownMenuItem onSelect={onView}>
          <Eye className="size-3.5" /> View
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onEdit}>
          <Pencil className="size-3.5" /> Edit
        </DropdownMenuItem>
        {onSmsLogs && (
          <DropdownMenuItem onSelect={onSmsLogs}>
            <MessageSquare className="size-3.5" /> SMS logs
          </DropdownMenuItem>
        )}
        {onFeedback && (
          <DropdownMenuItem onSelect={onFeedback}>
            <Star className="size-3.5" /> Add feedback
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem destructive onSelect={onDelete}>
          <Trash2 className="size-3.5" /> Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Compact inline label/value pill rendered inside the chevron-expand
 * panel. Designed to read as `Created by  Super Admin` on one line so
 * three of them fit in a single horizontal strip without dominating
 * the row above.
 */
function AuditChip({ label, name }: { label: string; name: string | undefined | null }) {
  return (
    <div className="inline-flex items-center gap-1.5 text-[11.5px]">
      <span className="font-medium uppercase tracking-wide text-fg-subtle">{label}</span>
      <span className="text-fg">{name ?? <span className="text-fg-subtle">—</span>}</span>
    </div>
  );
}

function RowIconAction({
  icon: Icon,
  label,
  onClick,
  destructive,
  spinning,
}: {
  icon: typeof Eye;
  label: string;
  onClick: () => void;
  destructive?: boolean;
  /** Adds the spin animation + disables the button. Used by the
   * "Copy message" action while the WhatsApp data is in flight. */
  spinning?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={spinning}
      className={cn(
        'inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors',
        'hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
        destructive ? 'hover:text-danger' : 'hover:text-fg',
        spinning && 'cursor-progress text-fg',
      )}
    >
      <Icon className={cn('size-3.5', spinning && 'animate-spin')} />
    </button>
  );
}
