import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import {
  Activity as ActivityIcon,
  Building2,
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  Download,
  Eye,
  Copy,
  List as ListIcon,
  Loader2,
  MessageSquare,
  PencilLine,
  Receipt,
  SlidersHorizontal,
  Sparkles,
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
import { RowActionsMenu } from '@/components/ui/row-actions-menu';
import { ErrorBox } from '@/components/ui/error-box';
import { DataTablePagination } from '@/components/ui/data-table-pagination';
import { SortHeader } from '@/components/ui/sort-header';
import { PresetChip } from '@/components/ui/preset-chip';
import { PatientCell } from '@/components/ui/patient-cell';
import { DateTimeCell } from '@/components/ui/date-time-cell';
import { FilterPanelSection } from '@/components/ui/filter-panel-section';
import { PhoneLink } from '@/components/ui/phone-link';
import { todayISO } from '@/lib/date';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { usePermissions } from '@/lib/permissions';
import {
  consultationsApi,
  type Consultancy,
  type ConsultancyListFilters,
  type ConsultancySort,
  type ConsultancySortField,
} from '@/lib/consultations-api';
import {
  useAllAppointmentStatuses,
  useApplicationUsers,
  useLocations,
  useServiceCategories,
} from '@/lib/lookups';
import { useDoctorsWithFDM } from '@/lib/orders-api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { initials } from '@/lib/format';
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
import { ConsultationActivityDialog } from '@/components/consultations/consultation-activity-dialog';
import { ConsultationResourceCalendar } from '@/components/consultations/consultation-resource-calendar';
import { ConsultationInvoiceDialog } from '@/components/consultations/consultation-invoice-dialog';
import { Link } from 'react-router';

/**
 * Consultations listing — feature parity with the legacy
 * `/admin/consultancy` Bootstrap page.
 *
 * Wired to /api/consultancy/*: paginated list, create/update, schedule,
 * status update, delete, detail view, invoice subsystem, "copy WhatsApp
 * message" inline action, xlsx export.
 *
 * Visual + structural twin of `src/routes/treatments.tsx` — both share
 * the same shell primitives (`ListPageHeader`, `ListSearchInput`,
 * `SortHeader`, `PatientCell`, `DateTimeCell`, `PresetChip`,
 * `FilterPanelSection`, `DataTablePagination`, `ErrorBox`,
 * `RowIconAction`) so the two pages read as one family.
 */

type BadgeTone = React.ComponentProps<typeof Badge>['variant'];

/** Status→badge-tone mapping. Same shape as the treatments page. */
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

export default function ConsultationsPage() {
  const qc = useQueryClient();
  const { has } = usePermissions();

  // Permission flags mirror the backend `consultations.*` catalog —
  // `usePermissions().has()` reads the user's permissions snapshot, so
  // revoking a perm hides the affordance after a hard-refresh. The
  // server still enforces every gate; these flags are UX, not security.
  const canView = has('consultations.list.view');
  void canView; // list-view access is enforced by the route guard; kept for parity (mirrors treatments.tsx)
  const canDetail = has('consultations.detail.view');
  const canCreate = has('consultations.create');
  const canEdit = has('consultations.edit');
  const canDelete = has('consultations.delete');
  const canUpdateStatus = has('consultations.update_status');
  const canReschedule = has('consultations.reschedule');
  const canExport = has('consultations.export');
  const canCopyWhatsapp = has('consultations.copy_whatsapp');
  const canViewSmsLogs = has('consultations.view_sms_logs');
  const canViewActivity = has('consultations.view_activity');
  const canInvoiceCreate = has('consultations.invoice.create');
  // Back-compat aliases so the rest of the file keeps reading the
  // pre-audit names. canManage now means "can edit / change status /
  // invoice / etc.", which is what those call sites historically meant.
  const canManage = canEdit;

  // Launch intent from the patient card's "New consultation" button:
  //   /consultancies?view=calendar&location_id=49&patient_phone=03001234567
  // Captured once on mount; the params are then stripped from the URL so
  // a manual tab/location switch (or a refresh) doesn't keep re-applying
  // them. The captured values live on in component state.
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
  const [serviceFilter, setServiceFilter] = useState<string>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [createdFrom, setCreatedFrom] = useState('');
  const [createdTo, setCreatedTo] = useState('');
  const [createdByFilter, setCreatedByFilter] = useState<string>('');
  const [updatedByFilter, setUpdatedByFilter] = useState<string>('');
  const [rescheduledByFilter, setRescheduledByFilter] = useState<string>('');
  /** "More filters" disclosure — hides Location, Doctor, and the audit
   * filters behind a single button so the default shelf stays at three
   * primary controls. Mirrors the Treatments page. */
  const [moreOpen, setMoreOpen] = useState(false);

  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [sort, setSort] = useState<ConsultancySort>({ field: 'created_at', sort: 'desc' });

  const [detailId, setDetailId] = useState<number | null>(null);
  const [scheduleTarget, setScheduleTarget] = useState<Consultancy | null>(null);
  const [statusTarget, setStatusTarget] = useState<Consultancy | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Consultancy | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [smsLogId, setSmsLogId] = useState<number | null>(null);
  const [activityLogId, setActivityLogId] = useState<number | null>(null);
  const [invoiceId, setInvoiceId] = useState<number | null>(null);
  /** Tracks which row's "Copy WhatsApp message" action is in flight so we
   * can spin / disable only that row's icon, not every copy button at once.
   * Null when no copy is pending. */
  const [copyingId, setCopyingId] = useState<number | null>(null);
  const [exportLoading, setExportLoading] = useState(false);
  const [tab, setTab] = useState<'list' | 'calendar'>(
    launch.view === 'calendar' ? 'calendar' : 'list',
  );

  /**
   * Tab switch that refreshes the destination view's data. Without this,
   * creating a consultation on the calendar and switching to the list
   * shows the cached list (still fresh under the global 30s staleTime)
   * even though the new row exists server-side. Invalidating on switch
   * forces a refetch as the destination mounts.
   */
  const switchTab = (next: 'list' | 'calendar') => {
    if (next === tab) return;
    setTab(next);
    if (next === 'list') {
      qc.invalidateQueries({ queryKey: ['consultations', 'list'] });
    } else {
      qc.invalidateQueries({
        queryKey: ['calendar', 'scheduled-consultations'],
        refetchType: 'all',
      });
    }
  };
  const [createPrefill, setCreatePrefill] = useState<{
    location_id: number;
    doctor_id: number;
    scheduled_date: string;
    scheduled_time: string;
    /** Carried from the patient card's "New consultation" launch so a
     *  slot click opens the form with the patient already resolved
     *  (the form's phone lead-lookup fills name/id from this). */
    phone?: string;
  } | undefined>(undefined);


  // Reset page whenever filters or sort change.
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

  const filters: ConsultancyListFilters = useMemo(() => {
    const f: ConsultancyListFilters = { page, per_page: perPage, sort };
    if (debouncedSearch) f.q = debouncedSearch;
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

  const toggleSort = (field: ConsultancySortField) => {
    setSort((prev) =>
      prev.field === field
        ? { field, sort: prev.sort === 'asc' ? 'desc' : 'asc' }
        : { field, sort: 'asc' },
    );
  };

  const list = useQuery({
    queryKey: ['consultations', 'list', filters],
    placeholderData: keepPreviousData,
    queryFn: () => consultationsApi.list(filters),
  });

  const statusOptions = useAllAppointmentStatuses();
  const applicationUserOptions = useApplicationUsers();
  const locationOptions = useLocations();
  // Parent services only — the legacy filter is exact-match on
  // appointments.service_id, but the backend expands the picked parent
  // to [parent, …children] before applying `whereIn`, so picking
  // "Body Contouring" matches both the parent row and any of its
  // child treatments.
  const serviceOptions = useServiceCategories();
  // Doctor filter is independent of the location filter — operators
  // commonly want to filter by a specific doctor across all centres.
  // Same pattern as the Treatments page.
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
    mutationFn: (id: number) => consultationsApi.remove(id),
    onSuccess: () => {
      toast.success('Consultation deleted.');
      setDeleteTarget(null);
      qc.invalidateQueries({ queryKey: ['consultations'] });
      qc.invalidateQueries({ queryKey: ['calendar', 'scheduled-consultations'] });
    },
    onError: (err) => {
      const e = err as ApiError;
      toast.error(e.message || 'Could not delete consultation.');
    },
  });

  const handleCopyWhatsappMessage = async (id: number) => {
    if (copyingId !== null) return;
    setCopyingId(id);
    try {
      const data = await consultationsApi.whatsappData(id);
      if (!data?.message) {
        toast.error('No WhatsApp message available for this consultation.');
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

  const handleExport = async () => {
    if (exportLoading) return;
    setExportLoading(true);
    try {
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
  };

  const locationLabel = locationOptions.data?.find((l) => String(l.id) === locationFilter)?.name;
  const doctorLabel = doctorOptions.find((d) => String(d.id) === doctorFilter)?.name;
  const serviceLabel = serviceOptions.data?.find((s) => String(s.id) === serviceFilter)?.name;
  const userNameById = (id: string) =>
    applicationUserOptions.data?.find((u) => String(u.id) === id)?.name;
  const createdByLabel = createdByFilter ? userNameById(createdByFilter) : undefined;
  const updatedByLabel = updatedByFilter ? userNameById(updatedByFilter) : undefined;
  const rescheduledByLabel = rescheduledByFilter ? userNameById(rescheduledByFilter) : undefined;

  const moreActiveCount = useMemo(() => {
    let n = 0;
    if (locationFilter) n++;
    if (doctorFilter) n++;
    if (serviceFilter) n++;
    if (createdFrom || createdTo) n++;
    if (createdByFilter) n++;
    if (updatedByFilter) n++;
    if (rescheduledByFilter) n++;
    return n;
  }, [locationFilter, doctorFilter, serviceFilter, createdFrom, createdTo, createdByFilter, updatedByFilter, rescheduledByFilter]);

  /* Quick-filter presets — pure derived state. */
  const today = useMemo(() => todayISO(), []);
  const presetToday = dateFrom === today && dateTo === today;

  const statusIdByName = (needle: string): string => {
    const found = (statusOptions.data ?? []).find((s) =>
      s.name.toLowerCase().includes(needle),
    );
    return found ? String(found.id) : '';
  };
  const arrivedId = useMemo(() => statusIdByName('arriv'), [statusOptions.data]);
  const cancelledId = useMemo(() => statusIdByName('cancel'), [statusOptions.data]);
  /** No-show / didn't-show-up status — the canonical row in this
   * tenant is "Didn't show up" (id 3, smart-quote apostrophe), but
   * older tenants use "No-show" / "No show". Match any of them. */
  const noShowId = useMemo(() => {
    const found = (statusOptions.data ?? []).find((s) => {
      const n = s.name.toLowerCase();
      return n.includes('no-show')
        || n.includes('no show')
        || (n.includes('show') && (n.includes('didn') || n.includes('did not')));
    });
    return found ? String(found.id) : '';
  }, [statusOptions.data]);
  const presetArrived = !!arrivedId && statusFilter === arrivedId;
  const presetCancelled = !!cancelledId && statusFilter === cancelledId;
  const presetNoShow = !!noShowId && statusFilter === noShowId;

  const togglePresetToday = () => {
    if (presetToday) {
      setDateFrom('');
      setDateTo('');
    } else {
      setDateFrom(today);
      setDateTo(today);
    }
  };
  const togglePresetArrived = () => setStatusFilter(presetArrived ? '' : arrivedId);
  const togglePresetCancelled = () => setStatusFilter(presetCancelled ? '' : cancelledId);
  const togglePresetNoShow = () => setStatusFilter(presetNoShow ? '' : noShowId);

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader
        title="Consultations"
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
            <div className="inline-flex h-8 items-center rounded-xl bg-elevated p-0.5 ring-1 ring-inset ring-hairline shadow-xs">
              <button
                type="button"
                onClick={() => switchTab('list')}
                aria-pressed={tab === 'list'}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-lg px-3 text-13 font-medium transition-all',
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
                  'inline-flex h-7 items-center gap-1.5 rounded-lg px-3 text-13 font-medium transition-all',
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
        <ConsultationResourceCalendar
          initialLocationId={launch.locationId}
          onOpenEvent={(id) => setDetailId(id)}
          // Slot click is always wired so we can surface a clear
          // "unauthorized" toast on click instead of silently no-op'ing
          // (the dialog used to open and only 403 on submit, which
          // looked like a generic save failure to the user).
          onCreateInSlot={({ locationId, doctorId, date, time }) => {
            if (!canCreate) {
              toast.error("You don't have permission to create consultations.");
              return;
            }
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
          }}
          canCreate={canCreate}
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
          ariaLabel="Search consultations"
        />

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
              // pull "all arrived consultations this month" etc.
              options={(statusOptions.data ?? []).map((s) => ({ id: String(s.id), name: s.name }))}
              value={statusFilter}
              onChange={setStatusFilter}
            />
          }
        />

        {/* "More filters" disclosure — collapses Location, Doctor, and
            the audit filters into a single popover so the default shelf
            stays at three primary controls. Mirrors the Treatments
            page exactly. */}
        <Popover open={moreOpen} onOpenChange={setMoreOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-12p5 font-medium ring-1 ring-inset transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
                moreActiveCount > 0
                  ? 'bg-accent-cyan/10 ring-accent-cyan/30 text-fg'
                  : 'bg-elevated ring-hairline text-fg-muted hover:text-fg',
              )}
            >
              <SlidersHorizontal className={cn('size-3.5', moreActiveCount > 0 ? 'text-accent-cyan-hover' : 'text-fg-subtle')} />
              <span>More filters</span>
              {moreActiveCount > 0 && (
                <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent-cyan/20 px-1 text-11 font-semibold text-accent-cyan-hover nums-tabular">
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
                <FilterPill
                  icon={Sparkles}
                  label="Service"
                  value={serviceLabel}
                  onClear={() => setServiceFilter('')}
                  popover={
                    <ComboPicker
                      title="Service"
                      options={(serviceOptions.data ?? []).map((s) => ({ id: String(s.id), name: s.name }))}
                      value={serviceFilter}
                      onChange={setServiceFilter}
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
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-12p5 font-medium text-fg-muted transition-colors hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          >
            <X className="size-3.5" /> Clear
          </button>
        )}
      </div>

      {/* Quick-filter preset chips — derived state. Manually changing the
          underlying filter (e.g. picking a different date) auto-deactivates
          the chip. */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-11 font-semibold uppercase tracking-[0.08em] text-fg-subtle">
          Quick filters
        </span>
        <PresetChip
          label="Today"
          active={presetToday}
          onToggle={togglePresetToday}
          tone="slate"
          title="Consultations scheduled for today"
        />
        {arrivedId && (
          <PresetChip
            label="Arrived"
            active={presetArrived}
            onToggle={togglePresetArrived}
            tone="emerald"
            title="Patient checked in"
          />
        )}
        {cancelledId && (
          <PresetChip
            label="Cancelled"
            active={presetCancelled}
            onToggle={togglePresetCancelled}
            tone="rose"
            title="Consultations the patient or staff cancelled"
          />
        )}
        {noShowId && (
          <PresetChip
            label="Didn't show"
            active={presetNoShow}
            onToggle={togglePresetNoShow}
            tone="amber"
            title="Patient didn't arrive for the booking"
          />
        )}
      </div>

      <Card className="overflow-hidden">
        <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow className="border-b border-hairline">
                <TableHead className="w-[19%] pl-4 text-11 font-semibold uppercase tracking-wide text-fg-subtle">
                  <SortHeader label="Patient" field="name" sort={sort} onToggle={toggleSort} />
                </TableHead>
                <TableHead className="hidden w-[16%] text-11 font-semibold uppercase tracking-wide text-fg-subtle lg:table-cell">
                  <SortHeader label="Doctor" field="doctor_id" sort={sort} onToggle={toggleSort} />
                </TableHead>
                <TableHead className="hidden w-[12%] text-11 font-semibold uppercase tracking-wide text-fg-subtle xl:table-cell">
                  <SortHeader label="Service" field="service_id" sort={sort} onToggle={toggleSort} />
                </TableHead>
                <TableHead className="w-[11%] text-11 font-semibold uppercase tracking-wide text-fg-subtle">
                  <SortHeader label="Status" field="appointment_status_id" sort={sort} onToggle={toggleSort} />
                </TableHead>
                <TableHead className="w-[14%] text-11 font-semibold uppercase tracking-wide text-fg-subtle">
                  <SortHeader label="Scheduled" field="scheduled_date" sort={sort} onToggle={toggleSort} />
                </TableHead>
                <TableHead className="hidden w-[12%] text-11 font-semibold uppercase tracking-wide text-fg-subtle lg:table-cell">
                  <SortHeader label="Created" field="created_at" sort={sort} onToggle={toggleSort} />
                </TableHead>
                <TableHead className="w-[16%] pr-3 text-end" />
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
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-28" /></TableCell>
                  <TableCell className="hidden py-2.5 lg:table-cell"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
              {!list.isLoading && rows.map((row) => {
                // Flag-based check (was substring `name.includes('arriv'|'convert')`,
                // which broke on rename and missed is_unscheduled / is_cancelled).
                const flags = row.appointment_status;
                const isTerminalStatus = !!(flags?.is_arrived || flags?.is_converted);
                // Status pill + schedule cell are independently clickable —
                // a role can have one without the other. Each gate maps to
                // the matching action's backend perm.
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
                    <TableCell className="hidden py-2.5 lg:table-cell">
                      <div
                        className="truncate text-13 text-fg-muted"
                        title={row.doctor?.name ?? undefined}
                      >
                        {row.doctor?.name ?? '—'}
                      </div>
                      {row.location?.name && (
                        <div
                          className="mt-0.5 truncate text-11 text-fg-subtle"
                          title={row.location.name}
                        >
                          {row.location.name.replace(/^CUTERA\s+/i, '')}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="hidden py-2.5 text-13 text-fg-muted xl:table-cell">
                      <div className="truncate" title={row.service?.name ?? undefined}>
                        {row.service?.name ?? '—'}
                      </div>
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
                    <TableCell className="w-[100px] whitespace-nowrap py-2.5 text-12p5">
                      {row.scheduled_at ? (
                        scheduleClickable ? (
                          <button
                            type="button"
                            onClick={() => setScheduleTarget(row)}
                            className="cursor-pointer rounded-md text-left text-accent-cyan-hover transition-colors hover:text-accent-cyan hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                            title="Reschedule"
                          >
                            <DateTimeCell value={row.scheduled_at} inline />
                          </button>
                        ) : (
                          <span className="text-fg-muted">
                            <DateTimeCell value={row.scheduled_at} inline />
                          </span>
                        )
                      ) : scheduleClickable ? (
                        <button
                          type="button"
                          onClick={() => setScheduleTarget(row)}
                          className="cursor-pointer italic text-accent-cyan-hover transition-colors hover:text-accent-cyan hover:underline"
                        >
                          Not scheduled
                        </button>
                      ) : (
                        <span className="text-fg-subtle italic">Not scheduled</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden whitespace-nowrap py-2.5 text-12p5 text-fg-muted lg:table-cell">
                      {row.created_at ? (
                        <DateTimeCell value={row.created_at} />
                      ) : (
                        <span className="text-fg-subtle">—</span>
                      )}
                    </TableCell>
                    <TableCell className="py-2.5 pr-3 text-end">
                      <RowActionsMenu
                        label={`Actions for ${row.patient?.name ?? row.name ?? 'row'}`}
                        actions={[
                          {
                            icon: Eye,
                            label: 'View',
                            hidden: !canDetail,
                            onClick: () => setDetailId(row.id),
                          },
                          {
                            icon: PencilLine,
                            label: 'Edit',
                            hidden: !canEdit,
                            onClick: () => setEditId(row.id),
                          },
                          {
                            icon: Copy,
                            label: 'Copy WhatsApp message',
                            hidden: !canCopyWhatsapp,
                            disabled: copyingId !== null,
                            onClick: () => handleCopyWhatsappMessage(row.id),
                          },
                          {
                            icon: Receipt,
                            label: 'Invoice',
                            hidden: !canInvoiceCreate,
                            onClick: () => setInvoiceId(row.id),
                          },
                          {
                            icon: MessageSquare,
                            label: 'SMS logs',
                            hidden: !canViewSmsLogs,
                            onClick: () => setSmsLogId(row.id),
                          },
                          {
                            icon: ActivityIcon,
                            label: 'Activity logs',
                            hidden: !canViewActivity,
                            onClick: () => setActivityLogId(row.id),
                          },
                          {
                            icon: Trash2,
                            label: row.has_children
                              ? 'Cannot delete — invoice, advance, measurement, or image already exists for this consultation.'
                              : 'Delete',
                            destructive: true,
                            disabled: !!row.has_children,
                            hidden: !canDelete,
                            onClick: () => {
                              if (row.has_children) return;
                              setDeleteTarget(row);
                            },
                          },
                        ]}
                      />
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
                        className="inline-block truncate text-14 font-medium text-fg transition-colors hover:text-accent-cyan-hover hover:underline"
                      >
                        {row.patient?.name ?? row.name ?? '—'}
                      </Link>
                    ) : (
                      <div className="truncate text-14 font-medium text-fg">
                        {row.patient?.name ?? row.name ?? '—'}
                      </div>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-12 text-fg-subtle">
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
                    <div className="mt-0.5 text-11p5">
                      {row.scheduled_at
                        ? scheduleClickable ? (
                            <button
                              type="button"
                              onClick={() => setScheduleTarget(row)}
                              className="cursor-pointer text-accent-cyan-hover hover:text-accent-cyan hover:underline"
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
                    {canInvoiceCreate && (
                      <RowIconAction icon={Receipt} label="Invoice" onClick={() => setInvoiceId(row.id)} />
                    )}
                    {canViewSmsLogs && (
                      <RowIconAction icon={MessageSquare} label="SMS logs" onClick={() => setSmsLogId(row.id)} />
                    )}
                    {canViewActivity && (
                      <RowIconAction icon={ActivityIcon} label="Activity logs" onClick={() => setActivityLogId(row.id)} />
                    )}
                    {canDelete && (
                      <RowIconAction
                        icon={Trash2}
                        label="Delete"
                        title={
                          row.has_children
                            ? 'Cannot delete — invoice, advance, measurement, or image already exists for this consultation.'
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
            <h3 className="mt-4 text-14 font-medium text-fg">
              {hasFilters ? 'No consultations match your filters' : 'No consultations yet'}
            </h3>
            <p className="mt-1 max-w-xs text-12p5 text-fg-muted">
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
          <ErrorBox className="rounded-none border-t border-hairline">
            Couldn’t load consultations: {(list.error as Error).message}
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
            pageSizeOptions={[10, 25, 50, 100, 200]}
          />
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
        onEdit={
          canManage
            ? (rid) => {
                setDetailId(null);
                setEditId(rid);
              }
            : undefined
        }
        onPrintInvoice={
          canInvoiceCreate
            ? (rid) => {
                // Route through ConsultationInvoiceDialog (the same flow
                // the list-page row action uses) so a Pending consultation
                // gets its invoice persisted + status flipped to Arrived
                // before the print window opens. Skipping that and opening
                // the print URL directly would bypass the legacy
                // `saveInvoice` transaction and leak a stale Pending row.
                setDetailId(null);
                setInvoiceId(rid);
              }
            : undefined
        }
      />

      <ConsultationSmsLogsDialog id={smsLogId} onOpenChange={() => setSmsLogId(null)} />

      <ConsultationActivityDialog id={activityLogId} onOpenChange={() => setActivityLogId(null)} />

      <ConsultationInvoiceDialog
        consultancyId={invoiceId}
        onOpenChange={(o) => !o && setInvoiceId(null)}
      />

      <ConsultationScheduleDialog
        target={scheduleTarget}
        onOpenChange={() => setScheduleTarget(null)}
      />

      <ConsultationStatusDialog
        target={statusTarget}
        onOpenChange={() => setStatusTarget(null)}
      />

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(o) => {
          if (o || deleteMut.isPending) return;
          deleteMut.reset();
          setDeleteTarget(null);
        }}
      >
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
              {deleteMut.isPending && <Spinner />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
