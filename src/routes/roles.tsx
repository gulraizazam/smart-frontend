import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useDataTable } from '@/lib/use-data-table';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Copy,
  Pencil,
  Percent,
  Plus,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorBox } from '@/components/ui/error-box';
import { Spinner } from '@/components/ui/spinner';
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
import type { RoleRow, RolesListPermissions } from '@/components/roles/types';
import { useAppDispatch, useAppSelector } from '@/store';
import {
  clearFilters,
  closeDialog,
  openDialog,
  setCommission,
  setPage,
  setPerPage,
  setSearch,
  setSort,
} from '@/store/roles-slice';

export default function RolesPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const dispatch = useAppDispatch();
  const { filters, page, perPage, sort, dialog } = useAppSelector((s) => s.roles);
  const { has } = usePermissions();

  const [searchInput, setSearchInput] = useState(filters.name);
  useEffect(() => {
    const t = setTimeout(() => {
      if (searchInput !== filters.name) dispatch(setSearch(searchInput.trim()));
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput, filters.name, dispatch]);

  const dt = useDataTable<RoleRow, RolesListPermissions>({
    feature: 'roles',
    endpoint: '/api/roles/datatable',
    search: {
      ...(filters.name ? { name: filters.name } : {}),
      ...(filters.commission ? { commission: filters.commission } : {}),
    },
    filterDeps: [filters.name, filters.commission],
    sort: { field: sort.field, dir: sort.dir },
    pagination: {
      page,
      perPage,
      onPageChange: (p) => dispatch(setPage(p)),
      onPerPageChange: (p) => dispatch(setPerPage(p)),
    },
  });

  const query = dt.query;
  const { rows, total, totalPages } = dt;
  const perms = dt.permissions ?? {};

  const canCreate = has('roles_create');
  const canDuplicate = has('roles_duplicate') && perms.duplicate !== false;
  const canEdit = perms.edit !== false;
  const canDelete = perms.delete !== false;

  const hasFilters = !!filters.name || !!filters.commission;

  const deleteMut = useMutation({
    mutationFn: (id: number) => api.delete(`/api/roles/${id}`),
    onSuccess: () => {
      toast.error('Role deleted');
      dispatch(closeDialog());
      qc.invalidateQueries({ queryKey: ['roles', 'datatable'] });
    },
    onError: (err) => {
      toast.error((err as ApiError).message || 'Could not delete role');
    },
  });

  const onSort = (field: 'name' | 'commission' | 'created_at') => {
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
          <h1 className="text-2xl font-semibold tracking-tight">Roles</h1>
          {total > 0 && (
            <span className="text-[13px] text-fg-subtle nums-tabular">
              <span className="font-medium text-fg-muted">{total.toLocaleString()}</span> total
            </span>
          )}
        </div>
        {canCreate && (
          <div className="ml-auto flex items-center gap-1.5">
            <div className="hidden h-5 w-px bg-hairline mr-1 sm:block" aria-hidden />
            <Button size="sm" onClick={() => navigate('/roles/new')}>
              <Plus className="size-3.5" /> Add role
            </Button>
          </div>
        )}
      </div>

      <DataTableToolbar
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        searchPlaceholder="Search by name…"
        searchAriaLabel="Search roles"
        hasFilters={hasFilters}
        onClearFilters={clearAll}
      >
        <div className="relative w-[140px]">
          <Percent className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <input
            type="text"
            inputMode="decimal"
            value={filters.commission}
            onChange={(e) => dispatch(setCommission(e.target.value))}
            placeholder="Commission"
            aria-label="Commission filter"
            className="h-9 w-full rounded-lg bg-elevated pl-9 pr-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50 nums-tabular"
          />
        </div>
      </DataTableToolbar>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[36%] pl-4">
                <SortHeader label="Role" field="name" current={sort.field} dir={sort.dir} onSort={onSort} />
              </TableHead>
              <TableHead className="w-[14%]">
                <SortHeader label="Commission" field="commission" current={sort.field} dir={sort.dir} onSort={onSort} />
              </TableHead>
              <TableHead className="w-[14%]">Users</TableHead>
              <TableHead className="w-[20%] hidden md:table-cell">
                <SortHeader label="Created" field="created_at" current={sort.field} dir={sort.dir} onSort={onSort} />
              </TableHead>
              <TableHead className="w-[140px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.isLoading &&
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-6 w-48" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-12 rounded-full" /></TableCell>
                  <TableCell className="py-2.5 hidden md:table-cell"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
            {!query.isLoading &&
              rows.map((r) => (
                <TableRow key={r.id} className="group">
                  <TableCell className="py-2.5 pl-4">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-accent-cyan-soft text-accent-cyan">
                        <ShieldCheck className="size-3.5" />
                      </span>
                      <div className="min-w-0">
                        {canEdit ? (
                          <button
                            type="button"
                            onClick={() => navigate(`/roles/${r.id}/edit`)}
                            className="group/name block max-w-full truncate text-start text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan focus-visible:outline-none focus-visible:underline"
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
                    {r.commission != null && Number(r.commission) > 0 ? (
                      <Badge variant="brand">{Number(r.commission)}%</Badge>
                    ) : (
                      <span className="text-[12px] text-fg-subtle">—</span>
                    )}
                  </TableCell>
                  <TableCell className="py-2.5">
                    {typeof r.users_count === 'number' ? (
                      r.users_count > 0 ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-surface px-2 py-0.5 text-[12px] font-medium text-fg-muted ring-1 ring-inset ring-hairline nums-tabular">
                          <Users className="size-3 text-fg-subtle" />
                          {r.users_count.toLocaleString()}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[12px] text-fg-subtle nums-tabular">
                          <Users className="size-3" /> 0
                        </span>
                      )
                    ) : (
                      <span className="text-[12px] text-fg-subtle">—</span>
                    )}
                  </TableCell>
                  <TableCell className="py-2.5 hidden md:table-cell text-[12.5px] text-fg-muted">
                    {r.created_at ? new Date(r.created_at).toLocaleDateString() : '—'}
                  </TableCell>
                  <TableCell className="py-2.5 pr-3 text-end">
                    <div className="flex items-center justify-end gap-0.5">
                      {canEdit && (
                        <RowIconAction
                          icon={Pencil}
                          label="Edit"
                          onClick={() => navigate(`/roles/${r.id}/edit`)}
                        />
                      )}
                      {canDuplicate && (
                        <RowIconAction
                          icon={Copy}
                          label="Duplicate"
                          onClick={() => navigate(`/roles/${r.id}/duplicate`)}
                        />
                      )}
                      {canDelete && (
                        <RowIconAction
                          icon={Trash2}
                          label="Delete"
                          destructive
                          onClick={() => dispatch(openDialog({ kind: 'delete', roleId: r.id, name: r.name }))}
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
              <ShieldCheck className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">
              {hasFilters ? 'No roles match your filters' : 'No roles yet'}
            </h3>
            <p className="mt-1 max-w-xs text-[12.5px] text-fg-muted">
              {hasFilters ? 'Try clearing filters or adjusting your search.' : 'Create your first role to get started.'}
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
            Couldn't load roles: {(query.error as Error).message}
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

      <Dialog
        open={dialog.kind === 'delete'}
        onOpenChange={(o) => !o && dispatch(closeDialog())}
      >
        <DialogContent className="max-w-md p-0 overflow-hidden">
          <DialogHero
            icon={Trash2}
            tone="danger"
            title="Delete role?"
            description={
              <>
                {dialog.kind === 'delete' && (
                  <><span className="font-medium text-fg">{dialog.name}</span> will be removed. </>
                )}
                The server will reject this if any users are still assigned to the role.{' '}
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
              onClick={() => dialog.kind === 'delete' && deleteMut.mutate(dialog.roleId)}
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
  field: 'name' | 'commission' | 'created_at';
  current: 'name' | 'commission' | 'created_at';
  dir: 'asc' | 'desc';
  onSort: (f: 'name' | 'commission' | 'created_at') => void;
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

