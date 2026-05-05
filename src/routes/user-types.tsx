import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useDataTable } from '@/lib/use-data-table';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Layers,
  Loader2,
  Pencil,
  Power,
  PowerOff,
  Tag,
} from 'lucide-react';
import { ComboPicker, FilterPill } from '@/components/filters/filter-pill';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorBox } from '@/components/ui/error-box';
import { RowIconAction } from '@/components/ui/row-icon-action';
import { DataTablePagination } from '@/components/ui/data-table-pagination';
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
import { UserTypeFormDialog } from '@/components/user-types/user-type-form-dialog';
import {
  USER_TYPE_OPTIONS,
  type UserTypeRow,
  type UserTypesListPermissions,
} from '@/components/user-types/types';
import { useAppDispatch, useAppSelector } from '@/store';
import {
  clearFilters,
  closeDialog,
  openDialog,
  setPage,
  setPerPage,
  setSearch,
  setSort,
  setType,
} from '@/store/user-types-slice';

export default function UserTypesPage() {
  const dispatch = useAppDispatch();
  const qc = useQueryClient();
  const { filters, page, perPage, sort, dialog } = useAppSelector((s) => s.userTypes);
  const { has } = usePermissions();

  const canActivate = has('user_types_active');
  const canInactivate = has('user_types_inactive');

  const [searchInput, setSearchInput] = useState(filters.name);
  useEffect(() => {
    const t = setTimeout(() => {
      if (searchInput !== filters.name) dispatch(setSearch(searchInput.trim()));
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput, filters.name, dispatch]);

  const dt = useDataTable<UserTypeRow, UserTypesListPermissions>({
    feature: 'user-types',
    endpoint: '/api/user_types/datatable',
    search: {
      ...(filters.name ? { name: filters.name } : {}),
      ...(filters.type ? { type: filters.type } : {}),
    },
    filterDeps: [filters.name, filters.type],
    sort: { field: sort.field, dir: sort.dir },
    pagination: {
      page,
      perPage,
      onPageChange: (p) => dispatch(setPage(p)),
      onPerPageChange: (p) => dispatch(setPerPage(p)),
    },
  });

  const query = dt.query;

  // Type filter options come from a shared constant because the two
  // backend endpoints that could supply them disagree on shape
  // (see normalizeUserTypeOptions in ./types). The list is a small
  // config enum, so hardcoding is safe — update in lockstep with the
  // backend `config/constants.user_types` file.
  const typeOptions = useMemo(
    () => USER_TYPE_OPTIONS.map((o) => ({ id: o.value, name: o.label })),
    [],
  );
  const typeLabel = typeOptions.find((o) => o.id === filters.type)?.name;

  const { rows, total, totalPages } = dt;
  const perms = dt.permissions ?? {};

  const canEdit = perms.edit !== false && has('user_types_edit');

  const statusMut = useMutation({
    mutationFn: ({ id, next }: { id: number; next: 0 | 1 }) =>
      api.patch(next === 1 ? `/api/user_types/active/${id}` : `/api/user_types/inactive/${id}`),
    onSuccess: (_data, vars) => {
      if (vars.next === 1) toast.success('User type activated');
      else toast.error('User type deactivated');
      dispatch(closeDialog());
      qc.invalidateQueries({ queryKey: ['user-types'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not update status'),
  });

  const hasFilters = !!filters.name || !!filters.type;

  const onSort = (field: 'name' | 'type' | 'created_at') => {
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

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight">User Types</h1>
          {total > 0 && (
            <span className="text-[13px] text-fg-subtle nums-tabular">
              <span className="font-medium text-fg-muted">{total.toLocaleString()}</span> total
            </span>
          )}
        </div>
      </div>

      <DataTableToolbar
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        searchPlaceholder="Search by name…"
        searchAriaLabel="Search user types"
        hasFilters={hasFilters}
        onClearFilters={clearAll}
      >
        <FilterPill
          icon={Tag}
          label="Type"
          value={typeLabel}
          onClear={() => dispatch(setType(''))}
          popover={
            <ComboPicker
              title="Type"
              options={typeOptions}
              value={filters.type}
              onChange={(v) => dispatch(setType(v))}
            />
          }
        />
      </DataTableToolbar>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[42%] pl-4">
                <SortHeader label="Name" field="name" current={sort.field} dir={sort.dir} onSort={onSort} />
              </TableHead>
              <TableHead className="w-[24%]">
                <SortHeader label="Type" field="type" current={sort.field} dir={sort.dir} onSort={onSort} />
              </TableHead>
              <TableHead className="w-[14%]">Status</TableHead>
              <TableHead className="w-[20%] hidden md:table-cell">
                <SortHeader label="Created" field="created_at" current={sort.field} dir={sort.dir} onSort={onSort} />
              </TableHead>
              <TableHead className="w-[120px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.isLoading &&
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-6 w-48" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-24 rounded-full" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                  <TableCell className="py-2.5 hidden md:table-cell"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
            {!query.isLoading &&
              rows.map((ut) => {
                const isActive = !!ut.active;
                const canToggleActive = isActive ? canInactivate : canActivate;
                return (
                <TableRow key={ut.id} className="group">
                  <TableCell className="py-2.5 pl-4">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-accent-cyan-soft text-accent-cyan">
                        <Layers className="size-3.5" />
                      </span>
                      <div className="min-w-0">
                        {canEdit ? (
                          <button
                            type="button"
                            onClick={() =>
                              dispatch(openDialog({ kind: 'edit', userTypeId: ut.id }))
                            }
                            className="block max-w-full cursor-pointer truncate text-start text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan focus-visible:outline-none focus-visible:underline"
                          >
                            {ut.name}
                          </button>
                        ) : (
                          <div className="truncate text-[13px] font-medium text-fg">{ut.name}</div>
                        )}
                        <div className="text-[11px] text-fg-subtle nums-tabular">ID {ut.id}</div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="py-2.5">
                    <Badge variant="brand">{ut.type}</Badge>
                  </TableCell>
                  <TableCell className="py-2.5">
                    {isActive ? (
                      <Badge variant="success" dot>Active</Badge>
                    ) : (
                      <Badge variant="neutral" dot>Inactive</Badge>
                    )}
                  </TableCell>
                  <TableCell className="py-2.5 hidden md:table-cell text-[12.5px] text-fg-muted">
                    {ut.created_at ?? '—'}
                  </TableCell>
                  <TableCell className="py-2.5 pr-3 text-end">
                    <div className="flex items-center justify-end gap-0.5">
                      {canEdit && (
                        <RowIconAction
                          icon={Pencil}
                          label="Edit"
                          onClick={() =>
                            dispatch(openDialog({ kind: 'edit', userTypeId: ut.id }))
                          }
                        />
                      )}
                      {canToggleActive && (
                        <RowIconAction
                          icon={isActive ? PowerOff : Power}
                          label={isActive ? 'Deactivate' : 'Activate'}
                          destructive={isActive}
                          onClick={() =>
                            dispatch(
                              openDialog({
                                kind: 'status',
                                userTypeId: ut.id,
                                name: ut.name,
                                nextStatus: isActive ? 0 : 1,
                              }),
                            )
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

        {!query.isLoading && rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <Layers className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">
              {hasFilters ? 'No user types match your filters' : 'No user types yet'}
            </h3>
            <p className="mt-1 max-w-xs text-[12.5px] text-fg-muted">
              {hasFilters
                ? 'Try clearing filters or adjusting your search.'
                : 'Add your first user type to get started.'}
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
            Couldn't load user types: {(query.error as Error).message}
          </ErrorBox>
        )}

        {rows.length > 0 && (
          <DataTablePagination
            page={page}
            perPage={perPage}
            total={total}
            totalPages={totalPages}
            onPageChange={(p) => dispatch(setPage(p))}
            onPerPageChange={(p) => dispatch(setPerPage(p))}
            isFetching={query.isFetching}
          />
        )}
      </Card>

      <UserTypeFormDialog
        mode="edit"
        userTypeId={dialog.kind === 'edit' ? dialog.userTypeId : undefined}
        open={dialog.kind === 'edit'}
        onOpenChange={(o) => !o && dispatch(closeDialog())}
      />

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
                title={dialog.nextStatus === 1 ? 'Activate user type?' : 'Deactivate user type?'}
                description={
                  <>
                    <span className="font-medium text-fg">{dialog.name}</span>{' '}
                    {dialog.nextStatus === 1
                      ? 'will appear in pickers and reports again.'
                      : "will be hidden from new picker selections. Existing users keep their current type."}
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
                    statusMut.mutate({ id: dialog.userTypeId, next: dialog.nextStatus })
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
  field: 'name' | 'type' | 'created_at';
  current: 'name' | 'type' | 'created_at';
  dir: 'asc' | 'desc';
  onSort: (f: 'name' | 'type' | 'created_at') => void;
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

