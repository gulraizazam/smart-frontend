import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Folder,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { ComboPicker, FilterPill } from '@/components/filters/filter-pill';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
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
import { PermissionFormDialog } from '@/components/permissions/permission-form-dialog';
import type {
  ParentGroupLookup,
  PermissionsDatatableResponse,
} from '@/components/permissions/types';
import { useAppDispatch, useAppSelector } from '@/store';
import {
  clearFilters,
  closeDialog,
  openDialog,
  setPage,
  setParentId,
  setPerPage,
  setSearch,
  setSort,
} from '@/store/permissions-slice';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

export default function PermissionsPage() {
  const qc = useQueryClient();
  const dispatch = useAppDispatch();
  const { filters, page, perPage, sort, dialog } = useAppSelector((s) => s.permissions);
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
      'permissions',
      'datatable',
      page,
      perPage,
      filters.search,
      filters.parentId,
      sort.field,
      sort.dir,
    ],
    placeholderData: keepPreviousData,
    queryFn: () =>
      api.post<PermissionsDatatableResponse>(
        '/api/permissions/datatable',
        {
          pagination: { page, perpage: perPage },
          sort: { field: sort.field, sort: sort.dir },
          query: {
            search: {
              ...(filters.search ? { search: filters.search } : {}),
              ...(filters.parentId !== '' ? { parent_id: filters.parentId } : {}),
            },
          },
        },
        { raw: true },
      ),
  });

  // Parent-group lookup for the filter pill. Cheap (cached server-side)
  // and shared between filter + forms by dedicating a query key.
  const parents = useQuery({
    queryKey: ['permissions', 'parent-groups'],
    queryFn: () =>
      api.get<{ parent_groups: ParentGroupLookup }>('/api/permissions/parent-groups'),
    staleTime: 5 * 60 * 1000,
  });

  const parentOptions = useMemo(() => {
    const raw = parents.data?.parent_groups ?? {};
    return Object.entries(raw)
      // Drop the server's "Select a Parent Group" sentinel (empty key) —
      // the filter pill has its own "Clear" affordance.
      .filter(([id]) => id !== '')
      .map(([id, label]) => ({ id, name: id === '0' ? 'Top-level groups' : String(label) }));
  }, [parents.data]);

  const parentLabel = parentOptions.find((o) => o.id === filters.parentId)?.name;

  const rows = query.data?.data ?? [];
  const meta = query.data?.meta;
  const total = meta?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const perms = query.data?.permissions ?? {};

  const canCreate = has('permissions_create') && perms.create !== false;
  const canEdit = perms.edit !== false;
  const canDelete = perms.delete !== false;

  const hasFilters = !!filters.search || filters.parentId !== '';

  const deleteMut = useMutation({
    mutationFn: (id: number) => api.delete(`/api/permissions/${id}`),
    onSuccess: () => {
      toast.error('Permission deleted');
      dispatch(closeDialog());
      qc.invalidateQueries({ queryKey: ['permissions', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['permissions', 'parent-groups'] });
    },
    onError: (err) => {
      toast.error((err as ApiError).message || 'Could not delete permission');
    },
  });

  const onSort = (field: 'id' | 'name' | 'title' | 'parent.name' | 'created_at') => {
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
          <h1 className="text-2xl font-semibold tracking-tight">Permissions</h1>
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
              <Plus className="size-3.5" /> Add permission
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
            placeholder="Search by name or title…"
            aria-label="Search permissions"
            className="h-9 w-full rounded-lg bg-elevated pl-9 pr-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          />
        </div>
        <FilterPill
          icon={Folder}
          label="Parent"
          value={parentLabel}
          onClear={() => dispatch(setParentId(''))}
          popover={
            <ComboPicker
              title="Parent group"
              options={parentOptions}
              value={filters.parentId}
              onChange={(v) => dispatch(setParentId(v))}
            />
          }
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
              <TableHead className="w-[28%] pl-4">
                <SortHeader label="Name" field="name" current={sort.field} dir={sort.dir} onSort={onSort} />
              </TableHead>
              <TableHead className="w-[26%]">
                <SortHeader label="Title" field="title" current={sort.field} dir={sort.dir} onSort={onSort} />
              </TableHead>
              <TableHead className="w-[22%]">
                <SortHeader label="Parent" field="parent.name" current={sort.field} dir={sort.dir} onSort={onSort} />
              </TableHead>
              <TableHead className="w-[10%]">Status</TableHead>
              <TableHead className="w-[140px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.isLoading &&
              Array.from({ length: 8 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-6 w-48" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-40" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-24 rounded-full" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
            {!query.isLoading &&
              rows.map((p) => {
                const isParent = !!p.main_group;
                const active = !!p.status;
                return (
                  <TableRow key={p.id} className="group">
                    <TableCell className="py-2.5 pl-4">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={cn(
                            'inline-flex size-7 shrink-0 items-center justify-center rounded-md',
                            isParent
                              ? 'bg-brand-blue-soft text-brand-blue'
                              : 'bg-accent-cyan-soft text-accent-cyan',
                          )}
                        >
                          {isParent ? <Folder className="size-3.5" /> : <KeyRound className="size-3.5" />}
                        </span>
                        <div className="min-w-0">
                          {canEdit ? (
                            <button
                              type="button"
                              onClick={() =>
                                dispatch(openDialog({ kind: 'edit', permissionId: p.id }))
                              }
                              className="block max-w-full truncate text-start font-mono text-[12.5px] font-medium text-fg transition-colors hover:text-accent-cyan focus-visible:outline-none focus-visible:underline"
                            >
                              {p.name}
                            </button>
                          ) : (
                            <div className="truncate font-mono text-[12.5px] font-medium text-fg">
                              {p.name}
                            </div>
                          )}
                          <div className="text-[11px] text-fg-subtle nums-tabular">ID {p.id}</div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
                      {p.title ? (
                        <span className="line-clamp-2">{p.title}</span>
                      ) : (
                        <span className="text-fg-subtle">—</span>
                      )}
                    </TableCell>
                    <TableCell className="py-2.5">
                      {isParent ? (
                        <Badge variant="brand">Top-level group</Badge>
                      ) : p.parent?.name ? (
                        <span className="inline-flex items-center gap-1 text-[12px] text-fg-muted">
                          <Folder className="size-3 text-fg-subtle" />
                          <span className="truncate font-mono">{p.parent.name}</span>
                        </span>
                      ) : (
                        <span className="text-[12px] text-fg-subtle">—</span>
                      )}
                    </TableCell>
                    <TableCell className="py-2.5">
                      {active ? (
                        <Badge variant="success" dot>Active</Badge>
                      ) : (
                        <Badge variant="danger" dot>Inactive</Badge>
                      )}
                    </TableCell>
                    <TableCell className="py-2.5 pr-3 text-end">
                      <div className="flex items-center justify-end gap-0.5">
                        {canEdit && (
                          <RowIconAction
                            icon={Pencil}
                            label="Edit"
                            onClick={() => dispatch(openDialog({ kind: 'edit', permissionId: p.id }))}
                          />
                        )}
                        {canDelete && (
                          <RowIconAction
                            icon={Trash2}
                            label="Delete"
                            destructive
                            onClick={() =>
                              dispatch(
                                openDialog({
                                  kind: 'delete',
                                  permissionId: p.id,
                                  name: p.name,
                                  isParent,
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
              <KeyRound className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">
              {hasFilters ? 'No permissions match your filters' : 'No permissions yet'}
            </h3>
            <p className="mt-1 max-w-xs text-[12.5px] text-fg-muted">
              {hasFilters ? 'Try clearing filters or adjusting your search.' : 'Add a permission to get started.'}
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
            Couldn't load permissions: {(query.error as Error).message}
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

      <PermissionFormDialog
        mode="create"
        open={dialog.kind === 'create'}
        onOpenChange={(o) => !o && dispatch(closeDialog())}
      />
      <PermissionFormDialog
        mode="edit"
        permissionId={dialog.kind === 'edit' ? dialog.permissionId : undefined}
        open={dialog.kind === 'edit'}
        onOpenChange={(o) => !o && dispatch(closeDialog())}
      />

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
              Delete permission?
            </DialogTitle>
            <DialogDescription>
              {dialog.kind === 'delete' && (
                <>
                  <code className="rounded bg-surface px-1 py-0.5 font-mono text-[12px]">
                    {dialog.name}
                  </code>{' '}
                  will be removed
                  {dialog.isParent && (
                    <>
                      {' '}
                      <span className="font-medium text-danger">along with every child permission under it</span>
                    </>
                  )}
                  . Roles that reference this permission will lose it.{' '}
                </>
              )}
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
              onClick={() => dialog.kind === 'delete' && deleteMut.mutate(dialog.permissionId)}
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
  field: 'id' | 'name' | 'title' | 'parent.name' | 'created_at';
  current: 'id' | 'name' | 'title' | 'parent.name' | 'created_at';
  dir: 'asc' | 'desc';
  onSort: (f: 'id' | 'name' | 'title' | 'parent.name' | 'created_at') => void;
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
