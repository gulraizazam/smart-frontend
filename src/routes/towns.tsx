import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  Loader2,
  Map,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Tag,
} from 'lucide-react';
import { ComboPicker, FilterPill, RadioPicker } from '@/components/filters/filter-pill';
import { api, ApiError } from '@/lib/api';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorBox } from '@/components/ui/error-box';
import { RowActionsMenu } from '@/components/ui/row-actions-menu';
import { DataTablePagination } from '@/components/ui/data-table-pagination';
import { DataTableToolbar } from '@/components/ui/data-table-toolbar';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { StatusConfirmDialog } from '@/components/ui/status-confirm-dialog';
import { TownFormDialog } from '@/components/towns/town-form-dialog';
import type { Town } from '@/components/towns/types';
import type { CityDropdownItem } from '@/components/cities/types';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { useGetDataTable } from '@/lib/use-get-data-table';

type DialogState =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; id: number }
  | { kind: 'toggle'; id: number; name: string; nextActive: 0 | 1 };

const STATUS_OPTIONS = [
  { id: '1', name: 'Active' },
  { id: '0', name: 'Inactive' },
];

export default function TownsPage() {
  const qc = useQueryClient();
  const { has } = usePermissions();

  const canManage = has('towns_manage');
  const canCreate = has('towns_create');
  const canEdit = has('towns_edit');
  const canViewInactive = has('view_inactive_towns');
  const canActivate = has('towns_active');
  const canInactivate = has('towns_inactive');

  const [searchInput, setSearchInput] = useState('');
  const search = useDebouncedValue(searchInput.trim(), 300);
  const [status, setStatus] = useState<'' | '0' | '1'>('');
  const [cityId, setCityId] = useState<string>('');
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });

  const citiesDropdown = useQuery({
    queryKey: ['cities', 'dropdown'],
    queryFn: () => api.get<CityDropdownItem[]>('/api/cities/dropdown'),
    enabled: canManage,
  });

  const cityOptions = useMemo(
    () => (citiesDropdown.data ?? []).map((c) => ({ id: String(c.id), name: c.name })),
    [citiesDropdown.data],
  );

  const dt = useGetDataTable<Town>({
    feature: 'towns',
    endpoint: '/api/towns',
    params: {
      search: search || undefined,
      status: status || undefined,
      city_id: cityId || undefined,
    },
    filterDeps: [search, status, cityId],
    enabled: canManage,
  });
  const { rows, total, totalPages, page, perPage, setPage, setPerPage } = dt;
  const query = dt.query;

  const statusLabel = STATUS_OPTIONS.find((o) => o.id === status)?.name;
  const cityLabel = cityOptions.find((o) => o.id === cityId)?.name;

  const hasFilters = !!search || !!status || !!cityId;

  const statusMut = useMutation({
    mutationFn: ({ id, next }: { id: number; next: 0 | 1 }) =>
      api.patch(`/api/towns/${id}/status`, { status: next }),
    onSuccess: () => {
      toast.success('Town status updated.');
      setDialog({ kind: 'none' });
      qc.invalidateQueries({ queryKey: ['towns'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not update status'),
  });

  const clearAll = () => {
    setSearchInput('');
    setStatus('');
    setCityId('');
  };

  if (!canManage) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Towns</h1>
          <p className="mt-2 text-13 text-fg-muted">
            You don't have permission to view towns.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight">Towns</h1>
          {total > 0 && (
            <span className="text-13 text-fg-subtle nums-tabular">
              <span className="font-medium text-fg-muted">{total.toLocaleString()}</span> total
            </span>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {canCreate && (
            <Button size="sm" onClick={() => setDialog({ kind: 'create' })}>
              <Plus className="size-3.5" /> Add town
            </Button>
          )}
        </div>
      </div>

      <DataTableToolbar
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        searchPlaceholder="Search by name…"
        searchAriaLabel="Search towns"
        hasFilters={hasFilters}
        onClearFilters={clearAll}
      >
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
      </DataTableToolbar>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[38%] pl-4">Name</TableHead>
              <TableHead className="w-[28%]">City</TableHead>
              <TableHead className="w-[14%]">Status</TableHead>
              <TableHead className="w-[90px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.isLoading &&
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-40" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-28" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
            {!query.isLoading &&
              rows.map((t) => (
                <TownRow
                  key={t.id}
                  t={t}
                  canEdit={canEdit}
                  canToggleActive={t.active ? canInactivate : canActivate}
                  toggling={statusMut.isPending && statusMut.variables?.id === t.id}
                  onEdit={() => setDialog({ kind: 'edit', id: t.id })}
                  onToggle={(next) =>
                    setDialog({ kind: 'toggle', id: t.id, name: t.name, nextActive: next })
                  }
                />
              ))}
          </TableBody>
        </Table>

        {!query.isLoading && rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <Map className="size-5" />
            </div>
            <h3 className="mt-4 text-14 font-medium text-fg">
              {hasFilters ? 'No towns match your filters' : 'No towns yet'}
            </h3>
            {!hasFilters && canCreate && (
              <Button size="sm" className="mt-3" onClick={() => setDialog({ kind: 'create' })}>
                <Plus className="size-3.5" /> Add your first town
              </Button>
            )}
          </div>
        )}

        {query.error && (
          <ErrorBox className="rounded-none border-t border-hairline">
            Couldn't load towns: {(query.error as Error).message}
          </ErrorBox>
        )}

        {rows.length > 0 && (
          <DataTablePagination
            page={page}
            perPage={perPage}
            total={total}
            totalPages={totalPages}
            onPageChange={setPage}
            onPerPageChange={setPerPage}
            isFetching={query.isFetching}
          />
        )}
      </Card>

      {dialog.kind === 'create' && (
        <TownFormDialog mode="create" open onOpenChange={(o) => !o && setDialog({ kind: 'none' })} />
      )}
      {dialog.kind === 'edit' && (
        <TownFormDialog
          mode="edit"
          townId={dialog.id}
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'none' })}
        />
      )}

      <StatusConfirmDialog
        open={dialog.kind === 'toggle'}
        onOpenChange={(o) => !o && setDialog({ kind: 'none' })}
        entity="town"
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

function TownRow({
  t,
  canEdit,
  canToggleActive,
  toggling,
  onEdit,
  onToggle,
}: {
  t: Town;
  canEdit: boolean;
  canToggleActive: boolean;
  toggling: boolean;
  onEdit: () => void;
  onToggle: (next: 0 | 1) => void;
}) {
  return (
    <TableRow className="group">
      <TableCell className="py-2.5 pl-4">
        <div className="flex items-center gap-2">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent-cyan/10 text-accent-cyan">
            <Map className="size-3.5" />
          </div>
          <button
            type="button"
            onClick={canEdit ? onEdit : undefined}
            disabled={!canEdit}
            className="cursor-pointer truncate text-start text-13 font-medium text-fg transition-colors hover:text-accent-cyan disabled:cursor-default disabled:hover:text-fg focus-visible:outline-none focus-visible:underline"
          >
            {t.name}
          </button>
        </div>
      </TableCell>
      <TableCell className="py-2.5 text-12p5 text-fg-muted">
        {t.city_name ? (
          <span className="inline-flex items-center gap-1">
            <Building2 className="size-3 text-fg-subtle" aria-hidden />
            {t.city_name}
          </span>
        ) : (
          '—'
        )}
      </TableCell>
      <TableCell className="py-2.5">
        <button
          type="button"
          disabled={!canToggleActive || toggling}
          onClick={() => onToggle(t.active ? 0 : 1)}
          title={
            canToggleActive
              ? t.active
                ? 'Click to deactivate'
                : 'Click to activate'
              : undefined
          }
          className="inline-flex cursor-pointer items-center gap-1 rounded-full outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-accent-cyan/50 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Badge variant={t.active ? 'success' : 'neutral'} dot>
            {t.active ? 'Active' : 'Inactive'}
          </Badge>
          {toggling && <Loader2 className="size-3 animate-spin text-fg-subtle" />}
        </button>
      </TableCell>
      <TableCell className="py-2.5 pr-3 text-end">
        <RowActionsMenu
          label={`Actions for ${t.name || 'town'}`}
          actions={[
            {
              icon: t.active ? PowerOff : Power,
              label: t.active ? 'Deactivate' : 'Activate',
              destructive: t.active,
              disabled: toggling,
              hidden: !canToggleActive,
              onClick: () => onToggle(t.active ? 0 : 1),
            },
            { icon: Pencil, label: 'Edit', hidden: !canEdit, onClick: onEdit },
          ]}
        />
      </TableCell>
    </TableRow>
  );
}
