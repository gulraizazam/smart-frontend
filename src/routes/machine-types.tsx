import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  Cpu,
  Loader2,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Search,
  Tag,
  Wrench,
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
import type { ServiceNode } from '@/components/discounts/service-picker';
import { MachineTypeFormDialog } from '@/components/machine-types/machine-type-form-dialog';
import { StatusConfirmDialog } from '@/components/ui/status-confirm-dialog';
import type { MachineType } from '@/components/machine-types/types';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { useGetDataTable } from '@/lib/use-get-data-table';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

type DialogState =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; id: number }
  | { kind: 'toggle'; id: number; name: string; nextActive: 0 | 1 };

const STATUS_OPTIONS = [
  { id: '1', name: 'Active' },
  { id: '0', name: 'Inactive' },
];

type ServicesCatalog = { services: ServiceNode[] };

/** Walk the services tree and emit leaf ids with ancestor-prefixed names
 *  for a readable single-column picker ("Laser › Diode", etc.). */
function flattenServiceTree(nodes: ServiceNode[]): { id: string; name: string }[] {
  const out: { id: string; name: string }[] = [];
  const walk = (n: ServiceNode, trail: string[]) => {
    const here = [...trail, n.name];
    if (n.children && n.children.length > 0) {
      n.children.forEach((c) => walk(c, here));
    } else {
      out.push({ id: String(n.id), name: here.join(' › ') });
    }
  };
  nodes.forEach((n) => walk(n, []));
  return out;
}

