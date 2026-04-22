import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import {
  AlertTriangle,
  CalendarClock,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { FilterPill, RadioPicker } from '@/components/filters/filter-pill';
import { DateRangePicker, formatDateRangeLabel } from '@/components/filters/date-range-picker';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { BusinessClosureFormDialog } from '@/components/business-closures/business-closure-form-dialog';
import type {
  ClosureDatatableResponse,
  LocationOption,
} from '@/components/business-closures/types';
import { useAppDispatch, useAppSelector } from '@/store';
import {
  clearFilters,
  closeDialog,
  openDialog,
  setDateRange,
  setFilter,
  setPage,
  setPerPage,
} from '@/store/business-closures-slice';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

export default function BusinessClosuresPage() {
  const qc = useQueryClient();
  const dispatch = useAppDispatch();
  const { filters, page, perPage, sort, dialog } = useAppSelector((s) => s.businessClosures);
  const { has } = usePermissions();

  const canManage = has('business_closures_manage');

  const [titleInput, setTitleInput] = useState(filters.title);
  useEffect(() => {
    const t = setTimeout(() => {
      if (titleInput !== filters.title) {
        dispatch(setFilter({ key: 'title', value: titleInput.trim() }));
      }
    }, 300);
    return () => clearTimeout(t);
  }, [titleInput, filters.title, dispatch]);

  const query = useQuery({
    queryKey: [
      'business-closures',
      'datatable',
      page,
      perPage,
      filters.title,
      filters.locationId,
      filters.startDate,
      filters.endDate,
      sort.field,
      sort.dir,
    ],
    placeholderData: keepPreviousData,
    enabled: canManage,
    queryFn: () =>
      api.post<ClosureDatatableResponse>(
        '/api/business-closures/datatable',
        {
          pagination: { page, perpage: perPage },
          sort: { field: sort.field, sort: sort.dir },
          query: {
            ...(filters.title ? { title: filters.title } : {}),
            ...(filters.locationId ? { location_id: filters.locationId } : {}),
            ...(filters.startDate ? { start_date: filters.startDate } : {}),
            ...(filters.endDate ? { end_date: filters.endDate } : {}),
          },
        },
        { raw: true },
      ),
  });

  const rows = query.data?.data ?? [];
  const meta = query.data?.meta;
  const total = meta?.total ?? 0;
  const totalPages = meta?.pages ?? 1;
  const perms = query.data?.permissions ?? {};

  const canCreate = canManage && perms.create !== false;
  const canEdit = canManage && perms.edit !== false;
  const canDelete = canManage && perms.delete !== false;

  const locationOptions: LocationOption[] = query.data?.filter_values?.locations ?? [];
  const locationPickerOptions = useMemo(
    () => locationOptions.map((l) => ({ id: String(l.id), name: l.name })),
    [locationOptions],
  );
  const locationLabel = locationPickerOptions.find((o) => o.id === filters.locationId)?.name;

  const hasFilters =
    !!filters.title || !!filters.locationId || !!filters.startDate || !!filters.endDate;

  const deleteMut = useMutation({
    mutationFn: (id: number) => api.delete(`/api/business-closures/${id}`),
    onSuccess: () => {
      toast.success('Closure deleted.');
      dispatch(closeDialog());
      qc.invalidateQueries({ queryKey: ['business-closures'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not delete closure'),
  });

  const clearAll = () => {
    setTitleInput('');
    dispatch(clearFilters());
  };

  if (!canManage) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Business Closed Periods</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to view business closures.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight">Business Closed Periods</h1>
          {total > 0 && (
            <span className="text-[13px] text-fg-subtle nums-tabular">
              <span className="font-medium text-fg-muted">{total.toLocaleString()}</span> total
            </span>
          )}
        </div>
        {canCreate && (
          <Button size="sm" className="ml-auto" onClick={() => dispatch(openDialog({ kind: 'create' }))}>
            <Plus className="size-3.5" /> Add closure
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <div className="relative min-w-[260px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <input
            type="search"
            value={titleInput}
            onChange={(e) => setTitleInput(e.target.value)}
            placeholder="Search title…"
            aria-label="Search closures"
            className="h-8 w-full rounded-lg bg-elevated pl-9 pr-8 text-[12.5px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          />
          {titleInput && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setTitleInput('');
                dispatch(setFilter({ key: 'title', value: '' }));
              }}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-5 items-center justify-center rounded text-fg-subtle hover:bg-surface hover:text-fg"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
        <FilterPill
          icon={MapPin}
          label="Location"
          value={locationLabel}
          onClear={() => dispatch(setFilter({ key: 'locationId', value: '' }))}
          popover={
            <RadioPicker
              title="Location"
              options={locationPickerOptions}
              value={filters.locationId}
              onChange={(v) => dispatch(setFilter({ key: 'locationId', value: v || '' }))}
            />
          }
        />
        <FilterPill
          icon={CalendarDays}
          label="Date range"
          value={formatDateRangeLabel(filters.startDate, filters.endDate)}
          onClear={() => dispatch(setDateRange({ from: '', to: '' }))}
          popoverWidth="w-[300px]"
          popover={
            <DateRangePicker
              from={filters.startDate}
              to={filters.endDate}
              presets={['today', 'last7days', 'thisweek', 'thismonth', 'lastmonth']}
              onChange={(from, to) => dispatch(setDateRange({ from, to }))}
            />
          }
        />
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

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[26%] pl-4">Title</TableHead>
              <TableHead className="w-[28%]">Locations</TableHead>
              <TableHead className="w-[14%]">Start</TableHead>
              <TableHead className="w-[14%]">End</TableHead>
              <TableHead className="w-[14%]">Created by</TableHead>
              <TableHead className="w-[110px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.isLoading &&
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-40" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-48" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-20" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
            {!query.isLoading &&
              rows.map((r) => (
                <TableRow key={r.id} className="group">
                  <TableCell className="py-2.5 pl-4">
                    <div className="flex items-center gap-2">
                      <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent-cyan/10 text-accent-cyan">
                        <CalendarClock className="size-3.5" />
                      </div>
                      <span className="truncate text-[13px] font-medium text-fg">{r.title}</span>
                    </div>
                  </TableCell>
                  <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
                    <LocationsCell text={r.locations} />
                  </TableCell>
                  <TableCell className="py-2.5 text-[12.5px] text-fg-muted">{r.start_date}</TableCell>
                  <TableCell className="py-2.5 text-[12.5px] text-fg-muted">{r.end_date}</TableCell>
                  <TableCell className="py-2.5 text-[12.5px] text-fg-muted">{r.created_by}</TableCell>
                  <TableCell className="py-2.5 pr-3 text-end">
                    <div className="flex items-center justify-end gap-0.5">
                      {canEdit && (
                        <RowIcon
                          icon={Pencil}
                          label="Edit"
                          onClick={() => dispatch(openDialog({ kind: 'edit', id: r.id }))}
                        />
                      )}
                      {canDelete && (
                        <RowIcon
                          icon={Trash2}
                          label="Delete"
                          destructive
                          onClick={() => dispatch(openDialog({ kind: 'delete', id: r.id, title: r.title }))}
                        />
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
          </TableBody>
        </Table>

        {!query.isLoading && rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <CalendarClock className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">
              {hasFilters ? 'No closures match your filters' : 'No closures recorded yet'}
            </h3>
            {!hasFilters && canCreate && (
              <Button className="mt-3" size="sm" onClick={() => dispatch(openDialog({ kind: 'create' }))}>
                <Plus className="size-3.5" /> Add your first closure
              </Button>
            )}
          </div>
        )}

        {query.error && (
          <div className="border-t border-hairline bg-danger-soft px-4 py-3 text-[12.5px] text-danger">
            Couldn't load closures: {(query.error as Error).message}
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
        <BusinessClosureFormDialog
          mode="create"
          open
          onOpenChange={(o) => !o && dispatch(closeDialog())}
        />
      )}
      {dialog.kind === 'edit' && (
        <BusinessClosureFormDialog
          mode="edit"
          closureId={dialog.id}
          open
          onOpenChange={(o) => !o && dispatch(closeDialog())}
        />
      )}

      <Dialog
        open={dialog.kind === 'delete'}
        onOpenChange={(o) => !o && !deleteMut.isPending && dispatch(closeDialog())}
      >
        <DialogContent className="max-w-md">
          {dialog.kind === 'delete' && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <span className="flex size-8 items-center justify-center rounded-full bg-danger-soft text-danger">
                    <AlertTriangle className="size-4" />
                  </span>
                  Delete closure?
                </DialogTitle>
                <DialogDescription>
                  <span className="font-medium text-fg">{dialog.title}</span> will be permanently deleted.
                </DialogDescription>
              </DialogHeader>
              {deleteMut.error && (
                <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
                  {(deleteMut.error as ApiError).message}
                </div>
              )}
              <DialogFooter>
                <Button variant="secondary" size="sm" onClick={() => dispatch(closeDialog())} disabled={deleteMut.isPending}>
                  Cancel
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => deleteMut.mutate(dialog.id)}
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

function LocationsCell({ text }: { text: string }) {
  if (!text || text === '-') return <span className="text-fg-subtle">—</span>;
  if (text === 'All Locations') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-brand-blue/10 px-2 py-0.5 text-[11px] font-medium text-brand-blue">
        <MapPin className="size-3" /> All locations
      </span>
    );
  }
  // Comma-joined names; cap overflow visually.
  const parts = text.split(',').map((p) => p.trim()).filter(Boolean);
  const shown = parts.slice(0, 2).join(', ');
  const rest = parts.length - 2;
  return (
    <span className="inline-flex items-center gap-1">
      <MapPin className="size-3 text-fg-subtle" />
      <span className="truncate">{shown}</span>
      {rest > 0 && <span className="text-fg-subtle">+{rest}</span>}
    </span>
  );
}

function RowIcon({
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
