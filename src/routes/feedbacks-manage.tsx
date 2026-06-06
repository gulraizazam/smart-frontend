import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Loader2,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Star,
  Stethoscope,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import { usePermissions } from '@/lib/permissions';
import { searchPatients, type PatientSearchResult } from '@/lib/plan-api';
import { fetchDoctorRatingsFilters, fetchDoctorsForCentres } from '@/lib/reports/doctor-ratings-api';
import { formatPhone } from '@/lib/format';
import { ListPageHeader } from '@/components/ui/list-page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { UserAvatar } from '@/components/ui/user-avatar';
import { PhoneLink } from '@/components/ui/phone-link';
import { ComboPicker, FilterPill } from '@/components/filters/filter-pill';
import { MapPin } from 'lucide-react';
import { DateRangePicker, formatDateRangeLabel } from '@/components/filters/date-range-picker';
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
import {
  useDeleteFeedback,
  useFeedbacksDatatable,
  type FeedbackRow,
} from '@/lib/feedbacks-api';
import { FeedbackFormDialog } from '@/components/feedbacks/feedback-form-dialog';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

/**
 * Doctor Ratings — feedback management.
 *
 * Lists every feedback (rating + comment per completed treatment) with add /
 * edit / delete. Replaces the old read-only "Doctor Ratings" report; the
 * separate "Doctor Ratings Report" keeps the doctor-level analytics.
 */
