import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import {
  Building2,
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  Download,
  Eye,
  List as ListIcon,
  Loader2,
  MessageSquare,
  PencilLine,
  Receipt,
  SlidersHorizontal,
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
import { DateRangePicker, formatDateRangeLabel } from '@/components/filters/date-range-picker';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ListPageHeader } from '@/components/ui/list-page-header';
import { ListSearchInput } from '@/components/ui/list-search-input';
import { RowIconAction } from '@/components/ui/row-icon-action';
import { ErrorBox } from '@/components/ui/error-box';
import { DataTablePagination } from '@/components/ui/data-table-pagination';
import { SortHeader } from '@/components/ui/sort-header';
import { PresetChip } from '@/components/ui/preset-chip';
import { PatientCell } from '@/components/ui/patient-cell';
import { DateTimeCell } from '@/components/ui/date-time-cell';
import { FilterPanelSection } from '@/components/ui/filter-panel-section';
import { PhoneLink } from '@/components/ui/phone-link';
import { todayISO, toLocalISO } from '@/lib/date';
import { ApiError } from '@/lib/api';
import { usePermissions } from '@/lib/permissions';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import { useDebouncedValue } from '@/lib/use-debounced-value';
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
  useLocations,
} from '@/lib/lookups';
import { useDoctorsWithFDM } from '@/lib/orders-api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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
import { Link, useSearchParams } from 'react-router';

/**
 * Treatments listing — feature parity with the legacy `/admin/treatment`
 * Bootstrap page.
 *
 * Wired to /api/treatment/*: paginated list, create/update, schedule,
 * status update, delete, detail view, invoice subsystem, xlsx export.
 *
 * Visual + structural twin of `src/routes/consultations.tsx` — both
 * share the same shell primitives (`ListPageHeader`, `ListSearchInput`,
 * `SortHeader`, `PatientCell`, `DateTimeCell`, `PresetChip`,
 * `FilterPanelSection`, `DataTablePagination`, `ErrorBox`,
 * `RowIconAction`) so the two pages read as one family.
 */

type BadgeTone = React.ComponentProps<typeof Badge>['variant'];

/** Status→badge-tone mapping. Same shape as the consultations page. */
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

