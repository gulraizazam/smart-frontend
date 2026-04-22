import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  AtSign,
  Building2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  KeyRound,
  Loader2,
  Pencil,
  Phone,
  Plus,
  Power,
  PowerOff,
  Search,
  Shield,
  Stethoscope,
  Tag,
  Trash2,
  Users as UsersIcon,
  X,
} from 'lucide-react';
import { ComboPicker, FilterPill, RadioPicker } from '@/components/filters/filter-pill';
import {
  DateRangePicker,
  formatDateRangeLabel,
} from '@/components/filters/date-range-picker';
import { TextFilterEditor } from '@/components/filters/text-filter-editor';
import { AddFilterMenu } from '@/components/filters/add-filter-menu';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatPhone, initials } from '@/lib/format';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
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
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { DoctorFormDialog } from '@/components/doctors/doctor-form-dialog';
import { DoctorPasswordDialog } from '@/components/doctors/doctor-password-dialog';
import { DoctorAllocateDialog } from '@/components/doctors/doctor-allocate-dialog';
import type { DoctorsDatatableResponse } from '@/components/doctors/types';
import { useAppDispatch, useAppSelector } from '@/store';
import {
  clearFilters,
  closeDialog,
  hideSecondary,
  openDialog,
  revealSecondary,
  setCreatedAtRange,
  setFilter,
  setPage,
  setPerPage,
  setSearch,
  setSort,
} from '@/store/doctors-slice';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