export default function MachineTypesPage() {
  const qc = useQueryClient();
  const { has } = usePermissions();

  const canManage = has('machineType_manage');
  const canCreate = has('machineType_create');
  const canEdit = has('machineType_edit');
  const canViewInactive = has('view_inactive_machine_types');
  const canActivate = has('machineType_active');
  const canInactivate = has('machineType_inactive');

  const [searchInput, setSearchInput] = useState('');
  const search = useDebouncedValue(searchInput.trim(), 300);
  const [status, setStatus] = useState<'' | '0' | '1'>('');
  const [serviceId, setServiceId] = useState<string>('');
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });

  const servicesCatalog = useQuery({
    queryKey: ['machine-types', 'services-catalog'],
    queryFn: () => api.get<ServicesCatalog>('/api/locations/create'),
    enabled: canManage,
  });

  const serviceOptions = useMemo(
    () => flattenServiceTree(servicesCatalog.data?.services ?? []),
    [servicesCatalog.data?.services],
  );

  const dt = useGetDataTable<MachineType>({
    feature: 'machine-types',
    endpoint: '/api/machine_types',
    params: {
      search: search || undefined,
      status: status || undefined,
      service_id: serviceId || undefined,
    },
    filterDeps: [search, status, serviceId],
    enabled: canManage,
  });
  const { rows, total, totalPages, page, perPage, setPage, setPerPage } = dt;
  const query = dt.query;
  const meta = dt.meta;

  const statusLabel = STATUS_OPTIONS.find((o) => o.id === status)?.name;
  const serviceLabel = serviceOptions.find((o) => o.id === serviceId)?.name;

  const hasFilters = !!search || !!status || !!serviceId;

  const statusMut = useMutation({
    mutationFn: ({ id, next }: { id: number; next: 0 | 1 }) =>
      api.patch(`/api/machine_types/${id}/status`, { status: next }),
    onSuccess: () => {
      toast.success('Machine type status updated.');
      setDialog({ kind: 'none' });
      qc.invalidateQueries({ queryKey: ['machine-types'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not update status'),
  });

  const clearAll = () => {
    setSearchInput('');
    setStatus('');
    setServiceId('');
  };

  if (!canManage) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Machine Types</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to view machine types.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader
        title="Machine Types"
        total={total}
        actions={
          canCreate && (
            <Button size="sm" onClick={() => setDialog({ kind: 'create' })}>
              <Plus className="size-3.5" /> Add machine type
            </Button>
          )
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
            aria-label="Search machine types"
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
          icon={Wrench}
          label="Service"
          value={serviceLabel}
          onClear={() => setServiceId('')}
          popover={
            <ComboPicker
              title="Service"
              options={serviceOptions}
              value={serviceId}
              onChange={(v) => setServiceId(v)}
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
              <TableHead className="w-[46%]">Services</TableHead>
              <TableHead className="w-[14%]">Status</TableHead>
              <TableHead className="w-[90px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.isLoading &&
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-40" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-64" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
            {!query.isLoading &&
              rows.map((m) => (
                <MachineTypeRow
                  key={m.id}
                  m={m}
                  canEdit={canEdit}
                  canToggleActive={m.active ? canInactivate : canActivate}
                  toggling={statusMut.isPending && statusMut.variables?.id === m.id}
                  onEdit={() => setDialog({ kind: 'edit', id: m.id })}
                  onToggle={(next) =>
                    setDialog({ kind: 'toggle', id: m.id, name: m.name, nextActive: next })
                  }
                />
              ))}
          </TableBody>
        </Table>

        {!query.isLoading && rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <Cpu className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">
              {hasFilters ? 'No machine types match your filters' : 'No machine types yet'}
            </h3>
            {!hasFilters && canCreate && (
              <Button size="sm" className="mt-3" onClick={() => setDialog({ kind: 'create' })}>
                <Plus className="size-3.5" /> Add your first machine type
              </Button>
            )}
          </div>
        )}

        {query.error && (
          <div className="border-t border-hairline bg-danger-soft px-4 py-3 text-[12.5px] text-danger">
            Couldn't load machine types: {(query.error as Error).message}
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
        <MachineTypeFormDialog mode="create" open onOpenChange={(o) => !o && setDialog({ kind: 'none' })} />
      )}
      {dialog.kind === 'edit' && (
        <MachineTypeFormDialog
          mode="edit"
          machineTypeId={dialog.id}
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'none' })}
        />
      )}

      <StatusConfirmDialog
        open={dialog.kind === 'toggle'}
        onOpenChange={(o) => !o && setDialog({ kind: 'none' })}
        entity="machine type"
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

function MachineTypeRow({
  m,
  canEdit,
  canToggleActive,
  toggling,
  onEdit,
  onToggle,
}: {
  m: MachineType;
  canEdit: boolean;
  canToggleActive: boolean;
  toggling: boolean;
  onEdit: () => void;
  onToggle: (next: 0 | 1) => void;
}) {
  const serviceNames = (m.services ?? []).map((s) => s.name);
  return (
    <TableRow className="group">
      <TableCell className="py-2.5 pl-4">
        <div className="flex items-center gap-2">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent-cyan/10 text-accent-cyan">
            <Cpu className="size-3.5" />
          </div>
          <button
            type="button"
            onClick={canEdit ? onEdit : undefined}
            disabled={!canEdit}
            className="cursor-pointer truncate text-start text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan disabled:cursor-default disabled:hover:text-fg focus-visible:outline-none focus-visible:underline"
          >
            {m.name}
          </button>
        </div>
      </TableCell>
      <TableCell className="py-2.5">
        {serviceNames.length === 0 ? (
          <span className="text-[12px] text-fg-subtle">—</span>
        ) : (
          <div className="flex flex-wrap gap-1">
            {serviceNames.slice(0, 4).map((name, i) => (
              <Badge key={i} variant="neutral" className="text-[10.5px]">
                {name}
              </Badge>
            ))}
            {serviceNames.length > 4 && (
              <Badge variant="neutral" className="text-[10.5px]">
                +{serviceNames.length - 4}
              </Badge>
            )}
          </div>
        )}
      </TableCell>
      <TableCell className="py-2.5">
        <button
          type="button"
          disabled={!canToggleActive || toggling}
          onClick={() => onToggle(m.active ? 0 : 1)}
          title={
            canToggleActive
              ? m.active
                ? 'Click to deactivate'
                : 'Click to activate'
              : undefined
          }
          className="inline-flex cursor-pointer items-center gap-1 rounded-full outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-accent-cyan/50 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Badge variant={m.active ? 'success' : 'neutral'} dot>
            {m.active ? 'Active' : 'Inactive'}
          </Badge>
          {toggling && <Loader2 className="size-3 animate-spin text-fg-subtle" />}
        </button>
      </TableCell>
      <TableCell className="py-2.5 pr-3 text-end">
        <div className="flex items-center justify-end gap-0.5">
          {canToggleActive && (
            <RowIcon
              icon={m.active ? PowerOff : Power}
              label={m.active ? 'Deactivate' : 'Activate'}
              onClick={() => onToggle(m.active ? 0 : 1)}
              disabled={toggling}
              destructive={m.active}
            />
          )}
          {canEdit && <RowIcon icon={Pencil} label="Edit" onClick={onEdit} />}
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