export default function FeedbacksManagePage() {
  const { has } = usePermissions();
  const canView = has('feedbacks_manage');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [addOpen, setAddOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<FeedbackRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FeedbackRow | null>(null);

  // Filters
  const [patientFilter, setPatientFilter] = useState<PatientSearchResult | null>(null);
  const [locationId, setLocationId] = useState('');
  const [doctorId, setDoctorId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const createdAt = dateFrom && dateTo ? `${dateFrom} - ${dateTo}` : null;

  useEffect(() => { setPage(1); }, [perPage, patientFilter, locationId, doctorId, createdAt]);

  // Full doctor + location lists (reports filters payload).
  const filtersQuery = useQuery({
    queryKey: ['feedbacks', 'filter-options'],
    queryFn: () => fetchDoctorRatingsFilters(),
    staleTime: 5 * 60_000,
  });
  const locationOptions = filtersQuery.data?.locations ?? [];

  // Doctors narrowed to the chosen location; ALL active doctors when none.
  const centreDoctorsQuery = useQuery({
    queryKey: ['feedbacks', 'centre-doctors', locationId],
    queryFn: () => fetchDoctorsForCentres([Number(locationId)]),
    enabled: !!locationId,
    staleTime: 5 * 60_000,
  });
  const doctorOptions = locationId
    ? (centreDoctorsQuery.data ?? [])
    : (filtersQuery.data?.doctors ?? []);

  // Drop the chosen doctor if a location change removed them from the list.
  useEffect(() => {
    if (!doctorId || !locationId || centreDoctorsQuery.isLoading) return;
    const present = (centreDoctorsQuery.data ?? []).some((d) => String(d.id) === doctorId);
    if (!present) setDoctorId('');
  }, [doctorId, locationId, centreDoctorsQuery.data, centreDoctorsQuery.isLoading]);

  const doctorName = useMemo(
    () => doctorOptions.find((d) => String(d.id) === doctorId)?.name,
    [doctorOptions, doctorId],
  );
  const locationName = useMemo(
    () => locationOptions.find((l) => String(l.id) === locationId)?.name,
    [locationOptions, locationId],
  );

  const hasFilters = !!(patientFilter || locationId || doctorId || createdAt);
  const clearAll = () => {
    setPatientFilter(null);
    setLocationId('');
    setDoctorId('');
    setDateFrom('');
    setDateTo('');
  };

  const list = useFeedbacksDatatable({
    page,
    perpage: perPage,
    patientId: patientFilter?.id ?? null,
    doctorId: doctorId ? Number(doctorId) : null,
    locationId: locationId ? Number(locationId) : null,
    createdAt,
  });
  const deleteRow = useDeleteFeedback();

  const rows = list.data?.data ?? [];
  const meta = list.data?.meta;
  const total = meta?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const perms = list.data?.permissions ?? {};

  const onConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteRow.mutateAsync(deleteTarget.id);
      toast.success('Feedback removed.');
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Doctor Ratings</h1>
          <p className="mt-2 text-[13px] text-fg-muted">You don't have permission to view feedback.</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader
        title="Doctor Ratings"
        total={total}
        actions={
          perms.create !== false && (
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="size-3.5" />
              <span className="hidden xs:inline">Add feedback</span>
              <span className="xs:hidden">Add</span>
            </Button>
          )
        }
      />

      <div className="flex flex-wrap items-center gap-1.5">
        <PatientSearchBar value={patientFilter} onChange={setPatientFilter} />
        <FilterPill
          icon={MapPin}
          label="Location"
          value={locationId ? (locationName ?? '…') : undefined}
          onClear={() => setLocationId('')}
          popover={<ComboPicker title="Location" options={locationOptions} value={locationId} onChange={setLocationId} />}
        />
        <FilterPill
          icon={Stethoscope}
          label="Doctor"
          value={doctorId ? (doctorName ?? '…') : undefined}
          onClear={() => setDoctorId('')}
          popover={<ComboPicker title="Doctor" options={doctorOptions} value={doctorId} onChange={setDoctorId} />}
        />
        <FilterPill
          icon={CalendarDays}
          label="Date"
          value={formatDateRangeLabel(dateFrom, dateTo)}
          onClear={() => { setDateFrom(''); setDateTo(''); }}
          popover={
            <DateRangePicker
              from={dateFrom}
              to={dateTo}
              onChange={(f, t) => { setDateFrom(f); setDateTo(t); }}
            />
          }
          popoverWidth="w-[300px]"
        />
        {hasFilters && (
          <button
            type="button"
            onClick={clearAll}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[12.5px] font-medium text-fg-muted transition-colors hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          >
            <X className="size-3.5" /> Clear
          </button>
        )}
      </div>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="h-10 pl-4 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Patient</TableHead>
              <TableHead className="hidden h-10 md:table-cell text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Doctor</TableHead>
              <TableHead className="hidden h-10 lg:table-cell text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Treatment</TableHead>
              <TableHead className="h-10 w-[120px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Rating</TableHead>
              <TableHead className="hidden h-10 xl:table-cell text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Comment</TableHead>
              <TableHead className="hidden h-10 w-[160px] md:table-cell text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Date</TableHead>
              <TableHead className="h-10 w-[90px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading && Array.from({ length: 6 }).map((_, i) => (
              <TableRow key={`sk-${i}`}>
                <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-40" /></TableCell>
                <TableCell className="hidden py-2.5 md:table-cell"><Skeleton className="h-4 w-28" /></TableCell>
                <TableCell className="hidden py-2.5 lg:table-cell"><Skeleton className="h-4 w-28" /></TableCell>
                <TableCell className="py-2.5"><Skeleton className="h-4 w-16" /></TableCell>
                <TableCell className="hidden py-2.5 xl:table-cell"><Skeleton className="h-4 w-40" /></TableCell>
                <TableCell className="hidden py-2.5 md:table-cell"><Skeleton className="h-4 w-24" /></TableCell>
                <TableCell />
              </TableRow>
            ))}
            {!list.isLoading && rows.map((row) => (
              <TableRow key={row.id} className="transition-colors hover:bg-surface/40">
                <TableCell className="py-2.5 pl-4">
                  <div className="flex items-center gap-3">
                    <UserAvatar className="size-8 shrink-0" name={row.paient_name || ''} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-fg">{row.paient_name || '—'}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-fg-subtle">
                        {row.phone ? <PhoneLink phone={formatPhone(row.phone)} /> : <span>{row.location || '—'}</span>}
                      </div>
                    </div>
                  </div>
                </TableCell>
                <TableCell className="hidden py-2.5 text-[12.5px] text-fg-muted md:table-cell">{row.doctor || '—'}</TableCell>
                <TableCell className="hidden py-2.5 text-[12.5px] text-fg-muted lg:table-cell">{row.treatment || row.service || '—'}</TableCell>
                <TableCell className="py-2.5">
                  <span className="inline-flex items-center gap-1 text-[13px] font-medium text-fg nums-tabular">
                    <Star className="size-3.5 fill-current text-accent-cyan-hover" />
                    {row.rating || '—'}<span className="text-fg-subtle">/10</span>
                  </span>
                </TableCell>
                <TableCell className="hidden py-2.5 xl:table-cell">
                  <span className="line-clamp-1 max-w-[280px] text-[12.5px] text-fg-muted" title={row.comment || undefined}>
                    {row.comment || '—'}
                  </span>
                </TableCell>
                <TableCell className="hidden py-2.5 text-[12px] text-fg-muted md:table-cell">{row.created_at || '—'}</TableCell>
                <TableCell className="py-2.5 pr-3 text-end">
                  <div className="flex items-center justify-end gap-0.5">
                    {perms.edit !== false && (
                      <RowIconAction icon={Pencil} label="Edit" onClick={() => setEditTarget(row)} />
                    )}
                    {perms.delete !== false && (
                      <RowIconAction icon={Trash2} label="Delete" destructive onClick={() => setDeleteTarget(row)} />
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {!list.isLoading && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="py-10 text-center">
                  <div className="mx-auto flex max-w-md flex-col items-center justify-center text-center">
                    <MessageSquare className="size-5 text-fg-subtle" />
                    <div className="mt-2 text-[13px] font-medium text-fg">No feedback yet.</div>
                    <div className="mt-1 text-[12px] text-fg-muted">Record one with the Add feedback button.</div>
                  </div>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>

      {totalPages > 1 && (
        <div className="flex items-center justify-between gap-3 px-1">
          <div className="flex items-center gap-2 text-[12px] text-fg-muted nums-tabular">
            <span>{(page - 1) * perPage + 1}–{Math.min(page * perPage, total)} of {total.toLocaleString()}</span>
            <select
              value={perPage}
              onChange={(e) => setPerPage(Number(e.target.value))}
              className="h-7 rounded-md bg-elevated px-1.5 text-[12px] ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            >
              {PAGE_SIZE_OPTIONS.map((n) => <option key={n} value={n}>{n}/page</option>)}
            </select>
          </div>
          <div className="flex items-center gap-1">
            <Button variant="secondary" size="sm" disabled={page <= 1 || list.isFetching} onClick={() => setPage((p) => Math.max(1, p - 1))}>
              <ChevronLeft className="size-3.5" /> Prev
            </Button>
            <div className="px-2 text-[12px] text-fg-muted">Page <span className="font-medium text-fg">{page}</span> of {totalPages}</div>
            <Button variant="secondary" size="sm" disabled={page >= totalPages || list.isFetching} onClick={() => setPage((p) => p + 1)}>
              Next <ChevronRight className="size-3.5" />
            </Button>
          </div>
        </div>
      )}

      {/* Add / edit */}
      <FeedbackFormDialog mode="add" open={addOpen} onOpenChange={setAddOpen} />
      <FeedbackFormDialog
        mode="edit"
        open={editTarget != null}
        onOpenChange={(o) => !o && setEditTarget(null)}
        feedback={editTarget}
      />

      {/* Delete confirm */}
      <Dialog open={!!deleteTarget} onOpenChange={(o) => !o && !deleteRow.isPending && setDeleteTarget(null)}>
        <DialogContent className="max-w-sm p-0 overflow-hidden">
          <DialogHero
            icon={Trash2}
            tone="danger"
            title="Delete feedback?"
            description={
              deleteTarget
                ? `Feedback for ${deleteTarget.paient_name || 'this patient'} will be permanently removed.`
                : 'Confirm to delete.'
            }
          />
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button variant="secondary" size="sm" onClick={() => setDeleteTarget(null)} disabled={deleteRow.isPending}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={onConfirmDelete} disabled={deleteRow.isPending}>
              {deleteRow.isPending && <Loader2 className="size-3.5 animate-spin" />}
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
  icon: typeof Pencil;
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

/**
 * Long patient search bar (name/phone autocomplete) that resolves to a
 * patient filter. Shows the selected patient as a chip with a clear button.
 */
function PatientSearchBar({
  value,
  onChange,
}: {
  value: PatientSearchResult | null;
  onChange: (p: PatientSearchResult | null) => void;
}) {
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 250);
    return () => clearTimeout(t);
  }, [query]);

  const search = useQuery({
    queryKey: ['feedbacks', 'patient-bar-search', debounced],
    queryFn: () => searchPatients(debounced),
    enabled: open && !value && debounced.length >= 2,
    staleTime: 30_000,
  });

  if (value) {
    return (
      <div className="flex h-9 w-72 items-center justify-between gap-2 rounded-lg bg-accent-cyan/10 px-3 ring-1 ring-inset ring-accent-cyan/30">
        <span className="inline-flex min-w-0 items-center gap-2 text-[13px]">
          <UserIcon className="size-3.5 shrink-0 text-accent-cyan-hover" />
          <span className="truncate font-medium text-fg">{value.name}</span>
          {value.phone && <span className="shrink-0 text-fg-subtle nums-tabular">· {value.phone}</span>}
        </span>
        <button
          type="button"
          onClick={() => { onChange(null); setQuery(''); }}
          aria-label="Clear patient filter"
          className="shrink-0 rounded p-0.5 text-fg-subtle transition-colors hover:text-fg"
        >
          <X className="size-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div className="relative w-72">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
      <input
        type="search"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder="Search patient by name or phone…"
        aria-label="Search patient"
        className="h-9 w-full rounded-lg bg-elevated pl-9 pr-3 text-[13px] text-fg ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
      />
      {open && debounced.length >= 2 && (
        <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg bg-elevated shadow-lg ring-1 ring-inset ring-hairline">
          <ul role="listbox" className="max-h-[260px] overflow-y-auto py-1">
            {search.isLoading ? (
              <li className="flex items-center gap-2 px-3 py-2 text-[12.5px] text-fg-subtle">
                <Loader2 className="size-3.5 animate-spin" /> Searching…
              </li>
            ) : (search.data?.length ?? 0) === 0 ? (
              <li className="px-3 py-2 text-[12.5px] text-fg-subtle">No matches.</li>
            ) : (
              search.data!.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => { onChange(p); setQuery(''); setOpen(false); }}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[12.5px] hover:bg-surface"
                  >
                    <span className="truncate text-fg">{p.name}</span>
                    {p.phone && <span className="ml-2 shrink-0 text-fg-subtle nums-tabular">{p.phone}</span>}
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
