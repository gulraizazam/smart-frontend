import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Pencil, Plus, Power, PowerOff, Tag, Trash2 } from 'lucide-react';
import { FilterPill, RadioPicker } from '@/components/filters/filter-pill';
import { api, ApiError } from '@/lib/api';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorBox } from '@/components/ui/error-box';
import { Spinner } from '@/components/ui/spinner';
import { RowIconAction } from '@/components/ui/row-icon-action';
import { DataTableToolbar } from '@/components/ui/data-table-toolbar';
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
import { DepartmentFormDialog } from '@/components/hr/department-form-dialog';
import type { DepartmentRow } from '@/components/hr/department-types';
import { useAppDispatch, useAppSelector } from '@/store';
import { closeDialog, openDialog } from '@/store/hr-departments-slice';

export default function HrDepartmentsPage() {
  const qc = useQueryClient();
  const dispatch = useAppDispatch();
  const dialog = useAppSelector((s) => s.hrDepartments.dialog);
  const { has } = usePermissions();

  const canManage = has('hr_departments_manage');

  const list = useQuery({
    queryKey: ['hr-departments', 'list'],
    queryFn: () => api.get<DepartmentRow[]>('/api/hr/departments'),
  });

  // Client-side filters — `/api/hr/departments` returns the full list with
  // no server-side search/status params, and the catalogue is small enough
  // that refetching per keystroke would be wasteful.
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | 'active' | 'inactive'>('');

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim().toLowerCase()), 200);
    return () => clearTimeout(t);
  }, [searchInput]);

  const all = list.data ?? [];
  const rows = useMemo(() => {
    let out = all;
    if (search) out = out.filter((r) => r.name.toLowerCase().includes(search));
    if (statusFilter === 'active') out = out.filter((r) => r.active);
    else if (statusFilter === 'inactive') out = out.filter((r) => !r.active);
    return out;
  }, [all, search, statusFilter]);

  const hasFilters = !!search || !!statusFilter;

  const statusOptions = [
    { id: 'active', name: 'Active' },
    { id: 'inactive', name: 'Inactive' },
  ];
  const statusLabel = statusOptions.find((o) => o.id === statusFilter)?.name;

  const clearAll = () => {
    setSearchInput('');
    setStatusFilter('');
  };

  const deleteMut = useMutation({
    mutationFn: (id: number) => api.delete(`/api/hr/departments/${id}`),
    onSuccess: () => {
      toast.error('Department deleted');
      dispatch(closeDialog());
      qc.invalidateQueries({ queryKey: ['hr-departments'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not delete'),
  });

  const statusMut = useMutation({
    mutationFn: (vars: { id: number; status: 0 | 1 }) =>
      api.patch(`/api/hr/departments/${vars.id}/status`, { status: vars.status }),
    onSuccess: (_data, vars) => {
      if (vars.status === 1) toast.success('Department activated');
      else toast.error('Department deactivated');
      dispatch(closeDialog());
      qc.invalidateQueries({ queryKey: ['hr-departments'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not update status'),
  });

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Departments</h1>
          <p className="text-[12.5px] text-fg-muted">
            Org units that group designations and employees.
          </p>
        </div>
        {canManage && (
          <div className="ml-auto">
            <Button size="sm" onClick={() => dispatch(openDialog({ kind: 'create' }))}>
              <Plus className="size-3.5" /> Add department
            </Button>
          </div>
        )}
      </div>

      <DataTableToolbar
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        searchPlaceholder="Search by name…"
        searchAriaLabel="Search departments"
        hasFilters={hasFilters}
        onClearFilters={clearAll}
      >
        <FilterPill
          icon={Tag}
          label="Status"
          value={statusLabel}
          onClear={() => setStatusFilter('')}
          popover={
            <RadioPicker
              title="Status"
              options={statusOptions}
              value={statusFilter}
              onChange={(v) => setStatusFilter((v || '') as '' | 'active' | 'inactive')}
            />
          }
        />
        {!list.isLoading && (
          <span className="ml-auto text-[11.5px] text-fg-subtle nums-tabular">
            {rows.length} of {all.length}
          </span>
        )}
      </DataTableToolbar>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[44%] pl-4">Name</TableHead>
              <TableHead className="w-[18%]">Designations</TableHead>
              <TableHead className="w-[18%]">Employees</TableHead>
              <TableHead className="w-[12%]">Status</TableHead>
              <TableHead className="w-[120px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading &&
              Array.from({ length: 4 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-40" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-10" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-10" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
            {!list.isLoading &&
              rows.map((r) => (
                <TableRow key={r.id} className="group">
                  <TableCell className="py-2.5 pl-4">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-brand-blue-soft text-brand-blue">
                        <Building2 className="size-3.5" />
                      </span>
                      <div className="min-w-0">
                        {canManage ? (
                          <button
                            type="button"
                            onClick={() => dispatch(openDialog({ kind: 'edit', departmentId: r.id }))}
                            className="block max-w-full cursor-pointer truncate text-start text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan focus-visible:outline-none focus-visible:underline"
                          >
                            {r.name}
                          </button>
                        ) : (
                          <div className="truncate text-[13px] font-medium text-fg">{r.name}</div>
                        )}
                        <div className="text-[11px] text-fg-subtle nums-tabular">ID {r.id}</div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="py-2.5 text-[12.5px] text-fg-muted nums-tabular">
                    {r.designations_count ?? 0}
                  </TableCell>
                  <TableCell className="py-2.5 text-[12.5px] text-fg-muted nums-tabular">
                    {r.employees_count ?? 0}
                  </TableCell>
                  <TableCell className="py-2.5">
                    {r.active ? (
                      <Badge variant="success" dot>Active</Badge>
                    ) : (
                      <Badge variant="danger" dot>Inactive</Badge>
                    )}
                  </TableCell>
                  <TableCell className="py-2.5 pr-3 text-end">
                    <div className="flex items-center justify-end gap-0.5">
                      {canManage && (
                        <RowIconAction
                          icon={Pencil}
                          label="Edit"
                          onClick={() => dispatch(openDialog({ kind: 'edit', departmentId: r.id }))}
                        />
                      )}
                      {canManage && (
                        <RowIconAction
                          icon={r.active ? PowerOff : Power}
                          label={r.active ? 'Deactivate' : 'Activate'}
                          destructive={r.active}
                          onClick={() =>
                            dispatch(
                              openDialog({
                                kind: 'status',
                                departmentId: r.id,
                                name: r.name,
                                nextStatus: r.active ? 0 : 1,
                              }),
                            )
                          }
                        />
                      )}
                      {canManage && (
                        <RowIconAction
                          icon={Trash2}
                          label="Delete"
                          destructive
                          onClick={() => dispatch(openDialog({ kind: 'delete', departmentId: r.id, name: r.name }))}
                        />
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
          </TableBody>
        </Table>

        {!list.isLoading && rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <Building2 className="size-5 text-fg-subtle" />
            <div className="mt-2 text-[13px] font-medium text-fg">
              {hasFilters ? 'No departments match your filters' : 'No departments yet'}
            </div>
            <p className="mt-1 max-w-xs text-[12px] text-fg-muted">
              {hasFilters
                ? 'Try clearing filters or adjusting your search.'
                : 'Create a department to group designations and employees.'}
            </p>
            {hasFilters && (
              <Button size="sm" variant="secondary" className="mt-4" onClick={clearAll}>
                Clear filters
              </Button>
            )}
          </div>
        )}

        {list.error && (
          <ErrorBox className="rounded-none border-t border-hairline">
            Couldn't load departments: {(list.error as Error).message}
          </ErrorBox>
        )}
      </Card>

      <DepartmentFormDialog
        mode="create"
        open={dialog.kind === 'create'}
        onOpenChange={(o) => !o && dispatch(closeDialog())}
      />
      <DepartmentFormDialog
        mode="edit"
        departmentId={dialog.kind === 'edit' ? dialog.departmentId : undefined}
        open={dialog.kind === 'edit'}
        onOpenChange={(o) => !o && dispatch(closeDialog())}
      />

      <Dialog
        open={dialog.kind === 'delete'}
        onOpenChange={(o) => !o && !deleteMut.isPending && dispatch(closeDialog())}
      >
        <DialogContent className="max-w-md p-0 overflow-hidden">
          <DialogHero
            icon={Trash2}
            tone="danger"
            title="Delete department?"
            description={
              <>
                {dialog.kind === 'delete' && (
                  <><span className="font-medium text-fg">{dialog.name}</span> will be removed. </>
                )}
                The server rejects this if the department still has designations or employees — reassign or deactivate instead when there's history.
              </>
            }
          />
          {deleteMut.error && (
            <ErrorBox className="mx-5 mt-3">
              {(deleteMut.error as ApiError).message}
            </ErrorBox>
          )}
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button variant="secondary" size="sm" onClick={() => dispatch(closeDialog())} disabled={deleteMut.isPending}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => dialog.kind === 'delete' && deleteMut.mutate(dialog.departmentId)}
              disabled={deleteMut.isPending}
            >
              {deleteMut.isPending && <Spinner />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
                title={dialog.nextStatus === 1 ? 'Activate department?' : 'Deactivate department?'}
                description={
                  <>
                    <span className="font-medium text-fg">{dialog.name}</span>{' '}
                    {dialog.nextStatus === 1
                      ? 'will appear in pickers and reports again.'
                      : "will be hidden from new picker selections. Existing assignments stay intact."}
                  </>
                }
              />
              {statusMut.error && (
                <ErrorBox className="mx-5 mt-3">
                  {(statusMut.error as ApiError).message}
                </ErrorBox>
              )}
              <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
                <Button variant="secondary" size="sm" onClick={() => dispatch(closeDialog())} disabled={statusMut.isPending}>
                  Cancel
                </Button>
                <Button
                  variant={dialog.nextStatus === 1 ? 'primary' : 'danger'}
                  size="sm"
                  onClick={() => statusMut.mutate({ id: dialog.departmentId, status: dialog.nextStatus })}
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
    </div>
  );
}
