import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useGetDataTable } from '@/lib/use-get-data-table';
import {
  BriefcaseBusiness,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Clock,
  Eye,
  FileText,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Search,
  Tag,
  Trash2,
  UserPlus2,
  X,
} from 'lucide-react';
import { FilterPill, RadioPicker } from '@/components/filters/filter-pill';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { PhoneLink } from '@/components/ui/phone-link';
import { Skeleton } from '@/components/ui/skeleton';
import { PresetChip } from '@/components/ui/preset-chip';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { UserAvatar } from '@/components/ui/user-avatar';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { RecruitmentDetailDialog } from '@/components/hr/recruitment-detail-dialog';
import { RecruitmentFormDialog } from '@/components/hr/recruitment-form-dialog';
import { RecruitmentConvertDialog } from '@/components/hr/recruitment-convert-dialog';
import {
  CANDIDATE_STATUSES,
  type CandidateStatus,
  type RecruitmentCandidate,
  type RecruitmentSummary,
} from '@/components/hr/recruitment-types';
import { useAppDispatch, useAppSelector } from '@/store';
import {
  clearFilters,
  closeDialog,
  openDialog,
  setFilter,
  setPage,
  setPerPage,
} from '@/store/hr-recruitment-slice';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

export default function HrRecruitmentPage() {
  const qc = useQueryClient();
  const dispatch = useAppDispatch();
  const { filters, page, perPage, dialog } = useAppSelector((s) => s.hrRecruitment);
  const { has } = usePermissions();

  const canView = has('hr_recruitment_view');
  const canCreate = has('hr_recruitment_create');
  const canEdit = has('hr_recruitment_edit');
  const canStatusUpdate = has('hr_recruitment_status_update');
  const canConvert = has('hr_recruitment_convert');
  const canDelete = has('hr_recruitment_delete');

  const [searchInput, setSearchInput] = useState(filters.search);
  useEffect(() => {
    const t = setTimeout(() => {
      if (searchInput !== filters.search) {
        dispatch(setFilter({ key: 'search', value: searchInput.trim() }));
      }
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput, filters.search, dispatch]);

  const designations = useQuery({
    queryKey: ['hr-designations', 'lookup'],
    queryFn: () =>
      api.get<Array<{ id: number; name: string; active?: boolean }>>('/api/hr/designations'),
    enabled: canView,
    staleTime: 5 * 60 * 1000,
  });

  const locationsPull = useQuery({
    queryKey: ['hr-recruitment', 'users-locations-lookup'],
    queryFn: () =>
      api.post<{ filter_values?: { locations?: Record<string, string> } }>(
        '/api/users/datatable',
        { pagination: { page: 1, perpage: 1 } },
        { raw: true },
      ),
    enabled: canView,
    staleTime: 10 * 60 * 1000,
  });

  const designationOptions = useMemo(
    () => (designations.data ?? []).map((d) => ({ id: String(d.id), name: d.name })),
    [designations.data],
  );
  const locationOptions = useMemo(() => {
    const raw = locationsPull.data?.filter_values?.locations ?? {};
    return Object.entries(raw).map(([id, name]) => ({ id: String(id), name: String(name) }));
  }, [locationsPull.data]);

  const dt = useGetDataTable<RecruitmentCandidate>({
    feature: 'hr-recruitment',
    endpoint: '/api/hr/recruitment',
    enabled: canView,
    params: {
      search: filters.search || undefined,
      status: filters.status || undefined,
      designation_id: filters.designationId || undefined,
      location_id: filters.locationId || undefined,
      only_open: filters.onlyOpen ? '1' : undefined,
    },
    filterDeps: [
      filters.search,
      filters.status,
      filters.designationId,
      filters.locationId,
      filters.onlyOpen,
    ],
    pagination: {
      page,
      perPage,
      onPageChange: (p) => dispatch(setPage(p)),
      onPerPageChange: (p) => dispatch(setPerPage(p)),
    },
  });
  const query = dt.query;

  const summary = useQuery({
    queryKey: ['hr-recruitment', 'summary'],
    queryFn: () => api.get<RecruitmentSummary>('/api/hr/recruitment/summary'),
    enabled: canView,
    staleTime: 15_000,
  });

  const { rows, meta, total, totalPages } = dt;

  const statusLabel = CANDIDATE_STATUSES.find((o) => o.id === filters.status)?.name;
  const designationLabel = designationOptions.find((o) => o.id === filters.designationId)?.name;
  const locationLabel = locationOptions.find((o) => o.id === filters.locationId)?.name;

  const hasFilters =
    !!filters.search ||
    !!filters.status ||
    !!filters.designationId ||
    !!filters.locationId ||
    filters.onlyOpen;

  const statusMut = useMutation({
    mutationFn: ({ id, status }: { id: number; status: CandidateStatus }) =>
      api.patch(`/api/hr/recruitment/${id}/status`, { status }),
    onSuccess: () => {
      toast.success('Status updated.');
      qc.invalidateQueries({ queryKey: ['hr-recruitment'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not update status'),
  });

  const deleteMut = useMutation({
    mutationFn: (id: number) => api.delete(`/api/hr/recruitment/${id}`),
    onSuccess: () => {
      toast.success('Candidate deleted.');
      dispatch(closeDialog());
      qc.invalidateQueries({ queryKey: ['hr-recruitment'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not delete candidate'),
  });

  const clearAll = () => {
    setSearchInput('');
    dispatch(clearFilters());
  };

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Recruitment</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to view recruitment candidates.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight">Recruitment</h1>
          {total > 0 && (
            <span className="text-[13px] text-fg-subtle nums-tabular">
              <span className="font-medium text-fg-muted">{total.toLocaleString()}</span> candidates
            </span>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {canCreate && (
            <Button size="sm" onClick={() => dispatch(openDialog({ kind: 'create' }))}>
              <Plus className="size-3.5" /> Add candidate
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5">
        <SummaryCard label="Total" icon={CircleDot} tone="brand" value={summary.data?.total} loading={summary.isLoading} />
        <SummaryCard label="Open" icon={Clock} tone="warning" value={summary.data?.open} loading={summary.isLoading} />
        <SummaryCard label="Shortlisted" icon={CheckCircle2} tone="info" value={summary.data?.shortlisted} loading={summary.isLoading} />
        <SummaryCard label="Hired" icon={UserPlus2} tone="success" value={summary.data?.hired} loading={summary.isLoading} />
        <SummaryCard label="Rejected" icon={X} tone="danger" value={summary.data?.rejected} loading={summary.isLoading} />
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <div className="relative min-w-[260px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search name / email / phone…"
            aria-label="Search candidates"
            className="h-8 w-full rounded-lg bg-elevated pl-9 pr-8 text-[12.5px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          />
          {searchInput && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setSearchInput('');
                dispatch(setFilter({ key: 'search', value: '' }));
              }}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-5 items-center justify-center rounded text-fg-subtle hover:bg-surface hover:text-fg"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
        <FilterPill
          icon={Tag}
          label="Status"
          value={statusLabel}
          onClear={() => dispatch(setFilter({ key: 'status', value: '' }))}
          popover={
            <RadioPicker
              title="Status"
              options={CANDIDATE_STATUSES}
              value={filters.status}
              onChange={(v) => dispatch(setFilter({ key: 'status', value: (v || '') as '' | CandidateStatus }))}
            />
          }
        />
        <FilterPill
          icon={BriefcaseBusiness}
          label="Designation"
          value={designationLabel}
          onClear={() => dispatch(setFilter({ key: 'designationId', value: '' }))}
          popover={
            <RadioPicker
              title="Designation"
              options={designationOptions}
              value={filters.designationId}
              onChange={(v) => dispatch(setFilter({ key: 'designationId', value: v || '' }))}
            />
          }
        />
        <FilterPill
          icon={MapPin}
          label="Location"
          value={locationLabel}
          onClear={() => dispatch(setFilter({ key: 'locationId', value: '' }))}
          popover={
            <RadioPicker
              title="Location"
              options={locationOptions}
              value={filters.locationId}
              onChange={(v) => dispatch(setFilter({ key: 'locationId', value: v || '' }))}
            />
          }
        />
        <button
          type="button"
          onClick={() => dispatch(setFilter({ key: 'onlyOpen', value: !filters.onlyOpen }))}
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium transition-colors',
            filters.onlyOpen
              ? 'bg-accent-cyan/10 text-accent-cyan ring-1 ring-inset ring-accent-cyan/30'
              : 'text-fg-muted hover:bg-surface hover:text-fg',
          )}
        >
          Open only
        </button>
        {hasFilters && (
          <button
            type="button"
            onClick={clearAll}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[12.5px] font-medium text-fg-muted transition-colors hover:bg-surface hover:text-fg"
          >
            <X className="size-3.5" /> Clear
          </button>
        )}
      </div>

      {/* Quick-filter preset chips — one-click status scans mirroring
          the KPI cards above. Pure derived state on the Redux `status`
          filter, so toggling a chip (or the Status pill) keeps them in
          sync and Clear resets them. "Open" is intentionally omitted —
          the "Open only" toggle already covers it. */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-fg-subtle">
          Quick filters
        </span>
        {([
          { id: 'shortlisted', label: 'Shortlisted', tone: 'amber' },
          { id: 'hired', label: 'Hired', tone: 'emerald' },
          { id: 'rejected', label: 'Rejected', tone: 'rose' },
        ] as const).map((p) => (
          <PresetChip
            key={p.id}
            label={p.label}
            active={filters.status === p.id}
            onToggle={() =>
              dispatch(
                setFilter({
                  key: 'status',
                  value: filters.status === p.id ? '' : p.id,
                }),
              )
            }
            tone={p.tone}
            title={`Only ${p.label.toLowerCase()} candidates`}
          />
        ))}
      </div>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[22%] pl-4">Name</TableHead>
              <TableHead className="w-[18%]">Designation</TableHead>
              <TableHead className="w-[14%]">Location</TableHead>
              <TableHead className="w-[10%]">City</TableHead>
              <TableHead className="w-[10%]">Interviews</TableHead>
              <TableHead className="w-[12%]">Status</TableHead>
              <TableHead className="w-[140px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.isLoading &&
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-6 w-40" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-28" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-20" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-12" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
            {!query.isLoading &&
              rows.map((r) => (
                <CandidateRow
                  key={r.id}
                  c={r}
                  canEdit={canEdit}
                  canStatusUpdate={canStatusUpdate}
                  canConvert={canConvert}
                  canDelete={canDelete}
                  onStatus={(status) => statusMut.mutate({ id: r.id, status })}
                />
              ))}
          </TableBody>
        </Table>

        {!query.isLoading && rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <UserPlus2 className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">
              {hasFilters ? 'No candidates match your filters' : 'No candidates yet'}
            </h3>
          </div>
        )}

        {query.error && (
          <div className="border-t border-hairline bg-danger-soft px-4 py-3 text-[12.5px] text-danger">
            Couldn't load candidates: {(query.error as Error).message}
          </div>
        )}

        {!!meta && rows.length > 0 && (
          <div className="flex flex-col items-center justify-between gap-3 border-t border-hairline px-4 py-3 sm:flex-row">
            <div className="flex items-center gap-2 text-[12.5px] text-fg-muted">
              <span>Rows per page</span>
              <Select
                value={String(perPage)}
                onChange={(e) => dispatch(setPerPage(Number(e.target.value)))}
                className="h-8 w-20"
              >
                {PAGE_SIZE_OPTIONS.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </Select>
              <span className="ml-2">
                {(page - 1) * perPage + 1}–{Math.min(page * perPage, total)} of {total.toLocaleString()}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <Button variant="secondary" size="sm" disabled={page <= 1 || query.isFetching} onClick={() => dispatch(setPage(page - 1))}>
                <ChevronLeft className="size-3.5" /> Prev
              </Button>
              <div className="px-2 text-[12.5px] text-fg-muted">
                Page <span className="font-medium text-fg">{page}</span> of {totalPages}
              </div>
              <Button variant="secondary" size="sm" disabled={page >= totalPages || query.isFetching} onClick={() => dispatch(setPage(page + 1))}>
                Next <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        )}
      </Card>

      {dialog.kind === 'create' && (
        <RecruitmentFormDialog
          mode="create"
          open
          onOpenChange={(o) => !o && dispatch(closeDialog())}
        />
      )}
      {dialog.kind === 'edit' && (
        <RecruitmentFormDialog
          mode="edit"
          candidateId={dialog.candidateId}
          open
          onOpenChange={(o) => !o && dispatch(closeDialog())}
        />
      )}
      {dialog.kind === 'detail' && (
        <RecruitmentDetailDialog
          candidateId={dialog.candidateId}
          open
          onOpenChange={(o) => !o && dispatch(closeDialog())}
          canConvert={canConvert}
          onConvertRequested={(id, name) =>
            dispatch(openDialog({ kind: 'convert', candidateId: id, candidateName: name }))
          }
        />
      )}
      {dialog.kind === 'convert' && (
        <RecruitmentConvertDialog
          candidateId={dialog.candidateId}
          open
          onOpenChange={(o) => !o && dispatch(closeDialog())}
        />
      )}

      {/* Delete confirm */}
      <Dialog
        open={dialog.kind === 'delete'}
        onOpenChange={(o) => !o && !deleteMut.isPending && dispatch(closeDialog())}
      >
        <DialogContent className="max-w-md p-0 overflow-hidden">
          {dialog.kind === 'delete' && (
            <>
              <DialogHero
                icon={Trash2}
                tone="danger"
                title="Delete candidate?"
                description={<><span className="font-medium text-fg">{dialog.candidateName}</span> will be soft-deleted. Converted candidates can't be deleted.</>}
              />
              {deleteMut.error && (
                <div role="alert" className="mx-5 mt-3 rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
                  {(deleteMut.error as ApiError).message}
                </div>
              )}
              <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
                <Button variant="secondary" size="sm" onClick={() => dispatch(closeDialog())} disabled={deleteMut.isPending}>
                  Cancel
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => deleteMut.mutate(dialog.candidateId)}
                  disabled={deleteMut.isPending}
                >
                  {deleteMut.isPending && <Loader2 className="size-4 animate-spin" />}
                  Delete
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CandidateRow({
  c,
  canEdit,
  canStatusUpdate,
  canConvert,
  canDelete,
  onStatus,
}: {
  c: RecruitmentCandidate;
  canEdit: boolean;
  canStatusUpdate: boolean;
  canConvert: boolean;
  canDelete: boolean;
  onStatus: (s: CandidateStatus) => void;
}) {
  const dispatch = useAppDispatch();
  const isConverted = !!c.converted_user_id;

  return (
    <TableRow className="group">
      <TableCell className="py-2.5 pl-4">
        <div className="flex items-center gap-3">
          <UserAvatar className="size-8 shrink-0" name={c.name} />
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => dispatch(openDialog({ kind: 'detail', candidateId: c.id }))}
              className="block max-w-full cursor-pointer truncate text-start text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan-hover hover:underline focus-visible:outline-none focus-visible:underline"
            >
              {c.name}
            </button>
            <div className="mt-0.5 flex items-center gap-x-1.5 whitespace-nowrap text-[11px] text-fg-subtle">
              {c.email && <span className="truncate">{c.email}</span>}
              {c.email && c.phone && <span className="text-fg-subtle/40">·</span>}
              {c.phone && <PhoneLink phone={c.phone} search="" />}
              {!c.email && !c.phone && <span>—</span>}
            </div>
          </div>
        </div>
      </TableCell>
      <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
        {c.designation?.name ?? '—'}
      </TableCell>
      <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
        {c.location?.name ?? '—'}
      </TableCell>
      <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
        <span className="inline-flex items-center gap-1">
          <Building2 className="size-3 text-fg-subtle" />
          {c.city?.name ?? '—'}
        </span>
      </TableCell>
      <TableCell className="py-2.5 text-[12.5px] text-fg-muted nums-tabular">
        {c.interviews_count ?? 0}
      </TableCell>
      <TableCell className="py-2.5">
        {canStatusUpdate && !isConverted ? (
          <StatusDropdown current={c.status} onChange={onStatus} />
        ) : (
          <StatusBadge status={c.status} label={c.status_label} />
        )}
      </TableCell>
      <TableCell className="py-2.5 pr-3 text-end">
        <div className="flex items-center justify-end gap-0.5">
          <RowIcon
            icon={Eye}
            label="View"
            onClick={() => dispatch(openDialog({ kind: 'detail', candidateId: c.id }))}
          />
          {c.has_cv && (
            <RowIcon
              icon={FileText}
              label="CV"
              onClick={() => dispatch(openDialog({ kind: 'detail', candidateId: c.id }))}
            />
          )}
          {canEdit && (
            <RowIcon
              icon={Pencil}
              label="Edit"
              onClick={() => dispatch(openDialog({ kind: 'edit', candidateId: c.id }))}
            />
          )}
          {canConvert && !isConverted && (
            <RowIcon
              icon={UserPlus2}
              label="Convert"
              onClick={() =>
                dispatch(openDialog({ kind: 'convert', candidateId: c.id, candidateName: c.name }))
              }
            />
          )}
          {canDelete && !isConverted && (
            <RowIcon
              icon={Trash2}
              label="Delete"
              destructive
              onClick={() =>
                dispatch(openDialog({ kind: 'delete', candidateId: c.id, candidateName: c.name }))
              }
            />
          )}
        </div>
      </TableCell>
    </TableRow>
  );
}

function StatusDropdown({
  current,
  onChange,
}: {
  current: CandidateStatus;
  onChange: (next: CandidateStatus) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
        >
          <StatusBadge status={current} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {CANDIDATE_STATUSES.map((s) => (
          <DropdownMenuItem key={s.id} onSelect={() => onChange(s.id)}>
            {s.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function StatusBadge({ status, label }: { status: CandidateStatus; label?: string }) {
  const variant = STATUS_VARIANT[status] ?? 'neutral';
  const fallback = CANDIDATE_STATUSES.find((s) => s.id === status)?.name ?? status;
  return (
    <Badge variant={variant} dot>
      {label || fallback}
    </Badge>
  );
}

const STATUS_VARIANT: Record<string, 'success' | 'warning' | 'danger' | 'neutral' | 'accent' | 'brand'> = {
  scheduled: 'accent',
  in_review: 'accent',
  shortlisted: 'brand',
  on_hold: 'warning',
  offer: 'success',
  hired: 'success',
  offer_declined: 'danger',
  rejected: 'danger',
  blacklisted: 'neutral',
};

function RowIcon({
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

function SummaryCard({
  label,
  value,
  icon: Icon,
  tone,
  loading,
}: {
  label: string;
  value: number | undefined;
  icon: typeof Eye;
  tone: 'warning' | 'success' | 'danger' | 'neutral' | 'brand' | 'info';
  loading?: boolean;
}) {
  const toneCls = {
    warning: 'bg-warning-soft text-warning',
    success: 'bg-success-soft text-success',
    danger: 'bg-danger-soft text-danger',
    neutral: 'bg-surface text-fg-muted',
    brand: 'bg-accent-cyan/10 text-accent-cyan',
    info: 'bg-info-soft text-info',
  }[tone];
  return (
    <Card className="flex items-center gap-3 px-3 py-2.5">
      <div className={cn('flex size-8 items-center justify-center rounded-lg', toneCls)}>
        <Icon className="size-4" />
      </div>
      <div className="min-w-0">
        <div className="text-[11px] font-medium uppercase tracking-wide text-fg-subtle">{label}</div>
        {loading ? (
          <Skeleton className="mt-0.5 h-5 w-10" />
        ) : (
          <div className="text-[16px] font-semibold nums-tabular text-fg">
            {(value ?? 0).toLocaleString()}
          </div>
        )}
      </div>
    </Card>
  );
}
