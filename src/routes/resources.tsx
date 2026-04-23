import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import {
  Boxes,
  Building,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Loader2,
  Pencil,
  Plus,
  Search,
  Tag,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { ComboPicker, FilterPill, RadioPicker } from '@/components/filters/filter-pill';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { ResourceFormDialog } from '@/components/resources/resource-form-dialog';
import type {
  Resource,
  ResourceFormData,
  ResourcesIndexResponse,
} from '@/components/resources/types';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

type DialogState =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; id: number }
  | { kind: 'delete'; id: number; name: string };

const STATUS_OPTIONS = [
  { id: '1', name: 'Active' },
  { id: '0', name: 'Inactive' },
];

export default function ResourcesPage() {
  const qc = useQueryClient();
  const { has } = usePermissions();

  const canManage = has('resources_manage');
  const canCreate = has('resources_create');
  const canEdit = has('resources_edit');
  const canDelete = has('resources_destroy');
  const canViewInactive = has('view_inactive_resources');
  const canActivate = has('resources_active');
  const canInactivate = has('resources_inactive');

  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'' | '0' | '1'>('');
  const [locationId, setLocationId] = useState<string>('');
  const [resourceTypeId, setResourceTypeId] = useState<string>('');
  const [machineTypeId, setMachineTypeId] = useState<string>('');
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });

  useEffect(() => {
    const t = setTimeout(() => {
      if (searchInput !== search) {
        setSearch(searchInput.trim());
        setPage(1);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput, search]);

  // Same form-data endpoint the create/edit dialog uses — centres,
  // resource types, and machine types. Cheap to reuse for the filter bar.
  const formData = useQuery({
    queryKey: ['resources', 'form-data'],
    queryFn: () => api.get<ResourceFormData>('/api/resources/form-data'),
    enabled: canManage,
  });

  const locationOptions = useMemo(
    () =>
      (formData.data?.locations ?? []).map((l) => ({ id: String(l.id), name: l.name })),
    [formData.data?.locations],
  );
  const resourceTypeOptions = useMemo(
    () =>
      Object.entries(formData.data?.resource_types ?? {}).map(([id, name]) => ({
        id: String(id),
        name: String(name),
      })),
    [formData.data?.resource_types],
  );
  const machineTypeOptions = useMemo(
    () =>
      (formData.data?.machine_types ?? []).map((m) => ({ id: String(m.id), name: m.name })),
    [formData.data?.machine_types],
  );

  const query = useQuery({
    queryKey: [
      'resources',
      'index',
      page,
      perPage,
      search,
      status,
      locationId,
      resourceTypeId,
      machineTypeId,
    ],
    placeholderData: keepPreviousData,
    enabled: canManage,
    queryFn: () => {
      const qs = new URLSearchParams();
      qs.set('page', String(page));
      qs.set('per_page', String(perPage));
      if (search) qs.set('search', search);
      if (status) qs.set('status', status);
      if (locationId) qs.set('location_id', locationId);
      if (resourceTypeId) qs.set('resource_type_id', resourceTypeId);
      if (machineTypeId) qs.set('machine_type_id', machineTypeId);
      return api.get<ResourcesIndexResponse>(`/api/resources?${qs.toString()}`);
    },
  });

  const rows = query.data?.items ?? [];
  const meta = query.data?.meta;
  const total = meta?.total ?? 0;
  const totalPages = meta?.last_page ?? 1;
  const statusLabel = STATUS_OPTIONS.find((o) => o.id === status)?.name;
  const locationLabel = locationOptions.find((o) => o.id === locationId)?.name;
  const resourceTypeLabel = resourceTypeOptions.find((o) => o.id === resourceTypeId)?.name;
  const machineTypeLabel = machineTypeOptions.find((o) => o.id === machineTypeId)?.name;

  const hasFilters =
    !!search || !!status || !!locationId || !!resourceTypeId || !!machineTypeId;

  const statusMut = useMutation({
    mutationFn: ({ id, next }: { id: number; next: 0 | 1 }) =>
      api.patch(`/api/resources/${id}/status`, { status: next }),
    onSuccess: () => {
      toast.success('Resource status updated.');
      qc.invalidateQueries({ queryKey: ['resources'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not update status'),
  });

  const deleteMut = useMutation({
    // The REST group at /api/resources/* doesn't expose DELETE; the
    // legacy Route::resource binding at the same base path is still
    // mounted and handles destroy.
    mutationFn: (id: number) => api.delete(`/api/resources/${id}`),
    onSuccess: () => {
      toast.success('Resource deleted.');
      setDialog({ kind: 'none' });
      qc.invalidateQueries({ queryKey: ['resources'] });
    },
    onError: (err) => {
      const e = err as ApiError;
      // Keep the dialog open on child-record conflicts so the server's
      // message stays visible instead of flashing in a toast-and-close.
      if (e.status !== 409) {
        toast.error(e.message || 'Could not delete resource');
      }
    },
  });

  const clearAll = () => {
    setSearchInput('');
    setSearch('');
    setStatus('');
    setLocationId('');
    setResourceTypeId('');
    setMachineTypeId('');
    setPage(1);
  };

  if (!canManage) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Resources</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to view resources.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight">Resources</h1>
          {total > 0 && (
            <span className="text-[13px] text-fg-subtle nums-tabular">
              <span className="font-medium text-fg-muted">{total.toLocaleString()}</span> total
            </span>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {canCreate && (
            <Button size="sm" onClick={() => setDialog({ kind: 'create' })}>
              <Plus className="size-3.5" /> Add resource
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <div className="relative min-w-[260px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by name…"
            aria-label="Search resources"
            className="h-8 w-full rounded-lg bg-elevated pl-9 pr-8 text-[12.5px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          />
          {searchInput && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setSearchInput('');
                setSearch('');
              }}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-5 items-center justify-center rounded text-fg-subtle hover:bg-surface hover:text-fg"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
        <FilterPill
          icon={Building}
          label="Centre"
          value={locationLabel}
          onClear={() => setLocationId('')}
          popover={
            <ComboPicker
              title="Centre"
              options={locationOptions}
              value={locationId}
              onChange={(v) => {
                setLocationId(v);
                setPage(1);
              }}
            />
          }
        />
        <FilterPill
          icon={Wrench}
          label="Resource type"
          value={resourceTypeLabel}
          onClear={() => setResourceTypeId('')}
          popover={
            <ComboPicker
              title="Resource type"
              options={resourceTypeOptions}
              value={resourceTypeId}
              onChange={(v) => {
                setResourceTypeId(v);
                setPage(1);
              }}
            />
          }
        />
        <FilterPill
          icon={Cpu}
          label="Machine type"
          value={machineTypeLabel}
          onClear={() => setMachineTypeId('')}
          popover={
            <ComboPicker
              title="Machine type"
              options={machineTypeOptions}
              value={machineTypeId}
              onChange={(v) => {
                setMachineTypeId(v);
                setPage(1);
              }}
            />
          }
        />
        {canViewInactive && (
          <FilterPill
            icon={Tag}
            label="Status"
            value={statusLabel}
            onClear={() => setStatus('')}
            popover={
              <RadioPicker
                title="Status"
                options={STATUS_OPTIONS}
                value={status}
                onChange={(v) => {
                  setStatus((v as '' | '0' | '1') ?? '');
                  setPage(1);
                }}
              />
            }
          />
        )}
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
              <TableHead className="w-[26%] pl-4">Name</TableHead>
              <TableHead className="w-[20%]">Centre</TableHead>
              <TableHead className="w-[18%]">Resource type</TableHead>
              <TableHead className="w-[18%]">Machine type</TableHead>
              <TableHead className="w-[12%]">Status</TableHead>
              <TableHead className="w-[90px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.isLoading &&
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-40" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-28" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
            {!query.isLoading &&
              rows.map((r) => (
                <ResourceRow
                  key={r.id}
                  r={r}
                  canEdit={canEdit}
                  canDelete={canDelete}
                  canToggleActive={r.active ? canInactivate : canActivate}
                  toggling={statusMut.isPending && statusMut.variables?.id === r.id}
                  onEdit={() => setDialog({ kind: 'edit', id: r.id })}
                  onDelete={() => setDialog({ kind: 'delete', id: r.id, name: r.name })}
                  onToggle={(next) => statusMut.mutate({ id: r.id, next })}
                />
              ))}
          </TableBody>
        </Table>

        {!query.isLoading && rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <Boxes className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">
              {hasFilters ? 'No resources match your filters' : 'No resources yet'}
            </h3>
            {!hasFilters && canCreate && (
              <Button size="sm" className="mt-3" onClick={() => setDialog({ kind: 'create' })}>
                <Plus className="size-3.5" /> Add your first resource
              </Button>
            )}
          </div>
        )}

        {query.error && (
          <div className="border-t border-hairline bg-danger-soft px-4 py-3 text-[12.5px] text-danger">
            Couldn't load resources: {(query.error as Error).message}
          </div>
        )}

        {!!meta && rows.length > 0 && (
          <div className="flex flex-col items-center justify-between gap-3 border-t border-hairline px-4 py-3 sm:flex-row">
            <div className="flex items-center gap-2 text-[12.5px] text-fg-muted">
              <span>Rows per page</span>
              <Select
                value={String(perPage)}
                onChange={(e) => {
                  setPerPage(Number(e.target.value));
                  setPage(1);
                }}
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
              <Button variant="secondary" size="sm" disabled={page <= 1 || query.isFetching} onClick={() => setPage(page - 1)}>
                <ChevronLeft className="size-3.5" /> Prev
              </Button>
              <div className="px-2 text-[12.5px] text-fg-muted">
                Page <span className="font-medium text-fg">{page}</span> of {totalPages}
              </div>
              <Button variant="secondary" size="sm" disabled={page >= totalPages || query.isFetching} onClick={() => setPage(page + 1)}>
                Next <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        )}
      </Card>

      {dialog.kind === 'create' && (
        <ResourceFormDialog mode="create" open onOpenChange={(o) => !o && setDialog({ kind: 'none' })} />
      )}
      {dialog.kind === 'edit' && (
        <ResourceFormDialog
          mode="edit"
          resourceId={dialog.id}
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'none' })}
        />
      )}

      <Dialog
        open={dialog.kind === 'delete'}
        onOpenChange={(o) => !o && !deleteMut.isPending && setDialog({ kind: 'none' })}
      >
        <DialogContent className="max-w-md p-0 overflow-hidden">
          <DialogHero
            icon={Trash2}
            title="Delete resource?"
            description="The server blocks deletion if the resource is still referenced by appointments or other records."
            tone="danger"
          />
          {dialog.kind === 'delete' && (
            <div className="px-5 py-4 space-y-3">
              <p className="text-[13px] text-fg-muted">
                <span className="font-medium text-fg">{dialog.name}</span> will be removed.
              </p>
              {deleteMut.error && (
                <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
                  {(deleteMut.error as ApiError).message}
                </div>
              )}
            </div>
          )}
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setDialog({ kind: 'none' })}
              disabled={deleteMut.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => dialog.kind === 'delete' && deleteMut.mutate(dialog.id)}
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

function ResourceRow({
  r,
  canEdit,
  canDelete,
  canToggleActive,
  toggling,
  onEdit,
  onDelete,
  onToggle,
}: {
  r: Resource;
  canEdit: boolean;
  canDelete: boolean;
  canToggleActive: boolean;
  toggling: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onToggle: (next: 0 | 1) => void;
}) {
  return (
    <TableRow className="group">
      <TableCell className="py-2.5 pl-4">
        <div className="flex items-center gap-2">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent-cyan/10 text-accent-cyan">
            <Boxes className="size-3.5" />
          </div>
          <button
            type="button"
            onClick={canEdit ? onEdit : undefined}
            disabled={!canEdit}
            className="truncate text-start text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan disabled:hover:text-fg focus-visible:outline-none focus-visible:underline"
          >
            {r.name}
          </button>
        </div>
      </TableCell>
      <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
        {r.location_name ?? '—'}
      </TableCell>
      <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
        {r.resource_type_name ?? '—'}
      </TableCell>
      <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
        {r.machine_type_name ?? '—'}
      </TableCell>
      <TableCell className="py-2.5">
        <button
          type="button"
          disabled={!canToggleActive || toggling}
          onClick={() => onToggle(r.active ? 0 : 1)}
          title={
            canToggleActive
              ? r.active
                ? 'Click to deactivate'
                : 'Click to activate'
              : undefined
          }
          className="inline-flex items-center gap-1 rounded-full outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-accent-cyan/50 disabled:opacity-60"
        >
          <Badge variant={r.active ? 'success' : 'neutral'} dot>
            {r.active ? 'Active' : 'Inactive'}
          </Badge>
          {toggling && <Loader2 className="size-3 animate-spin text-fg-subtle" />}
        </button>
      </TableCell>
      <TableCell className="py-2.5 pr-3 text-end">
        <div className="flex items-center justify-end gap-0.5">
          {canEdit && <RowIcon icon={Pencil} label="Edit" onClick={onEdit} />}
          {canDelete && <RowIcon icon={Trash2} label="Delete" destructive onClick={onDelete} />}
        </div>
      </TableCell>
    </TableRow>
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
