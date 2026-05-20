import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useDataTable } from '@/lib/use-data-table';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  AtSign,
  Building2,
  Calendar,
  KeyRound,
  Pencil,
  Phone,
  Plus,
  Power,
  PowerOff,
  Shield,
  Stethoscope,
  Tag,
  Trash2,
  Users as UsersIcon,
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
import { formatPhone } from '@/lib/format';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { UserAvatar } from '@/components/ui/user-avatar';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorBox } from '@/components/ui/error-box';
import { Spinner } from '@/components/ui/spinner';
import { RowIconAction } from '@/components/ui/row-icon-action';
import { DataTablePagination } from '@/components/ui/data-table-pagination';
import { DataTableToolbar } from '@/components/ui/data-table-toolbar';
import { PresetChip } from '@/components/ui/preset-chip';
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
import { DoctorFormDialog } from '@/components/doctors/doctor-form-dialog';
import { DoctorPasswordDialog } from '@/components/doctors/doctor-password-dialog';
import { DoctorAllocateDialog } from '@/components/doctors/doctor-allocate-dialog';
import type { DoctorRow, DoctorsListPermissions } from '@/components/doctors/types';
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

  type DoctorsFilterValues = {
    roles?: Record<string, string>;
    gender_array?: Record<string, string>;
    status?: Record<string, string>;
  };

  const dt = useDataTable<DoctorRow, DoctorsListPermissions, DoctorsFilterValues>({
    feature: 'doctors',
    endpoint: '/api/doctors/datatable',
    search: {
      ...(filters.search ? { name: filters.search } : {}),
      ...(filters.email ? { email: filters.email } : {}),
      ...(filters.phone ? { phone: filters.phone } : {}),
      ...(filters.gender ? { gender: filters.gender } : {}),
      ...(filters.roleId ? { role_id: filters.roleId } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(createdAtParam ? { created_at: createdAtParam } : {}),
    },
    filterDeps: [
      filters.search,
      filters.email,
      filters.phone,
      filters.gender,
      filters.roleId,
      filters.status,
      createdAtParam,
    ],
    sort: { field: sort.field, dir: sort.dir },
    pagination: {
      page,
      perPage,
      onPageChange: (p) => dispatch(setPage(p)),
      onPerPageChange: (p) => dispatch(setPerPage(p)),
    },
  });

  const query = dt.query;
  const { rows, meta, total, totalPages, filterValues } = dt;
  const perms = dt.permissions ?? {};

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

      <DataTableToolbar
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        searchPlaceholder="Search by name…"
        searchAriaLabel="Search doctors"
        hasFilters={hasFilters}
        onClearFilters={clearAll}
      >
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
      </DataTableToolbar>

      {/* Quick-filter preset chips — one-click status scans operators
          would otherwise reach for via the Status pill. Pure derived
          state on the Redux `status` filter, so toggling a chip (or the
          pill) keeps them in sync and Clear resets them. Mirrors the
          PresetChip row on Users / Bundles / Discounts. */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-fg-subtle">
          Quick filters
        </span>
        {([
          { id: '1', label: 'Active', tone: 'emerald' },
          { id: '0', label: 'Inactive', tone: 'slate' },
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
            title={`Only ${p.label.toLowerCase()} doctors`}
          />
        ))}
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
                          <UserAvatar className="size-8 shrink-0" name={d.name} />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <Stethoscope className="size-3 text-fg-subtle" />
                              {canEdit ? (
                                <button
                                  type="button"
                                  onClick={() => dispatch(openDialog({ kind: 'edit', doctorId: d.id }))}
                                  className="block max-w-full cursor-pointer truncate text-start text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan focus-visible:outline-none focus-visible:underline"
                                >
                                  {d.name || 'Unnamed doctor'}
                                </button>
                              ) : (
                                <div className="truncate text-[13px] font-medium text-fg">
                                  {d.name || 'Unnamed doctor'}
                                </div>
                              )}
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
                <UserAvatar className="size-10 shrink-0" name={d.name} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    {canEdit ? (
                      <button
                        type="button"
                        onClick={() => dispatch(openDialog({ kind: 'edit', doctorId: d.id }))}
                        className="block min-w-0 flex-1 cursor-pointer truncate text-start text-[14px] font-medium text-fg transition-colors hover:text-accent-cyan focus-visible:outline-none focus-visible:underline"
                      >
                        {d.name}
                      </button>
                    ) : (
                      <div className="truncate text-[14px] font-medium text-fg">{d.name}</div>
                    )}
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
          <ErrorBox className="rounded-none border-t border-hairline">
            Couldn't load doctors: {(query.error as Error).message}
          </ErrorBox>
        )}

        {!!meta && rows.length > 0 && (
          <DataTablePagination
            page={page}
            perPage={perPage}
            total={total}
            totalPages={totalPages}
            onPageChange={(p) => dispatch(setPage(p))}
            onPerPageChange={(n) => dispatch(setPerPage(n))}
            isFetching={query.isFetching}
          />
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
        <DialogContent className="max-w-md p-0 overflow-hidden">
          {dialog.kind === 'status' && (
            <>
              <DialogHero
                icon={dialog.nextStatus === 1 ? Power : PowerOff}
                tone={dialog.nextStatus === 1 ? 'brand' : 'warning'}
                title={dialog.nextStatus === 1 ? 'Activate doctor?' : 'Deactivate doctor?'}
                description={
                  <>
                    <span className="font-medium text-fg">{dialog.name}</span>{' '}
                    {dialog.nextStatus === 1
                      ? 'will be able to sign in and be booked for appointments again.'
                      : "won't be able to sign in or be booked until reactivated."}
                  </>
                }
              />
              {statusMut.error && (
                <ErrorBox className="mx-5 mt-3">
                  {(statusMut.error as ApiError).message}
                </ErrorBox>
              )}
              <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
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
                  {statusMut.isPending && <Spinner />}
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
        <DialogContent className="max-w-md p-0 overflow-hidden">
          <DialogHero
            icon={Trash2}
            tone="danger"
            title="Delete doctor?"
            description={
              <>
                {dialog.kind === 'delete' && (
                  <><span className="font-medium text-fg">{dialog.name}</span> will be soft-deleted. </>
                )}
                The server will reject this if the doctor still has future appointments.{' '}
                <span className="font-medium text-danger">This cannot be undone.</span>
              </>
            }
          />
          {deleteMut.error && (
            <ErrorBox className="mx-5 mt-3">
              {(deleteMut.error as ApiError).message}
            </ErrorBox>
          )}
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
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
              {deleteMut.isPending && <Spinner />}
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

function lookupToOptions(
  raw: Record<string, string | number> | undefined,
): Array<{ id: string; name: string }> {
  if (!raw) return [];
  return Object.entries(raw)
    .filter(([id]) => id !== '')
    .map(([id, name]) => ({ id: String(id), name: String(name) }));
}