export default function TreatmentsPage() {
  const qc = useQueryClient();
  const { has } = usePermissions();

  // Permission flags mirror the backend `treatments.*` catalog —
  // revoking any of these hides the matching affordance after a
  // hard-refresh; the server still enforces every gate.
  const canView = has('treatments.list.view');
  const canDetail = has('treatments.detail.view');
  const canCreate = has('treatments.create');
  const canEdit = has('treatments.edit');
  const canDelete = has('treatments.delete');
  const canUpdateStatus = has('treatments.update_status');
  const canReschedule = has('treatments.reschedule');
  const canExport = has('treatments.export');
  const canViewSmsLogs = has('treatments.view_sms_logs');
  const canInvoiceView = has('treatments.invoice.view');
  const canInvoiceCreate = has('treatments.invoice.create');
  // Feedback uses the dedicated feedbacks module perms — kept separate.
  const canFeedback = has('feedbacks_create');
  // Mark the variable as referenced so TS doesn't warn during the
  // staged rewrite — the gate is applied below where needed.
  void canView;

  // Launch intent from the patient card's "New treatment" button:
  //   /treatments?view=calendar&location_id=49&patient_phone=03001234567
  // Captured once on mount; the params are then stripped from the URL so
  // a manual tab/location switch (or a refresh) doesn't keep re-applying
  // them. The captured values live on in component state. Mirrors the
  // identical flow on the Consultations page.
  const [searchParams, setSearchParams] = useSearchParams();
  const [launch] = useState(() => ({
    view: searchParams.get('view'),
    locationId: Number(searchParams.get('location_id')) || undefined,
    phone: searchParams.get('patient_phone') ?? '',
  }));
  useEffect(() => {
    if (!launch.view && !launch.locationId && !launch.phone) return;
    const next = new URLSearchParams(searchParams);
    next.delete('view');
    next.delete('location_id');
    next.delete('patient_phone');
    setSearchParams(next, { replace: true });
    // Capture-once: intentionally empty deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput.trim(), 300);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [locationFilter, setLocationFilter] = useState<string>('');
  const [doctorFilter, setDoctorFilter] = useState<string>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [createdFrom, setCreatedFrom] = useState('');
  const [createdTo, setCreatedTo] = useState('');
  const [createdByFilter, setCreatedByFilter] = useState<string>('');
  const [updatedByFilter, setUpdatedByFilter] = useState<string>('');
  const [rescheduledByFilter, setRescheduledByFilter] = useState<string>('');
  /** "More filters" disclosure — hides Location, Doctor, and the audit
   * filters (Created at/by, Updated by, Rescheduled by) behind a single
   * button so the default shelf stays at three primary controls. */
  const [moreOpen, setMoreOpen] = useState(false);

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
    /** Carried from the patient card's "New treatment" launch so a
     *  slot click opens the form with the patient already resolved
     *  (the form's phone lead-lookup fills name/id from this). */
    phone?: string;
  } | undefined>(undefined);
  const [invoiceId, setInvoiceId] = useState<number | null>(null);
  /** Holds the row whose feedback dialog is open. Only ever set for
   * arrived treatments — the menu item that triggers it is hidden
   * otherwise. */
  const [feedbackTarget, setFeedbackTarget] = useState<Treatment | null>(null);
  const [exportLoading, setExportLoading] = useState(false);
  const [tab, setTab] = useState<'list' | 'calendar'>(
    launch.view === 'calendar' ? 'calendar' : 'list',
  );

  /**
   * Tab switch that refreshes the destination view's data. Without this,
   * creating a treatment on the calendar and switching to the list
   * shows the cached list (still fresh under the global 30s staleTime)
   * even though the new row exists server-side. Invalidating on switch
   * forces a refetch as the destination mounts.
   */
  const switchTab = (next: 'list' | 'calendar') => {
    if (next === tab) return;
    setTab(next);
    if (next === 'list') {
      qc.invalidateQueries({ queryKey: ['treatments', 'list'] });
    } else {
      qc.invalidateQueries({
        queryKey: ['calendar', 'scheduled-treatments'],
        refetchType: 'all',
      });
    }
  };

  // Reset page whenever filters or sort change — otherwise a sort flip
  // can land the user on a page that no longer exists in the new order.
  useEffect(() => {
    setPage(1);
  }, [
    debouncedSearch,
    statusFilter,
    locationFilter,
    doctorFilter,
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
  // Doctor filter is independent of the location filter — operators
  // commonly want to filter by a specific doctor across all centres
  // (e.g. "all of Dr X's bookings this month"). Use the global
  // `/api/get-doctors` list rather than the location-scoped picker
  // so the popover loads even before any centre is selected.
  const doctorsRaw = useDoctorsWithFDM();
  const doctorOptions = useMemo(() => {
    const raw = doctorsRaw.data?.users;
    if (!raw) return [] as Array<{ id: number; name: string }>;
    if (Array.isArray(raw)) {
      return raw
        .map((u) => ({ id: Number(u.id), name: String(u.name ?? '') }))
        .filter((u) => Number.isFinite(u.id) && u.name);
    }
    return Object.entries(raw)
      .map(([id, name]) => ({
        id: Number(id),
        name: typeof name === 'string' ? name : String((name as { name?: unknown })?.name ?? ''),
      }))
      .filter((u) => Number.isFinite(u.id) && u.name);
  }, [doctorsRaw.data]);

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
    setDateFrom('');
    setDateTo('');
    setCreatedFrom('');
    setCreatedTo('');
    setCreatedByFilter('');
    setUpdatedByFilter('');
    setRescheduledByFilter('');
  };

  const locationLabel = locationOptions.data?.find((l) => String(l.id) === locationFilter)?.name;
  const doctorLabel = doctorOptions.find((d) => String(d.id) === doctorFilter)?.name;
  const userNameById = (id: string) =>
    applicationUserOptions.data?.find((u) => String(u.id) === id)?.name;
  const createdByLabel = createdByFilter ? userNameById(createdByFilter) : undefined;
  const updatedByLabel = updatedByFilter ? userNameById(updatedByFilter) : undefined;
  const rescheduledByLabel = rescheduledByFilter ? userNameById(rescheduledByFilter) : undefined;

  /** Number of secondary (Location/Doctor/audit) filters currently
   * applied — drives the badge on the "More filters" disclosure so the
   * collapsed shelf still telegraphs how much narrowing is happening. */
  const moreActiveCount = useMemo(() => {
    let n = 0;
    if (locationFilter) n++;
    if (doctorFilter) n++;
    if (createdFrom || createdTo) n++;
    if (createdByFilter) n++;
    if (updatedByFilter) n++;
    if (rescheduledByFilter) n++;
    return n;
  }, [locationFilter, doctorFilter, createdFrom, createdTo, createdByFilter, updatedByFilter, rescheduledByFilter]);

  /* ───────── Quick-filter presets ─────────
     Presets are pure derived state — toggling "Today" / "This month"
     simply sets the scheduled date range; if the operator picks a
     different date afterwards the chip auto-deactivates. "Cancelled"
     resolves by name match against the loaded status catalog so a
     renamed status in the backend doesn't silently break the chip. */
  const today = useMemo(() => todayISO(), []);
  const monthStart = useMemo(() => {
    const d = new Date();
    d.setDate(1);
    return toLocalISO(d);
  }, []);
  const presetToday = dateFrom === today && dateTo === today;
  const presetThisMonth = dateFrom === monthStart && dateTo === today;

  const cancelledId = useMemo(() => {
    const found = (statusOptions.data ?? []).find((s) =>
      s.name.toLowerCase().includes('cancel'),
    );
    return found ? String(found.id) : '';
  }, [statusOptions.data]);
  const presetCancelled = !!cancelledId && statusFilter === cancelledId;

  const togglePresetToday = () => {
    if (presetToday) {
      setDateFrom('');
      setDateTo('');
    } else {
      setDateFrom(today);
      setDateTo(today);
    }
  };
  const togglePresetThisMonth = () => {
    if (presetThisMonth) {
      setDateFrom('');
      setDateTo('');
    } else {
      setDateFrom(monthStart);
      setDateTo(today);
    }
  };
  const togglePresetCancelled = () => setStatusFilter(presetCancelled ? '' : cancelledId);

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader
        title="Treatments"
        total={total}
        actions={
          <>
            {canExport && (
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
            )}
            {/* Tab switcher sized to h-8 so the header row matches the
                size="sm" buttons used elsewhere — keeps the title and
                search-row vertical rhythm identical to other list pages
                (Plans, Vouchers, etc.). */}
            <div className="inline-flex h-8 items-center rounded-xl bg-elevated p-0.5 ring-1 ring-inset ring-hairline shadow-xs">
              <button
                type="button"
                onClick={() => switchTab('list')}
                aria-pressed={tab === 'list'}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition-all',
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
                onClick={() => switchTab('calendar')}
                aria-pressed={tab === 'calendar'}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition-all',
                  tab === 'calendar'
                    ? 'bg-accent-cyan/10 text-accent-cyan-hover ring-1 ring-inset ring-accent-cyan/30 shadow-xs'
                    : 'text-fg-muted hover:text-fg hover:bg-surface',
                )}
              >
                <CalendarRange className="size-4" />
                Calendar
              </button>
            </div>
          </>
        }
      />

      {tab === 'calendar' && (
        <TreatmentResourceCalendar
          initialLocationId={launch.locationId}
          onOpenEvent={(id) => setDetailId(id)}
          // Slot-click opens the create dialog — gate on the create perm
          // so users without it can browse the calendar read-only. The
          // backend store endpoint still rejects too.
          onCreateInSlot={
            canCreate
              ? ({ locationId, doctorId, date, time }) => {
                  setCreatePrefill({
                    location_id: locationId,
                    doctor_id: doctorId,
                    scheduled_date: date,
                    scheduled_time: time,
                    // Carried from a patient-card launch so the form
                    // resolves that patient via its phone lead-lookup.
                    phone: launch.phone || undefined,
                  });
                  setAddOpen(true);
                }
              : undefined
          }
          canReschedule={canReschedule}
        />
      )}

      {tab === 'list' && (
      <>
      <div className="flex flex-wrap items-center gap-1.5">
        <ListSearchInput
          value={searchInput}
          onChange={setSearchInput}
          placeholder="Search by name, phone, or client ID (C-…)"
          ariaLabel="Search treatments"
        />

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
              // Show every status — filtering is read-only, so the
              // automation-managed flags (Arrived/Converted/Un-Scheduled)
              // belong here even though the manual status-update
              // dialog rejects them. Operators routinely want to
              // pull "all arrived treatments this month" etc.
              options={(statusOptions.data ?? []).map((s) => ({ id: String(s.id), name: s.name }))}
              value={statusFilter}
              onChange={setStatusFilter}
            />
          }
        />

        {/* "More filters" disclosure — collapses Location, Doctor, and
            the audit filters (Created at/by, Updated by, Rescheduled by)
            into a single popover so the default shelf stays at three
            primary controls. The badge surfaces how many secondary
            filters are currently narrowing the list, so operators can
            tell from the collapsed state whether anything's active. */}
        <Popover open={moreOpen} onOpenChange={setMoreOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium ring-1 ring-inset transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
                moreActiveCount > 0
                  ? 'bg-accent-cyan/10 ring-accent-cyan/30 text-fg'
                  : 'bg-elevated ring-hairline text-fg-muted hover:text-fg',
              )}
            >
              <SlidersHorizontal className={cn('size-3.5', moreActiveCount > 0 ? 'text-accent-cyan-hover' : 'text-fg-subtle')} />
              <span>More filters</span>
              {moreActiveCount > 0 && (
                <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent-cyan/20 px-1 text-[10px] font-semibold text-accent-cyan-hover nums-tabular">
                  {moreActiveCount}
                </span>
              )}
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-[300px] p-3">
            <div className="space-y-3">
              <FilterPanelSection title="Place">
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
                    <ComboPicker
                      title="Doctor"
                      options={doctorOptions.map((d) => ({ id: String(d.id), name: d.name }))}
                      value={doctorFilter}
                      onChange={setDoctorFilter}
                    />
                  }
                />
              </FilterPanelSection>

              <FilterPanelSection title="Audit">
                <FilterPill
                  icon={CalendarPlus}
                  label="Created at"
                  value={formatDateRangeLabel(createdFrom, createdTo)}
                  onClear={() => {
                    setCreatedFrom('');
                    setCreatedTo('');
                  }}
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
                <FilterPill
                  icon={UserPlus}
                  label="Created by"
                  value={createdByLabel}
                  onClear={() => setCreatedByFilter('')}
                  popover={
                    <ComboPicker
                      title="Created by"
                      options={(applicationUserOptions.data ?? []).map((u) => ({ id: String(u.id), name: u.name }))}
                      value={createdByFilter}
                      onChange={setCreatedByFilter}
                    />
                  }
                />
                <FilterPill
                  icon={UserCog}
                  label="Updated by"
                  value={updatedByLabel}
                  onClear={() => setUpdatedByFilter('')}
                  popover={
                    <ComboPicker
                      title="Updated by"
                      options={(applicationUserOptions.data ?? []).map((u) => ({ id: String(u.id), name: u.name }))}
                      value={updatedByFilter}
                      onChange={setUpdatedByFilter}
                    />
                  }
                />
                <FilterPill
                  icon={PencilLine}
                  label="Rescheduled by"
                  value={rescheduledByLabel}
                  onClear={() => setRescheduledByFilter('')}
                  popover={
                    <ComboPicker
                      title="Rescheduled by"
                      options={(applicationUserOptions.data ?? []).map((u) => ({ id: String(u.id), name: u.name }))}
                      value={rescheduledByFilter}
                      onChange={setRescheduledByFilter}
                    />
                  }
                />
              </FilterPanelSection>
            </div>
          </PopoverContent>
        </Popover>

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

      {/* Quick-filter preset chips — saved scans operators would otherwise
          rebuild manually. Toggling a chip flips the underlying filter;
          if the operator changes the date or status manually, the chip
          auto-deactivates because it's pure derived state. */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-fg-subtle">
          Quick filters
        </span>
        <PresetChip
          label="Today"
          active={presetToday}
          onToggle={togglePresetToday}
          tone="slate"
          title="Treatments scheduled for today"
        />
        <PresetChip
          label="This month"
          active={presetThisMonth}
          onToggle={togglePresetThisMonth}
          tone="amber"
          title="Treatments scheduled this calendar month"
        />
        {cancelledId && (
          <PresetChip
            label="Cancelled"
            active={presetCancelled}
            onToggle={togglePresetCancelled}
            tone="rose"
            title="Treatments the patient or staff cancelled"
          />
        )}
      </div>

      <Card className="overflow-hidden">
        <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow className="border-b border-hairline">
                <TableHead className="min-w-[280px] pl-4 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                  <SortHeader label="Patient" field="name" sort={sort} onToggle={toggleSort} />
                </TableHead>
                <TableHead className="hidden w-[160px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle lg:table-cell">
                  <SortHeader label="Doctor" field="doctor_id" sort={sort} onToggle={toggleSort} />
                </TableHead>
                <TableHead className="hidden min-w-[120px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle xl:table-cell">
                  <SortHeader label="Service" field="service_id" sort={sort} onToggle={toggleSort} />
                </TableHead>
                <TableHead className="w-[120px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                  <SortHeader label="Scheduled" field="scheduled_date" sort={sort} onToggle={toggleSort} />
                </TableHead>
                <TableHead className="w-[100px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                  <SortHeader label="Status" field="appointment_status_id" sort={sort} onToggle={toggleSort} />
                </TableHead>
                <TableHead className="hidden w-[120px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle lg:table-cell">
                  <SortHeader label="Created" field="created_at" sort={sort} onToggle={toggleSort} />
                </TableHead>
                <TableHead className="w-[180px] pr-3 text-end" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.isLoading && Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4">
                    <Skeleton className="h-4 w-40" />
                  </TableCell>
                  <TableCell className="hidden py-2.5 lg:table-cell"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell className="hidden py-2.5 xl:table-cell"><Skeleton className="h-4 w-32" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-28" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
                  <TableCell className="hidden py-2.5 lg:table-cell"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
              {!list.isLoading && rows.map((row) => {
                // Flag-based check (was substring `name.includes('arriv'|'convert')`,
                // which broke on rename and missed is_unscheduled / is_cancelled).
                const flags = row.appointment_status;
                const isTerminalStatus = !!(flags?.is_arrived || flags?.is_converted);
                // Status pill + schedule cell are independently gated —
                // each maps to the matching backend perm.
                const statusClickable = canUpdateStatus && !isTerminalStatus;
                const scheduleClickable = canReschedule && !isTerminalStatus;
                return (
                  <TableRow key={row.id} className="transition-colors hover:bg-surface/40">
                    <TableCell className="min-w-[260px] py-2.5 pl-4">
                      <PatientCell
                        name={row.patient?.name ?? row.name ?? '—'}
                        patientId={row.patient_id ?? null}
                        phone={row.phone ?? null}
                        search={debouncedSearch}
                        avatar
                      />
                    </TableCell>
                    <TableCell className="hidden max-w-[160px] py-2.5 lg:table-cell">
                      <div
                        className="truncate text-[13px] text-fg-muted"
                        title={row.doctor?.name ?? undefined}
                      >
                        {row.doctor?.name ?? '—'}
                      </div>
                      {row.location?.name && (
                        <div
                          className="mt-0.5 truncate text-[11px] text-fg-subtle"
                          title={row.location.name}
                        >
                          {row.location.name.replace(/^CUTERA\s+/i, '')}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="hidden max-w-[110px] py-2.5 text-[13px] text-fg-muted xl:table-cell">
                      <div className="truncate" title={row.service?.name ?? undefined}>
                        {row.service?.name ?? '—'}
                      </div>
                    </TableCell>
                    <TableCell className="w-[100px] whitespace-nowrap py-2.5 text-[12.5px]">
                      {row.scheduled_at ? (
                        scheduleClickable ? (
                          <button
                            type="button"
                            onClick={() => setScheduleTarget(row)}
                            className="rounded-md text-left text-accent-cyan-hover transition-colors hover:text-accent-cyan hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                            title="Reschedule"
                          >
                            <DateTimeCell value={row.scheduled_at} />
                          </button>
                        ) : (
                          <span className="text-fg-muted">
                            <DateTimeCell value={row.scheduled_at} />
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
                    <TableCell className="py-2.5">
                      {row.appointment_status?.name ? (
                        statusClickable ? (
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
                    <TableCell className="hidden w-[120px] whitespace-nowrap py-2.5 text-[12.5px] text-fg-muted lg:table-cell">
                      {row.created_at ? <DateTimeCell value={row.created_at} /> : <span className="text-fg-subtle">—</span>}
                    </TableCell>
                    <TableCell className="py-2.5 pr-3 text-end">
                      {/* All actions inline (no overflow dropdown):
                          View, Edit, Invoice, SMS, Feedback (only on
                          arrived rows), Delete. Each gated independently
                          on its matching `treatments.*` perm. */}
                      <div className="flex items-center justify-end gap-0.5">
                        {canDetail && (
                          <RowIconAction icon={Eye} label="View" onClick={() => setDetailId(row.id)} />
                        )}
                        {canEdit && (
                          <RowIconAction icon={PencilLine} label="Edit" onClick={() => setEditId(row.id)} />
                        )}
                        {(canInvoiceView || canInvoiceCreate) && (
                          <RowIconAction icon={Receipt} label="Invoice" onClick={() => setInvoiceId(row.id)} />
                        )}
                        {canViewSmsLogs && (
                          <RowIconAction icon={MessageSquare} label="SMS logs" onClick={() => setSmsLogId(row.id)} />
                        )}
                        {flags?.is_arrived && canFeedback && (
                          <RowIconAction
                            icon={Star}
                            label={row.has_feedback ? 'Feedback recorded — view' : 'Feedback'}
                            onClick={() => setFeedbackTarget(row)}
                            className={row.has_feedback ? 'text-warning hover:text-warning' : undefined}
                          />
                        )}
                        {canDelete && (
                          <RowIconAction
                            icon={Trash2}
                            label="Delete"
                            title={
                              row.has_children
                                ? 'Cannot delete — invoice, advance, measurement, or image already exists for this treatment.'
                                : 'Delete'
                            }
                            destructive
                            disabled={!!row.has_children}
                            onClick={() => setDeleteTarget(row)}
                          />
                        )}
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
            const flags = row.appointment_status;
            const terminal = !!(flags?.is_arrived || flags?.is_converted);
            const statusClickable = canUpdateStatus && !terminal;
            const scheduleClickable = canReschedule && !terminal;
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
                      {row.phone && <PhoneLink phone={row.phone} />}
                      {row.doctor?.name && <span>· {row.doctor.name}</span>}
                      {row.appointment_status?.name && (
                        statusClickable ? (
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
                  <div className="flex flex-wrap shrink-0 items-center justify-end gap-0.5">
                    {canDetail && (
                      <RowIconAction icon={Eye} label="View" onClick={() => setDetailId(row.id)} />
                    )}
                    {canEdit && (
                      <RowIconAction icon={PencilLine} label="Edit" onClick={() => setEditId(row.id)} />
                    )}
                    {(canInvoiceView || canInvoiceCreate) && (
                      <RowIconAction icon={Receipt} label="Invoice" onClick={() => setInvoiceId(row.id)} />
                    )}
                    {canViewSmsLogs && (
                      <RowIconAction icon={MessageSquare} label="SMS logs" onClick={() => setSmsLogId(row.id)} />
                    )}
                    {flags?.is_arrived && canFeedback && (
                      <RowIconAction
                        icon={Star}
                        label={row.has_feedback ? 'Feedback recorded — view' : 'Feedback'}
                        onClick={() => setFeedbackTarget(row)}
                        className={row.has_feedback ? 'text-warning hover:text-warning' : undefined}
                      />
                    )}
                    {canDelete && (
                      <RowIconAction
                        icon={Trash2}
                        label="Delete"
                        title={
                          row.has_children
                            ? 'Cannot delete — invoice, advance, measurement, or image already exists for this treatment.'
                            : 'Delete'
                        }
                        destructive
                        disabled={!!row.has_children}
                        onClick={() => setDeleteTarget(row)}
                      />
                    )}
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
          <ErrorBox className="rounded-none border-t border-hairline">
            Couldn’t load treatments: {(list.error as Error).message}
          </ErrorBox>
        )}

        {rows.length > 0 && (
          <DataTablePagination
            page={page}
            perPage={perPage}
            total={total}
            totalPages={totalPages}
            onPageChange={setPage}
            onPerPageChange={setPerPage}
            isFetching={list.isFetching}
          />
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
            <ErrorBox className="mx-5 mt-3">
              {(deleteMut.error as Error).message}
            </ErrorBox>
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

