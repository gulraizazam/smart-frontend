import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpDown,
  Building,
  Building2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { ComboPicker, FilterPill, RadioPicker } from '@/components/filters/filter-pill';
import { ListPageHeader } from '@/components/ui/list-page-header';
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
import { CentreFormDialog } from '@/components/centres/centre-form-dialog';
import { CentresSortDialog } from '@/components/centres/centres-sort-dialog';
import { StatusConfirmDialog } from '@/components/ui/status-confirm-dialog';
import type { Centre } from '@/components/centres/types';
import type { Region } from '@/components/regions/types';
import type { CityDropdownItem } from '@/components/cities/types';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { useGetDataTable } from '@/lib/use-get-data-table';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

type DialogState =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; id: number }
  | { kind: 'delete'; id: number; name: string }
  | { kind: 'toggle'; id: number; name: string; nextActive: 0 | 1 }
  | { kind: 'sort' };

const STATUS_OPTIONS = [
  { id: '1', name: 'Active' },
  { id: '0', name: 'Inactive' },
];

export default function CentresPage() {
  const qc = useQueryClient();
  const { has } = usePermissions();

  const canManage = has('locations_manage');
  const canCreate = has('locations_create');
  const canEdit = has('locations_edit');
  const canDelete = has('locations_destroy');
  const canSort = has('locations_sort');
  const canViewInactive = has('view_inactive_locations');
  const canActivate = has('locations_active');
  const canInactivate = has('locations_inactive');

  const [searchInput, setSearchInput] = useState('');
  const search = useDebouncedValue(searchInput.trim(), 300);
  const [status, setStatus] = useState<'' | '0' | '1'>('');
  const [regionId, setRegionId] = useState<string>('');
  const [cityId, setCityId] = useState<string>('');
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });

  const regionsDropdown = useQuery({
    queryKey: ['regions', 'dropdown'],
    queryFn: () => api.get<Region[]>('/api/regions/dropdown'),
    enabled: canManage,
  });

  const citiesDropdown = useQuery({
    queryKey: ['cities', 'dropdown', regionId || 'all'],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (regionId) qs.set('region_id', regionId);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return api.get<CityDropdownItem[]>(`/api/cities/dropdown${suffix}`);
    },
    enabled: canManage,
  });

  const regionOptions = useMemo(
    () => (regionsDropdown.data ?? []).map((r) => ({ id: String(r.id), name: r.name })),
    [regionsDropdown.data],
  );
  const cityOptions = useMemo(
    () => (citiesDropdown.data ?? []).map((c) => ({ id: String(c.id), name: c.name })),
    [citiesDropdown.data],
  );

  // If the user narrows by region, a previously-picked city that's
  // outside that region is no longer visible in the dropdown — clear
  // it so the query doesn't silently return an empty list forever.
  useEffect(() => {
    if (!cityId) return;
    if (citiesDropdown.isLoading) return;
    if (!cityOptions.some((o) => o.id === cityId)) setCityId('');
  }, [regionId, cityOptions, cityId, citiesDropdown.isLoading]);

  const dt = useGetDataTable<Centre>({
    feature: 'centres',
    endpoint: '/api/centres',
    params: {
      search: search || undefined,
      status: status || undefined,
      region_id: regionId || undefined,
      city_id: cityId || undefined,
    },
    filterDeps: [search, status, regionId, cityId],
    enabled: canManage,
  });
  const { rows, total, totalPages, page, perPage, setPage, setPerPage } = dt;
  const query = dt.query;
  const meta = dt.meta;

  const statusLabel = STATUS_OPTIONS.find((o) => o.id === status)?.name;
  const regionLabel = regionOptions.find((o) => o.id === regionId)?.name;
  const cityLabel = cityOptions.find((o) => o.id === cityId)?.name;

  const hasFilters = !!search || !!status || !!regionId || !!cityId;

  const statusMut = useMutation({
    mutationFn: ({ id, next }: { id: number; next: 0 | 1 }) =>
      api.patch(`/api/centres/${id}/status`, { status: next }),
    onSuccess: () => {
      toast.success('Centre status updated.');
      setDialog({ kind: 'none' });
      qc.invalidateQueries({ queryKey: ['centres'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not update status'),
  });

  const deleteMut = useMutation({
    mutationFn: (id: number) => api.delete(`/api/centres/${id}`),
    onSuccess: () => {
      toast.success('Centre deleted.');
      setDialog({ kind: 'none' });
      qc.invalidateQueries({ queryKey: ['centres'] });
    },
    onError: (err) => {
      // 409 is a guarded conflict — keep the dialog open so the user
      // sees the server's message (child records, etc.).
      const e = err as ApiError;
      if (e.status !== 409) {
        toast.error(e.message || 'Could not delete centre');
      }
    },
  });

  const clearAll = () => {
    setSearchInput('');
    setStatus('');
    setRegionId('');
    setCityId('');
  };

  if (!canManage) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Centres</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to view centres.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader
        title="Centres"
        total={total}
        actions={
          <>
            {canSort && (
              <Button variant="secondary" size="sm" onClick={() => setDialog({ kind: 'sort' })}>
                <ArrowUpDown className="size-3.5" /> Reorder
              </Button>
            )}
            {canCreate && (
              <Button size="sm" onClick={() => setDialog({ kind: 'create' })}>
                <Plus className="size-3.5" /> Add centre
              </Button>
            )}
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-1.5">
        <div className="relative min-w-[260px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by name…"
            aria-label="Search centres"
            className="h-8 w-full rounded-lg bg-elevated pl-9 pr-8 text-[12.5px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          />
          {searchInput && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setSearchInput('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-5 items-center justify-center rounded text-fg-subtle hover:bg-surface hover:text-fg"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
        <FilterPill
          icon={MapPin}
          label="Region"
          value={regionLabel}
          onClear={() => setRegionId('')}
          popover={
            <ComboPicker
              title="Region"
              options={regionOptions}
              value={regionId}
              onChange={(v) => setRegionId(v)}
            />
          }
        />
        <FilterPill
          icon={Building2}
          label="City"
          value={cityLabel}
          onClear={() => setCityId('')}
          popover={
            <ComboPicker
              title="City"
              options={cityOptions}
              value={cityId}
              onChange={(v) => setCityId(v)}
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
                onChange={(v) => setStatus(((v as '' | '0' | '1') ?? ''))}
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
              <TableHead className="w-[30%] pl-4">Name</TableHead>
              <TableHead className="w-[18%]">City</TableHead>
              <TableHead className="w-[18%]">Region</TableHead>
              <TableHead className="w-[12%]">Status</TableHead>
              <TableHead className="w-[10%]">Sort #</TableHead>
              <TableHead className="w-[110px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.isLoading &&
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-40" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-10" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
            {!query.isLoading &&
              rows.map((c) => (
                <CentreRow
                  key={c.id}
                  c={c}
                  canEdit={canEdit}
                  canDelete={canDelete}
                  canToggleActive={c.active ? canInactivate : canActivate}
                  toggling={statusMut.isPending && statusMut.variables?.id === c.id}
                  onEdit={() => setDialog({ kind: 'edit', id: c.id })}
                  onDelete={() => setDialog({ kind: 'delete', id: c.id, name: c.name })}
                  onToggle={(next) =>
                    setDialog({ kind: 'toggle', id: c.id, name: c.name, nextActive: next })
                  }
                />
              ))}
          </TableBody>
        </Table>

        {!query.isLoading && rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <Building className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">
              {hasFilters ? 'No centres match your filters' : 'No centres yet'}
            </h3>
            {!hasFilters && canCreate && (
              <Button size="sm" className="mt-3" onClick={() => setDialog({ kind: 'create' })}>
                <Plus className="size-3.5" /> Add your first centre
              </Button>
            )}
          </div>
        )}

        {query.error && (
          <div className="border-t border-hairline bg-danger-soft px-4 py-3 text-[12.5px] text-danger">
            Couldn't load centres: {(query.error as Error).message}
          </div>
        )}

        {!!meta && rows.length > 0 && (
          <div className="flex flex-col items-center justify-between gap-3 border-t border-hairline px-4 py-3 sm:flex-row">
            <div className="flex items-center gap-2 text-[12.5px] text-fg-muted">
              <span>Rows per page</span>
              <Select
                value={String(perPage)}
                onChange={(e) => setPerPage(Number(e.target.value))}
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
        <CentreFormDialog mode="create" open onOpenChange={(o) => !o && setDialog({ kind: 'none' })} />
      )}
      {dialog.kind === 'edit' && (
        <CentreFormDialog
          mode="edit"
          centreId={dialog.id}
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'none' })}
        />
      )}
      {dialog.kind === 'sort' && (
        <CentresSortDialog open onOpenChange={(o) => !o && setDialog({ kind: 'none' })} />
      )}

      <Dialog
        open={dialog.kind === 'delete'}
        onOpenChange={(o) => !o && !deleteMut.isPending && setDialog({ kind: 'none' })}
      >
        <DialogContent className="max-w-md p-0 overflow-hidden">
          {dialog.kind === 'delete' && (
            <>
              <DialogHero
                icon={Trash2}
                tone="danger"
                title="Delete centre?"
                description={<><span className="font-medium text-fg">{dialog.name}</span> will be soft-deleted. Deletion is blocked if appointments, staff, or other records still reference it.</>}
              />
              {deleteMut.error && (
                <div role="alert" className="mx-5 mt-3 rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
                  {(deleteMut.error as ApiError).message}
                </div>
              )}
              <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
                <Button variant="secondary" size="sm" onClick={() => setDialog({ kind: 'none' })} disabled={deleteMut.isPending}>
                  Cancel
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => deleteMut.mutate(dialog.id)}
                  disabled={deleteMut.isPending}
                >
                  {deleteMut.isPending && <Loader2 className="size-4 animate-spin" />}
                  Delete
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <StatusConfirmDialog
        open={dialog.kind === 'toggle'}
        onOpenChange={(o) => !o && setDialog({ kind: 'none' })}
        entity="centre"
        name={dialog.kind === 'toggle' ? dialog.name : ''}
        nextActive={dialog.kind === 'toggle' ? dialog.nextActive : 1}
        busy={statusMut.isPending}
        errorMessage={statusMut.error ? (statusMut.error as ApiError).message : null}
        onConfirm={() => {
          if (dialog.kind !== 'toggle') return;
          statusMut.mutate({ id: dialog.id, next: dialog.nextActive });
        }}
      />
    </div>
  );
}

function CentreRow({
  c,
  canEdit,
  canDelete,
  canToggleActive,
  toggling,
  onEdit,
  onDelete,
  onToggle,
}: {
  c: Centre;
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
          <div className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-accent-cyan/10 text-accent-cyan ring-1 ring-inset ring-hairline">
            {c.image_url ? (
              <img src={c.image_url} alt="" className="h-full w-full object-cover" />
            ) : (
              <Building className="size-3.5" />
            )}
          </div>
          <button
            type="button"
            onClick={canEdit ? onEdit : undefined}
            disabled={!canEdit}
            className="cursor-pointer truncate text-start text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan disabled:cursor-default disabled:hover:text-fg focus-visible:outline-none focus-visible:underline"
          >
            {c.name}
          </button>
        </div>
      </TableCell>
      <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
        {c.city_name ?? '—'}
      </TableCell>
      <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
        {c.region_name ?? '—'}
      </TableCell>
      <TableCell className="py-2.5">
        <button
          type="button"
          disabled={!canToggleActive || toggling}
          onClick={() => onToggle(c.active ? 0 : 1)}
          title={
            canToggleActive
              ? c.active
                ? 'Click to deactivate'
                : 'Click to activate'
              : undefined
          }
          className="inline-flex cursor-pointer items-center gap-1 rounded-full outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-accent-cyan/50 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Badge variant={c.active ? 'success' : 'neutral'} dot>
            {c.active ? 'Active' : 'Inactive'}
          </Badge>
          {toggling && <Loader2 className="size-3 animate-spin text-fg-subtle" />}
        </button>
      </TableCell>
      <TableCell className="py-2.5 text-[12.5px] text-fg-muted nums-tabular">
        {c.sort_no ?? '—'}
      </TableCell>
      <TableCell className="py-2.5 pr-3 text-end">
        <div className="flex items-center justify-end gap-0.5">
          {canToggleActive && (
            <RowIcon
              icon={c.active ? PowerOff : Power}
              label={c.active ? 'Deactivate' : 'Activate'}
              onClick={() => onToggle(c.active ? 0 : 1)}
              disabled={toggling}
              destructive={c.active}
            />
          )}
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
  disabled,
}: {
  icon: typeof Pencil;
  label: string;
  onClick: () => void;
  destructive?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-fg-subtle transition-colors',
        'hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
        'disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent',
        destructive ? 'hover:text-danger' : 'hover:text-fg',
      )}
    >
      <Icon className="size-3.5" />
    </button>
  );
}
