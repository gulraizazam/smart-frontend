import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Search,
  Tag,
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
import { UserTypeFormDialog } from '@/components/user-types/user-type-form-dialog';
import {
  USER_TYPE_OPTIONS,
  type UserTypesDatatableResponse,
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

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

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

  const query = useQuery({
    queryKey: [
      'user-types',
      'datatable',
      page,
      perPage,
      filters.name,
      filters.type,
      sort.field,
      sort.dir,
    ],
    placeholderData: keepPreviousData,
    queryFn: () =>
      api.post<UserTypesDatatableResponse>(
        '/api/user_types/datatable',
        {
          pagination: { page, perpage: perPage },
          sort: { field: sort.field, sort: sort.dir },
          query: {
            search: {
              ...(filters.name ? { name: filters.name } : {}),
              ...(filters.type ? { type: filters.type } : {}),
            },
          },
        },
        { raw: true },
      ),
  });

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

  const rows = query.data?.data ?? [];
  const meta = query.data?.meta;
  const total = meta?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const perms = query.data?.permissions ?? {};

  const canCreate = has('user_types_create');
  const canEdit = perms.edit !== false && has('user_types_edit');

  const statusMut = useMutation({
    mutationFn: ({ id, next }: { id: number; next: 0 | 1 }) =>
      api.patch(next === 1 ? `/api/user_types/active/${id}` : `/api/user_types/inactive/${id}`),
    onSuccess: () => {
      toast.success('Status updated.');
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
        {canCreate && (
          <div className="ml-auto flex items-center gap-1.5">
            <div className="hidden h-5 w-px bg-hairline mr-1 sm:block" aria-hidden />
            <Button size="sm" onClick={() => dispatch(openDialog({ kind: 'create' }))}>
              <Plus className="size-3.5" /> Add user type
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
            aria-label="Search user types"
            className="h-9 w-full rounded-lg bg-elevated pl-9 pr-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          />
        </div>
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
              <TableHead className="w-[80px] pr-3 text-end" />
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
                const toggling =
                  statusMut.isPending && statusMut.variables?.id === ut.id;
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
                            className="block max-w-full truncate text-start text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan focus-visible:outline-none focus-visible:underline"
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
                    <button
                      type="button"
                      disabled={!canToggleActive || toggling}
                      onClick={() =>
                        statusMut.mutate({ id: ut.id, next: isActive ? 0 : 1 })
                      }
                      title={
                        canToggleActive
                          ? isActive
                            ? 'Click to deactivate'
                            : 'Click to activate'
                          : undefined
                      }
                      className="inline-flex items-center gap-1 rounded-full outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-accent-cyan/50 disabled:opacity-60"
                    >
                      <Badge variant={isActive ? 'success' : 'neutral'} dot>
                        {isActive ? 'Active' : 'Inactive'}
                      </Badge>
                      {toggling && <Loader2 className="size-3 animate-spin text-fg-subtle" />}
                    </button>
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
          <div className="border-t border-hairline bg-danger-soft px-4 py-3 text-[12.5px] text-danger">
            Couldn't load user types: {(query.error as Error).message}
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

      <UserTypeFormDialog
        mode="create"
        open={dialog.kind === 'create'}
        onOpenChange={(o) => !o && dispatch(closeDialog())}
      />
      <UserTypeFormDialog
        mode="edit"
        userTypeId={dialog.kind === 'edit' ? dialog.userTypeId : undefined}
        open={dialog.kind === 'edit'}
        onOpenChange={(o) => !o && dispatch(closeDialog())}
      />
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