export default function DoctorsPage() {
  const qc = useQueryClient();
  const dispatch = useAppDispatch();
  const { filters, page, perPage, sort, dialog, revealed } = useAppSelector((s) => s.doctors);
  const { has } = usePermissions();

  const [searchInput, setSearchInput] = useState(filters.search);
  useEffect(() => {
    const t = setTimeout(() => {
      if (searchInput !== filters.search) dispatch(setSearch(searchInput.trim()));
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput, filters.search, dispatch]);

  // `created_at` goes on the wire as a single "YYYY-MM-DD - YYYY-MM-DD" string
  // — see ParsesDateRange::parseDateRangeAsCarbonDay on the backend, which
  // splits on ' - '.
  const createdAtParam =
    filters.createdAtFrom && filters.createdAtTo
      ? `${filters.createdAtFrom} - ${filters.createdAtTo}`
      : '';

  const query = useQuery({
    queryKey: [
      'doctors',
      'datatable',
      page,
      perPage,
      filters.search,
      filters.email,
      filters.phone,
      filters.gender,
      filters.roleId,
      filters.status,
      createdAtParam,
      sort.field,
      sort.dir,
    ],
    placeholderData: keepPreviousData,
    queryFn: () =>
      api.post<DoctorsDatatableResponse>(
        '/api/doctors/datatable',
        {
          pagination: { page, perpage: perPage },
          sort: { field: sort.field, sort: sort.dir },
          query: {
            search: {
              ...(filters.search ? { name: filters.search } : {}),
              ...(filters.email ? { email: filters.email } : {}),
              ...(filters.phone ? { phone: filters.phone } : {}),
              ...(filters.gender ? { gender: filters.gender } : {}),
              ...(filters.roleId ? { role_id: filters.roleId } : {}),
              ...(filters.status ? { status: filters.status } : {}),
              ...(createdAtParam ? { created_at: createdAtParam } : {}),
            },
          },
        },
        { raw: true },
      ),
  });

  const rows = query.data?.data ?? [];
  const meta = query.data?.meta;
  const total = meta?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const perms = query.data?.permissions ?? {};
  const filterValues = query.data?.filter_values;

  const roleOptions = useMemo(
    () => lookupToOptions(filterValues?.roles),
    [filterValues?.roles],
  );
  const statusOptions = useMemo(
    () => lookupToOptions(filterValues?.status ?? { '1': 'Active', '0': 'Inactive' }),
    [filterValues?.status],
  );

  const canCreate = has('doctors_create');
  const canEdit = perms.edit !== false;
  const canDelete = perms.delete !== false;
  const canChangePassword = perms.change_password !== false;
  const canToggleStatus = perms.active !== false || perms.inactive !== false;
  const canAllocate = has('doctors_allocate') && perms.allocate !== false;
  const canViewContact = perms.contact !== false;

  const hasFilters =
    !!filters.search ||
    !!filters.email ||
    !!filters.phone ||
    !!filters.gender ||
    !!filters.roleId ||
    !!filters.status ||
    !!createdAtParam ||
    revealed.length > 0;

  const deleteMut = useMutation({
    mutationFn: (id: number) => api.delete(`/api/doctors/${id}`),
    onSuccess: () => {
      toast.error('Doctor deleted');
      dispatch(closeDialog());
      qc.invalidateQueries({ queryKey: ['doctors', 'datatable'] });
    },
    onError: (err) => {
      toast.error((err as ApiError).message || 'Could not delete doctor');
    },
  });

  const statusMut = useMutation({
    mutationFn: (vars: { id: number; status: 0 | 1 }) =>
      api.post('/api/doctors/status', vars),
    onSuccess: (_data, vars) => {
      if (vars.status === 1) toast.success('Doctor activated');
      else toast.error('Doctor deactivated');
      dispatch(closeDialog());
      qc.invalidateQueries({ queryKey: ['doctors', 'datatable'] });
    },
    onError: (err) => {
      toast.error((err as ApiError).message || 'Could not update status');
    },
  });

  const onSort = (field: 'name' | 'email' | 'created_at') => {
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

  const roleLabel = roleOptions.find((o) => o.id === filters.roleId)?.name;

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight">Doctors</h1>
          {total > 0 && (
            <span className="text-[13px] text-fg-subtle nums-tabular">
              <span className="font-medium text-fg-muted">{total.toLocaleString()}</span> total
            </span>
          )}
        </div>
        {canCreate && (
          <div className="ml-auto flex items-center gap-1.5">
            <div className="hidden h-5 w-px bg-hairline mr-1 sm:block" aria-hidden />
            <Button size="sm" onClick={() => dispatch(openDialog({ kind: 'create' }))}>
              <Plus className="size-3.5" /> Add doctor
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <div className="relative min-w-[220px] flex-1 basis-[260px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by name…"
            aria-label="Search doctors"
            className="h-9 w-full rounded-lg bg-elevated pl-9 pr-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          />
        </div>
        <FilterPill
          icon={Tag}
          label="Status"
          value={statusOptions.find((o) => o.id === filters.status)?.name}
          onClear={() => dispatch(setFilter({ key: 'status', value: '' }))}
          popover={
            <RadioPicker
              title="Status"
              options={statusOptions}
              value={filters.status}
              onChange={(v) =>
                dispatch(setFilter({ key: 'status', value: (v || '') as '' | '0' | '1' }))
              }
            />
          }
        />
        <FilterPill
          icon={UsersIcon}
          label="Gender"
          value={filters.gender === '1' ? 'Male' : filters.gender === '2' ? 'Female' : undefined}
          onClear={() => dispatch(setFilter({ key: 'gender', value: '' }))}
          popover={
            <RadioPicker
              title="Gender"
              options={[
                { id: '1', name: 'Male' },
                { id: '2', name: 'Female' },
              ]}
              value={filters.gender}
              onChange={(v) =>
                dispatch(setFilter({ key: 'gender', value: (v || '') as '' | '1' | '2' }))
              }
            />
          }
        />
        <FilterPill
          icon={Shield}
          label="Role"
          value={roleLabel}
          onClear={() => dispatch(setFilter({ key: 'roleId', value: '' }))}
          popover={
            <ComboPicker
              title="Role"
              options={roleOptions}
              value={filters.roleId}
              onChange={(v) => dispatch(setFilter({ key: 'roleId', value: v }))}
            />
          }
        />

        {/* Secondary filters added via "+ Add filter". Insertion order
            preserved by the slice so pills stay where the user put them. */}
        {revealed.includes('phone') && (
          <FilterPill
            icon={Phone}
            label="Phone"
            value={filters.phone || undefined}
            removable
            onRemove={() => dispatch(hideSecondary('phone'))}
            onClear={() => dispatch(setFilter({ key: 'phone', value: '' }))}
            popover={
              <TextFilterEditor
                title="Phone"
                value={filters.phone}
                onSubmit={(v) => dispatch(setFilter({ key: 'phone', value: v }))}
                placeholder="e.g. 0314 115 0209"
                inputMode="tel"
              />
            }
          />
        )}
        {revealed.includes('email') && (
          <FilterPill
            icon={AtSign}
            label="Email"
            value={filters.email || undefined}
            removable
            onRemove={() => dispatch(hideSecondary('email'))}
            onClear={() => dispatch(setFilter({ key: 'email', value: '' }))}
            popover={
              <TextFilterEditor
                title="Email"
                value={filters.email}
                onSubmit={(v) => dispatch(setFilter({ key: 'email', value: v }))}
                placeholder="name@example.com"
                inputMode="email"
              />
            }
          />
        )}
        {revealed.includes('createdAt') && (
          <FilterPill
            icon={Calendar}
            label="Created"
            value={formatDateRangeLabel(filters.createdAtFrom, filters.createdAtTo)}
            removable
            onRemove={() => dispatch(hideSecondary('createdAt'))}
            onClear={() => dispatch(setCreatedAtRange({ from: '', to: '' }))}
            popoverWidth="w-[300px]"
            popover={
              <DateRangePicker
                from={filters.createdAtFrom}
                to={filters.createdAtTo}
                presets={['today', 'yesterday', 'last7days', 'thisweek', 'thismonth', 'lastmonth']}
                onChange={(from, to) => dispatch(setCreatedAtRange({ from, to }))}
              />
            }
          />
        )}

        <AddFilterMenu
          items={[
            { key: 'phone', label: 'Phone', icon: Phone },
            { key: 'email', label: 'Email', icon: AtSign },
            { key: 'createdAt', label: 'Created date', icon: Calendar },
          ]}
          revealed={revealed}
          onAdd={(k) => dispatch(revealSecondary(k))}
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
        <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow className="border-b border-hairline">
                <TableHead className="w-[28%] pl-4">
                  <SortHeader label="Name" field="name" current={sort.field} dir={sort.dir} onSort={onSort} />
                </TableHead>
                <TableHead className="w-[22%]">
                  <SortHeader label="Email" field="email" current={sort.field} dir={sort.dir} onSort={onSort} />
                </TableHead>
                <TableHead className="w-[16%]">Phone</TableHead>
                <TableHead className="w-[16%]">Roles</TableHead>
                <TableHead className="w-[10%]">Status</TableHead>
                <TableHead className="w-[140px] pr-3 text-end" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {query.isLoading &&
                Array.from({ length: 8 }).map((_, i) => (
                  <TableRow key={`sk-${i}`}>
                    <TableCell className="py-2.5 pl-4">
                      <Skeleton className="h-9 w-full max-w-[220px]" />
                    </TableCell>
                    <TableCell className="py-2.5"><Skeleton className="h-4 w-40" /></TableCell>
                    <TableCell className="py-2.5"><Skeleton className="h-4 w-28" /></TableCell>
                    <TableCell className="py-2.5"><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
                    <TableCell className="py-2.5"><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                    <TableCell />
                  </TableRow>
                ))}
              {!query.isLoading &&
                rows.map((d) => {
                  const isActive = !!d.active;
                  return (
                    <TableRow key={d.id} className="group">
                      <TableCell className="py-2.5 pl-4">
                        <div className="flex items-center gap-3">
                          <Avatar className="size-8 shrink-0">
                            <AvatarFallback>{initials(d.name)}</AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <Stethoscope className="size-3 text-fg-subtle" />
                              <div className="truncate text-[13px] font-medium text-fg">
                                {d.name || 'Unnamed doctor'}
                              </div>
                            </div>
                            <div className="text-[11px] text-fg-subtle nums-tabular">ID {d.id}</div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
                        <span className="truncate">{d.email}</span>
                      </TableCell>
                      <TableCell className="py-2.5 text-[12.5px] text-fg-muted nums-tabular">
                        {canViewContact ? (
                          d.phone ? (
                            <span className="inline-flex items-center gap-1">
                              <Phone className="size-3" /> {formatPhone(d.phone)}
                            </span>
                          ) : (
                            '—'
                          )
                        ) : (
                          <span className="italic text-fg-subtle">hidden</span>
                        )}
                      </TableCell>
                      <TableCell className="py-2.5">
                        <div className="flex flex-wrap gap-1">
                          {d.roles.length === 0 ? (
                            <span className="text-[12px] text-fg-subtle">—</span>
                          ) : (
                            d.roles.slice(0, 2).map((r) => (
                              <Badge key={r} variant="brand">
                                {r}
                              </Badge>
                            ))
                          )}
                          {d.roles.length > 2 && (
                            <span className="text-[11px] text-fg-subtle">+{d.roles.length - 2}</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="py-2.5">
                        {isActive ? (
                          <Badge variant="success" dot>Active</Badge>
                        ) : (
                          <Badge variant="danger" dot>Inactive</Badge>
                        )}
                      </TableCell>
                      <TableCell className="py-2.5 pr-3 text-end">
                        <div className="flex items-center justify-end gap-0.5">
                          {canAllocate && (
                            <RowIconAction
                              icon={Building2}
                              label="Allocate centres & services"
                              onClick={() =>
                                dispatch(openDialog({ kind: 'allocate', doctorId: d.id, name: d.name }))
                              }
                            />
                          )}
                          {canEdit && (
                            <RowIconAction
                              icon={Pencil}
                              label="Edit"
                              onClick={() => dispatch(openDialog({ kind: 'edit', doctorId: d.id }))}
                            />
                          )}
                          {canChangePassword && (
                            <RowIconAction
                              icon={KeyRound}
                              label="Change password"
                              onClick={() =>
                                dispatch(openDialog({ kind: 'password', doctorId: d.id, name: d.name }))
                              }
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
                                    doctorId: d.id,
                                    name: d.name,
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
                              onClick={() =>
                                dispatch(openDialog({ kind: 'delete', doctorId: d.id, name: d.name }))
                              }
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

        {/* Mobile cards */}
        <div className="divide-y divide-hairline/70 md:hidden">
          {query.isLoading &&
            Array.from({ length: 4 }).map((_, i) => (
              <div key={`m-sk-${i}`} className="p-4">
                <Skeleton className="h-12 w-full" />
              </div>
            ))}
          {!query.isLoading &&
            rows.map((d) => (
              <div key={d.id} className="flex items-center gap-3 p-4">
                <Avatar className="size-10 shrink-0">
                  <AvatarFallback>{initials(d.name)}</AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="truncate text-[14px] font-medium text-fg">{d.name}</div>
                    {d.active ? (
                      <Badge variant="success" dot>Active</Badge>
                    ) : (
                      <Badge variant="danger" dot>Inactive</Badge>
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-[12px] text-fg-subtle">{d.email}</div>
                </div>
              </div>
            ))}
        </div>

        {!query.isLoading && rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <Stethoscope className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">
              {hasFilters ? 'No doctors match your filters' : 'No doctors yet'}
            </h3>
            <p className="mt-1 max-w-xs text-[12.5px] text-fg-muted">
              {hasFilters ? 'Try clearing filters or adjusting your search.' : 'Add your first doctor to get started.'}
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
            Couldn't load doctors: {(query.error as Error).message}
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
                {(page - 1) * perPage + 1}–{Math.min(page * perPage, total)} of{' '}
                {total.toLocaleString()}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1 || query.isFetching}
                onClick={() => dispatch(setPage(page - 1))}
              >
                <ChevronLeft className="size-3.5" /> Prev
              </Button>
              <div className="px-2 text-[12.5px] text-fg-muted">
                Page <span className="font-medium text-fg">{page}</span> of {totalPages}
              </div>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= totalPages || query.isFetching}
                onClick={() => dispatch(setPage(page + 1))}
              >
                Next <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        )}
      </Card>

      <DoctorFormDialog
        mode="create"
        open={dialog.kind === 'create'}
        onOpenChange={(o) => !o && dispatch(closeDialog())}
      />
      <DoctorFormDialog
        mode="edit"
        doctorId={dialog.kind === 'edit' ? dialog.doctorId : undefined}
        open={dialog.kind === 'edit'}
        onOpenChange={(o) => !o && dispatch(closeDialog())}
      />
      {dialog.kind === 'password' && (
        <DoctorPasswordDialog
          doctorId={dialog.doctorId}
          doctorName={dialog.name}
          open
          onOpenChange={(o) => !o && dispatch(closeDialog())}
        />
      )}
      {dialog.kind === 'allocate' && (
        <DoctorAllocateDialog
          doctorId={dialog.doctorId}
          doctorName={dialog.name}
          open
          onOpenChange={(o) => !o && dispatch(closeDialog())}
        />
      )}

      <Dialog
        open={dialog.kind === 'status'}
        onOpenChange={(o) => !o && !statusMut.isPending && dispatch(closeDialog())}
      >
        <DialogContent className="max-w-md">
          {dialog.kind === 'status' && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <span
                    className={cn(
                      'flex size-8 items-center justify-center rounded-full',
                      dialog.nextStatus === 1
                        ? 'bg-success-soft text-success'
                        : 'bg-warning-soft text-warning',
                    )}
                  >
                    {dialog.nextStatus === 1 ? <Power className="size-4" /> : <PowerOff className="size-4" />}
                  </span>
                  {dialog.nextStatus === 1 ? 'Activate doctor?' : 'Deactivate doctor?'}
                </DialogTitle>
                <DialogDescription>
                  <span className="font-medium text-fg">{dialog.name}</span>{' '}
                  {dialog.nextStatus === 1
                    ? 'will be able to sign in and be booked for appointments again.'
                    : "won't be able to sign in or be booked until reactivated."}
                </DialogDescription>
              </DialogHeader>
              {statusMut.error && (
                <div
                  role="alert"
                  className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20"
                >
                  {(statusMut.error as ApiError).message}
                </div>
              )}
              <DialogFooter>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => dispatch(closeDialog())}
                  disabled={statusMut.isPending}
                >
                  Cancel
                </Button>
                <Button
                  variant={dialog.nextStatus === 1 ? 'primary' : 'danger'}
                  size="sm"
                  onClick={() =>
                    statusMut.mutate({ id: dialog.doctorId, status: dialog.nextStatus })
                  }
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

      <Dialog
        open={dialog.kind === 'delete'}
        onOpenChange={(o) => !o && dispatch(closeDialog())}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="flex size-8 items-center justify-center rounded-full bg-danger-soft text-danger">
                <AlertTriangle className="size-4" />
              </span>
              Delete doctor?
            </DialogTitle>
            <DialogDescription>
              {dialog.kind === 'delete' && (
                <>
                  <span className="font-medium text-fg">{dialog.name}</span> will be soft-deleted.{' '}
                </>
              )}
              The server will reject this if the doctor still has future appointments.{' '}
              <span className="font-medium text-danger">This cannot be undone.</span>
            </DialogDescription>
          </DialogHeader>
          {deleteMut.error && (
            <div
              role="alert"
              className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20"
            >
              {(deleteMut.error as ApiError).message}
            </div>
          )}
          <DialogFooter>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => dispatch(closeDialog())}
              disabled={deleteMut.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => dialog.kind === 'delete' && deleteMut.mutate(dialog.doctorId)}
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
  field: 'name' | 'email' | 'created_at';
  current: 'name' | 'email' | 'created_at';
  dir: 'asc' | 'desc';
  onSort: (f: 'name' | 'email' | 'created_at') => void;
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

function lookupToOptions(
  raw: Record<string, string | number> | undefined,
): Array<{ id: string; name: string }> {
  if (!raw) return [];
  return Object.entries(raw)
    .filter(([id]) => id !== '')
    .map(([id, name]) => ({ id: String(id), name: String(name) }));
}
