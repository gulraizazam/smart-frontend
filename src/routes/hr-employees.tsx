import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Briefcase,
  Building2,
  ChevronLeft,
  ChevronRight,
  Eye,
  Loader2,
  Pencil,
  Phone,
  Plus,
  Power,
  PowerOff,
  Search,
  Tag,
  Trash2,
  Users2,
  X,
} from 'lucide-react';
import { ComboPicker, FilterPill, RadioPicker } from '@/components/filters/filter-pill';
import { TextFilterEditor } from '@/components/filters/text-filter-editor';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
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
import { formatPhone, initials } from '@/lib/format';
import type { EmployeeDatatableResponse } from '@/components/hr/employee-types';
import { useAppDispatch, useAppSelector } from '@/store';
import {
  clearFilters,
  closeDialog,
  openDialog,
  setDesignationId,
  setLocationId,
  setPage,
  setPerPage,
  setSearch,
  setSort,
  setStatus,
} from '@/store/hr-employees-slice';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

export default function HrEmployeesPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const dispatch = useAppDispatch();
  const { filters, page, perPage, sort, dialog } = useAppSelector((s) => s.hrEmployees);
  const { has } = usePermissions();

  const [searchInput, setSearchInput] = useState(filters.search);
  useEffect(() => {
    const t = setTimeout(() => {
      if (searchInput !== filters.search) dispatch(setSearch(searchInput.trim()));
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput, filters.search, dispatch]);

  const query = useQuery({
    queryKey: [
      'hr-employees',
      'datatable',
      page,
      perPage,
      filters.search,
      filters.status,
      filters.designationId,
      filters.locationId,
      sort.field,
      sort.dir,
    ],
    placeholderData: keepPreviousData,
    queryFn: () =>
      api.post<EmployeeDatatableResponse>(
        '/api/hr/employees/datatable',
        {
          pagination: { page, perpage: perPage },
          sort: { field: sort.field, sort: sort.dir },
          query: {
            search: {
              ...(filters.search ? { name: filters.search } : {}),
              ...(filters.status ? { status: filters.status } : {}),
              ...(filters.designationId ? { designation_id: filters.designationId } : {}),
              ...(filters.locationId ? { location_id: filters.locationId } : {}),
            },
          },
        },
        { raw: true },
      ),
  });

  // Centre (location) lookup — the HR datatable doesn't expose a locations
  // map in its filter_values, so we borrow the users datatable's lookup.
  // Locations are an account-wide resource so this is a clean reuse, not a
  // cross-module coupling. A single call with perpage=1 keeps the payload
  // small while returning the full filter_values envelope.
  // TODO(backend): extend /api/hr/employees/datatable `filter_values` with
  // `locations` + `designations` so this side-call can go away.
  const locationsLookup = useQuery({
    queryKey: ['hr-employees', 'locations-lookup'],
    queryFn: () =>
      api.post<{ filter_values?: { locations?: Record<string, string> } }>(
        '/api/users/datatable',
        { pagination: { page: 1, perpage: 1 } },
        { raw: true },
      ),
    staleTime: 10 * 60 * 1000,
  });

  const locationOptions = (() => {
    const raw = locationsLookup.data?.filter_values?.locations ?? {};
    return Object.entries(raw).map(([id, name]) => ({ id: String(id), name: String(name) }));
  })();

  // Designation lookup — fetched from the dedicated endpoint. Cached for
  // 5 min since designation names don't change often. Gated on
  // `hr_designations_view` so employees without that permission still see
  // the (degraded) numeric-id pill fallback.
  const designationsLookup = useQuery({
    queryKey: ['hr-designations', 'lookup'],
    queryFn: () =>
      api.get<Array<{ id: number; name: string; active: boolean }>>('/api/hr/designations'),
    enabled: has('hr_designations_view'),
    staleTime: 5 * 60 * 1000,
  });

  const designationOptions = (designationsLookup.data ?? []).map((d) => ({
    id: String(d.id),
    name: d.name,
  }));
  const designationLabel = designationOptions.find((o) => o.id === filters.designationId)?.name;

  const rows = query.data?.data ?? [];
  const meta = query.data?.meta;
  const total = meta?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const perms = query.data?.permissions ?? {};

  const canView = perms.view !== false && has('hr_employees_view');
  const canCreate = has('hr_employees_manage');
  const canEdit = perms.edit !== false && has('hr_employees_manage');
  const canDelete = has('hr_employees_manage');
  const canToggleStatus = has('hr_employees_manage');

  const hasFilters =
    !!filters.search ||
    !!filters.status ||
    !!filters.designationId ||
    !!filters.locationId;

  const locationLabel = locationOptions.find((o) => o.id === filters.locationId)?.name;

  const deleteMut = useMutation({
    mutationFn: (id: number) => api.delete(`/api/hr/employees/${id}`),
    onSuccess: () => {
      toast.error('Employee deleted');
      dispatch(closeDialog());
      qc.invalidateQueries({ queryKey: ['hr-employees', 'datatable'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not delete employee'),
  });

  const statusMut = useMutation({
    mutationFn: (vars: { id: number; status: 0 | 1 }) =>
      api.patch(`/api/hr/employees/${vars.id}/status`, { status: vars.status }),
    onSuccess: (_data, vars) => {
      if (vars.status === 1) toast.success('Employee activated');
      else toast.error('Employee deactivated');
      dispatch(closeDialog());
      qc.invalidateQueries({ queryKey: ['hr-employees', 'datatable'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not update status'),
  });

  const onSort = (field: 'name' | 'email' | 'hire_date' | 'designation' | 'active') => {
    if (sort.field === field) {
      dispatch(setSort({ field, dir: sort.dir === 'asc' ? 'desc' : 'asc' }));
    } else {
      dispatch(setSort({ field, dir: 'asc' }));
    }
  };

  const clearAll = () => {
    setSearchInput('');
    dispatch(clearFilters());
  };

  const statusOptions = [
    { id: '1', name: 'Active' },
    { id: '0', name: 'Inactive' },
  ];
  const statusLabel = statusOptions.find((o) => o.id === filters.status)?.name;

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight">Employees</h1>
          {total > 0 && (
            <span className="text-[13px] text-fg-subtle nums-tabular">
              <span className="font-medium text-fg-muted">{total.toLocaleString()}</span> total
            </span>
          )}
        </div>
        {canCreate && (
          <div className="ml-auto flex items-center gap-1.5">
            <div className="hidden h-5 w-px bg-hairline mr-1 sm:block" aria-hidden />
            <Button size="sm" onClick={() => navigate('/hr/employees/new')}>
              <Plus className="size-3.5" /> Add employee
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {/* Search takes all the spare horizontal space; the pill group
            below is anchored to the right with `ml-auto` so Status /
            Designation / Centre sit at the far edge of the shelf. */}
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by name…"
            aria-label="Search employees"
            className="h-9 w-full rounded-lg bg-elevated pl-9 pr-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          />
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <FilterPill
            icon={Tag}
            label="Status"
            value={statusLabel}
            onClear={() => dispatch(setStatus(''))}
            popover={
              <RadioPicker
                title="Status"
                options={statusOptions}
                value={filters.status}
                onChange={(v) => dispatch(setStatus((v || '') as '' | '0' | '1'))}
              />
            }
          />
          <FilterPill
            icon={Briefcase}
            label="Designation"
            value={
              designationOptions.length > 0
                ? designationLabel
                : filters.designationId
                  ? `ID ${filters.designationId}`
                  : undefined
            }
            onClear={() => dispatch(setDesignationId(''))}
            popover={
              designationOptions.length > 0 ? (
                <ComboPicker
                  title="Designation"
                  options={designationOptions}
                  value={filters.designationId}
                  onChange={(v) => dispatch(setDesignationId(v))}
                />
              ) : (
                <TextFilterEditor
                  title="Designation id"
                  value={filters.designationId}
                  onSubmit={(v) => dispatch(setDesignationId(v))}
                  placeholder="Numeric designation id"
                  inputMode="numeric"
                />
              )
            }
          />
          <FilterPill
            icon={Building2}
            label="Centre"
            value={locationLabel}
            onClear={() => dispatch(setLocationId(''))}
            popover={
              <ComboPicker
                title="Centre"
                options={locationOptions}
                value={filters.locationId}
                onChange={(v) => dispatch(setLocationId(v))}
              />
            }
          />
        </div>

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
              <TableHead className="w-[28%] pl-4">
                <SortHeader label="Name" field="name" current={sort.field} dir={sort.dir} onSort={onSort} />
              </TableHead>
              <TableHead className="w-[22%]">
                <SortHeader label="Email" field="email" current={sort.field} dir={sort.dir} onSort={onSort} />
              </TableHead>
              <TableHead className="w-[14%]">Phone</TableHead>
              <TableHead className="w-[16%]">
                <SortHeader label="Designation" field="designation" current={sort.field} dir={sort.dir} onSort={onSort} />
              </TableHead>
              <TableHead className="w-[10%]">
                <SortHeader label="Hired" field="hire_date" current={sort.field} dir={sort.dir} onSort={onSort} />
              </TableHead>
              <TableHead className="w-[10%]">Status</TableHead>
              <TableHead className="w-[140px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.isLoading &&
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-9 w-full max-w-[220px]" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-40" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-28" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-20" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
            {!query.isLoading &&
              rows.map((e) => {
                const isActive = !!e.active;
                return (
                  <TableRow key={e.id} className="group">
                    <TableCell className="py-2.5 pl-4">
                      <div className="flex items-center gap-3">
                        <Avatar className="size-8 shrink-0">
                          <AvatarFallback>{initials(e.name)}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          {canView ? (
                            <button
                              type="button"
                              onClick={() => navigate(`/hr/employees/${e.id}`)}
                              className="block max-w-full truncate text-start text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan focus-visible:outline-none focus-visible:underline"
                            >
                              {e.name || 'Unnamed'}
                            </button>
                          ) : (
                            <div className="truncate text-[13px] font-medium text-fg">{e.name || 'Unnamed'}</div>
                          )}
                          <div className="text-[11px] text-fg-subtle nums-tabular">ID {e.id}</div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
                      <span className="truncate">{e.email}</span>
                    </TableCell>
                    <TableCell className="py-2.5 text-[12.5px] text-fg-muted nums-tabular">
                      {e.phone ? (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="size-3" /> {formatPhone(e.phone)}
                        </span>
                      ) : (
                        '—'
                      )}
                    </TableCell>
                    <TableCell className="py-2.5 text-[12.5px] text-fg-muted">{e.designation || '—'}</TableCell>
                    <TableCell className="py-2.5 text-[12.5px] text-fg-muted">{e.hire_date || '—'}</TableCell>
                    <TableCell className="py-2.5">
                      {isActive ? (
                        <Badge variant="success" dot>Active</Badge>
                      ) : (
                        <Badge variant="danger" dot>Inactive</Badge>
                      )}
                    </TableCell>
                    <TableCell className="py-2.5 pr-3 text-end">
                      <div className="flex items-center justify-end gap-0.5">
                        {canView && (
                          <RowIconAction
                            icon={Eye}
                            label="View"
                            onClick={() => navigate(`/hr/employees/${e.id}`)}
                          />
                        )}
                        {canEdit && (
                          <RowIconAction
                            icon={Pencil}
                            label="Edit"
                            onClick={() => navigate(`/hr/employees/${e.id}/edit`)}
                          />
                        )}
                        {canToggleStatus && (
                          <RowIconAction
                            icon={isActive ? PowerOff : Power}
                            label={isActive ? 'Deactivate' : 'Activate'}
                            destructive={isActive}
                            onClick={() =>
                              dispatch(
                                openDialog({
                                  kind: 'status',
                                  userId: e.id,
                                  name: e.name,
                                  nextStatus: isActive ? 0 : 1,
                                }),
                              )
                            }
                          />
                        )}
                        {canDelete && (
                          <RowIconAction
                            icon={Trash2}
                            label="Delete"
                            destructive
                            onClick={() => dispatch(openDialog({ kind: 'delete', userId: e.id, name: e.name }))}
                          />
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
          </TableBody>
        </Table>

        {!query.isLoading && rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <Users2 className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">
              {hasFilters ? 'No employees match your filters' : 'No employees yet'}
            </h3>
            <p className="mt-1 max-w-xs text-[12.5px] text-fg-muted">
              {hasFilters ? 'Try clearing filters or adjusting your search.' : 'Add your first employee to get started.'}
            </p>
            {hasFilters && (
              <Button size="sm" variant="secondary" className="mt-4" onClick={clearAll}>
                Clear filters
              </Button>
            )}
          </div>
        )}

        {query.error && (
          <div className="border-t border-hairline bg-danger-soft px-4 py-3 text-[12.5px] text-danger">
            Couldn't load employees: {(query.error as Error).message}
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

      {/* Status confirm */}
      <Dialog
        open={dialog.kind === 'status'}
        onOpenChange={(o) => !o && !statusMut.isPending && dispatch(closeDialog())}
      >
        <DialogContent className="max-w-md">
          {dialog.kind === 'status' && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <span className={cn('flex size-8 items-center justify-center rounded-full', dialog.nextStatus === 1 ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning')}>
                    {dialog.nextStatus === 1 ? <Power className="size-4" /> : <PowerOff className="size-4" />}
                  </span>
                  {dialog.nextStatus === 1 ? 'Activate employee?' : 'Deactivate employee?'}
                </DialogTitle>
                <DialogDescription>
                  <span className="font-medium text-fg">{dialog.name}</span>{' '}
                  {dialog.nextStatus === 1
                    ? 'will be able to sign in again.'
                    : "won't be able to sign in until reactivated."}
                </DialogDescription>
              </DialogHeader>
              {statusMut.error && (
                <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
                  {(statusMut.error as ApiError).message}
                </div>
              )}
              <DialogFooter>
                <Button variant="secondary" size="sm" onClick={() => dispatch(closeDialog())} disabled={statusMut.isPending}>
                  Cancel
                </Button>
                <Button
                  variant={dialog.nextStatus === 1 ? 'primary' : 'danger'}
                  size="sm"
                  onClick={() => statusMut.mutate({ id: dialog.userId, status: dialog.nextStatus })}
                  disabled={statusMut.isPending}
                >
                  {statusMut.isPending && <Loader2 className="size-4 animate-spin" />}
                  {dialog.nextStatus === 1 ? 'Activate' : 'Deactivate'}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Delete confirm */}
      <Dialog open={dialog.kind === 'delete'} onOpenChange={(o) => !o && dispatch(closeDialog())}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="flex size-8 items-center justify-center rounded-full bg-danger-soft text-danger">
                <AlertTriangle className="size-4" />
              </span>
              Delete employee?
            </DialogTitle>
            <DialogDescription>
              {dialog.kind === 'delete' && (
                <>
                  <span className="font-medium text-fg">{dialog.name}</span> will be soft-deleted.{' '}
                </>
              )}
              <span className="font-medium text-danger">This cannot be undone.</span>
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
              onClick={() => dialog.kind === 'delete' && deleteMut.mutate(dialog.userId)}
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

function SortHeader({
  label,
  field,
  current,
  dir,
  onSort,
}: {
  label: string;
  field: 'name' | 'email' | 'hire_date' | 'designation' | 'active';
  current: 'name' | 'email' | 'hire_date' | 'designation' | 'active';
  dir: 'asc' | 'desc';
  onSort: (f: 'name' | 'email' | 'hire_date' | 'designation' | 'active') => void;
}) {
  const active = current === field;
  const Icon = !active ? ArrowUpDown : dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => onSort(field)}
      className={cn(
        'group/sort -mx-1 inline-flex items-center gap-1 rounded px-1 py-0.5 transition-colors',
        'hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue',
        active ? 'text-fg' : 'text-fg-subtle',
      )}
    >
      <span className="text-[11px] font-semibold uppercase tracking-wide">{label}</span>
      <Icon className={cn('size-3 transition-opacity', active ? 'opacity-100' : 'opacity-0 group-hover/sort:opacity-60')} />
    </button>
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
