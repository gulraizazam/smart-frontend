import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Power, PowerOff, Tag, Trash2 } from 'lucide-react';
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { LeaveTypeFormDialog } from '@/components/hr/leave-type-form-dialog';
import type { LeaveTypeRow } from '@/components/hr/leave-type-entity-types';
import { useAppDispatch, useAppSelector } from '@/store';
import { closeDialog, openDialog } from '@/store/hr-leave-types-slice';

export default function HrLeaveTypesPage() {
  const qc = useQueryClient();
  const dispatch = useAppDispatch();
  const dialog = useAppSelector((s) => s.hrLeaveTypes.dialog);
  const { has } = usePermissions();

  const canManage = has('hr_leave_manage');

  const list = useQuery({
    queryKey: ['hr-leave-types', 'list'],
    queryFn: () => api.get<LeaveTypeRow[]>('/api/hr/leave-types'),
  });

  // Client-side filters — `/api/hr/leave-types` returns the full list with
  // no server-side search/status params. Catalogue is small.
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
    mutationFn: (id: number) => api.delete(`/api/hr/leave-types/${id}`),
    onSuccess: () => {
      toast.error('Leave type deleted');
      dispatch(closeDialog());
      qc.invalidateQueries({ queryKey: ['hr-leave-types', 'list'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not delete'),
  });

  const statusMut = useMutation({
    mutationFn: (vars: { id: number; status: 0 | 1 }) =>
      api.patch(`/api/hr/leave-types/${vars.id}/status`, { status: vars.status }),
    onSuccess: (_data, vars) => {
      if (vars.status === 1) toast.success('Leave type activated');
      else toast.error('Leave type deactivated');
      dispatch(closeDialog());
      qc.invalidateQueries({ queryKey: ['hr-leave-types', 'list'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not update status'),
  });

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Leave Types</h1>
          <p className="text-[12.5px] text-fg-muted">
            Catalogue used when employees apply for leave.
          </p>
        </div>
        {canManage && (
          <div className="ml-auto">
            <Button size="sm" onClick={() => dispatch(openDialog({ kind: 'create' }))}>
              <Plus className="size-3.5" /> Add leave type
            </Button>
          </div>
        )}
      </div>

      <DataTableToolbar
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        searchPlaceholder="Search by name…"
        searchAriaLabel="Search leave types"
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
              <TableHead className="w-[50%] pl-4">Name</TableHead>
              <TableHead className="w-[20%]">Paid</TableHead>
              <TableHead className="w-[20%]">Status</TableHead>
              <TableHead className="w-[120px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading &&
              Array.from({ length: 4 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-40" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
            {!list.isLoading &&
              rows.map((r) => (
                <TableRow key={r.id} className="group">
                  <TableCell className="py-2.5 pl-4">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-accent-cyan-soft text-accent-cyan">
                        <Tag className="size-3.5" />
                      </span>
                      <div className="min-w-0">
                        {canManage ? (
                          <button
                            type="button"
                            onClick={() => dispatch(openDialog({ kind: 'edit', leaveTypeId: r.id }))}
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
                  <TableCell className="py-2.5">
                    {r.is_paid ? (
                      <Badge variant="success">Paid</Badge>
                    ) : (
                      <Badge variant="neutral">Unpaid</Badge>
                    )}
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
                          onClick={() => dispatch(openDialog({ kind: 'edit', leaveTypeId: r.id }))}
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
                                leaveTypeId: r.id,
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
                          onClick={() =>
                            dispatch(openDialog({ kind: 'delete', leaveTypeId: r.id, name: r.name }))
                          }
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
            <Tag className="size-5 text-fg-subtle" />
            <div className="mt-2 text-[13px] font-medium text-fg">
              {hasFilters ? 'No leave types match your filters' : 'No leave types yet'}
            </div>
            <p className="mt-1 max-w-xs text-[12px] text-fg-muted">
              {hasFilters
                ? 'Try clearing filters or adjusting your search.'
                : 'Create a type to let employees file leaves against it.'}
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
            Couldn't load leave types: {(list.error as Error).message}
          </ErrorBox>
        )}
      </Card>

      <LeaveTypeFormDialog
        mode="create"
        open={dialog.kind === 'create'}
        onOpenChange={(o) => !o && dispatch(closeDialog())}
      />
      <LeaveTypeFormDialog
        mode="edit"
        leaveTypeId={dialog.kind === 'edit' ? dialog.leaveTypeId : undefined}
        open={dialog.kind === 'edit'}
        onOpenChange={(o) => !o && dispatch(closeDialog())}
      />

      <Dialog open={dialog.kind === 'delete'} onOpenChange={(o) => !o && dispatch(closeDialog())}>
        <DialogContent className="max-w-md p-0 overflow-hidden">
          <DialogHero
            icon={Trash2}
            tone="danger"
            title="Delete leave type?"
            description={
              <>
                {dialog.kind === 'delete' && (
                  <><span className="font-medium text-fg">{dialog.name}</span> will be removed. </>
                )}
                The server will reject this if any leave applications still reference it — deactivate instead if the type has history.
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
              onClick={() => dialog.kind === 'delete' && deleteMut.mutate(dialog.leaveTypeId)}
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
                title={dialog.nextStatus === 1 ? 'Activate leave type?' : 'Deactivate leave type?'}
                description={
                  <>
                    <span className="font-medium text-fg">{dialog.name}</span>{' '}
                    {dialog.nextStatus === 1
                      ? 'will be available again when employees apply for leave.'
                      : "will be hidden from new leave applications. Existing applications and balances stay intact."}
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
                  onClick={() => statusMut.mutate({ id: dialog.leaveTypeId, status: dialog.nextStatus })}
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
