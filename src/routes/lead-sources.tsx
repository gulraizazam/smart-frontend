import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Megaphone,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Search,
  Tag,
  X,
} from 'lucide-react';
import { FilterPill, RadioPicker } from '@/components/filters/filter-pill';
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
import { LeadSourceFormDialog } from '@/components/lead-sources/lead-source-form-dialog';
import { LeadSourcesSortDialog } from '@/components/lead-sources/lead-sources-sort-dialog';
import { StatusConfirmDialog } from '@/components/ui/status-confirm-dialog';
import type { LeadSource } from '@/components/lead-sources/types';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { useGetDataTable } from '@/lib/use-get-data-table';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

type DialogState =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; id: number }
  | { kind: 'toggle'; id: number; name: string; nextActive: 0 | 1 }
  | { kind: 'sort' };

const STATUS_OPTIONS = [
  { id: '1', name: 'Active' },
  { id: '0', name: 'Inactive' },
];

export default function LeadSourcesPage() {
  const qc = useQueryClient();
  const { has } = usePermissions();

  const canManage = has('lead_sources_manage');
  const canCreate = has('lead_sources_create');
  const canEdit = has('lead_sources_edit');
  const canSort = has('lead_sources_sort');
  const canViewInactive = has('view_inactive_leadsources');
  const canActivate = has('lead_sources_active');
  const canInactivate = has('lead_sources_inactive');

  const [searchInput, setSearchInput] = useState('');
  const search = useDebouncedValue(searchInput.trim(), 300);
  const [status, setStatus] = useState<'' | '0' | '1'>('');
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });

  const dt = useGetDataTable<LeadSource>({
    feature: 'lead-sources',
    endpoint: '/api/lead_sources',
    params: {
      search: search || undefined,
      status: status || undefined,
    },
    filterDeps: [search, status],
    enabled: canManage,
  });
  const { rows, total, totalPages, page, perPage, setPage, setPerPage } = dt;
  const query = dt.query;
  const meta = dt.meta;

  const statusLabel = STATUS_OPTIONS.find((o) => o.id === status)?.name;
  const hasFilters = !!search || !!status;

  const statusMut = useMutation({
    mutationFn: ({ id, next }: { id: number; next: 0 | 1 }) =>
      api.patch(`/api/lead_sources/${id}/status`, { status: next }),
    onSuccess: () => {
      toast.success('Lead source status updated.');
      setDialog({ kind: 'none' });
      qc.invalidateQueries({ queryKey: ['lead-sources'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not update status'),
  });

  const clearAll = () => {
    setSearchInput('');
    setStatus('');
  };

  if (!canManage) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Lead Sources</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to view lead sources.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader
        title="Lead Sources"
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
                <Plus className="size-3.5" /> Add source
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
            aria-label="Search lead sources"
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
              <TableHead className="w-[60%] pl-4">Name</TableHead>
              <TableHead className="w-[16%]">Status</TableHead>
              <TableHead className="w-[12%]">Sort #</TableHead>
              <TableHead className="w-[90px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.isLoading &&
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-40" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-10" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
            {!query.isLoading &&
              rows.map((s) => (
                <LeadSourceRow
                  key={s.id}
                  s={s}
                  canEdit={canEdit}
                  canToggleActive={s.active ? canInactivate : canActivate}
                  toggling={statusMut.isPending && statusMut.variables?.id === s.id}
                  onEdit={() => setDialog({ kind: 'edit', id: s.id })}
                  onToggle={(next) =>
                    setDialog({ kind: 'toggle', id: s.id, name: s.name, nextActive: next })
                  }
                />
              ))}
          </TableBody>
        </Table>

        {!query.isLoading && rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <Megaphone className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">
              {hasFilters ? 'No lead sources match your filters' : 'No lead sources yet'}
            </h3>
            {!hasFilters && canCreate && (
              <Button size="sm" className="mt-3" onClick={() => setDialog({ kind: 'create' })}>
                <Plus className="size-3.5" /> Add your first source
              </Button>
            )}
          </div>
        )}

        {query.error && (
          <div className="border-t border-hairline bg-danger-soft px-4 py-3 text-[12.5px] text-danger">
            Couldn't load lead sources: {(query.error as Error).message}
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
        <LeadSourceFormDialog mode="create" open onOpenChange={(o) => !o && setDialog({ kind: 'none' })} />
      )}
      {dialog.kind === 'edit' && (
        <LeadSourceFormDialog
          mode="edit"
          sourceId={dialog.id}
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'none' })}
        />
      )}
      {dialog.kind === 'sort' && (
        <LeadSourcesSortDialog open onOpenChange={(o) => !o && setDialog({ kind: 'none' })} />
      )}

      <StatusConfirmDialog
        open={dialog.kind === 'toggle'}
        onOpenChange={(o) => !o && setDialog({ kind: 'none' })}
        entity="lead source"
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

function LeadSourceRow({
  s,
  canEdit,
  canToggleActive,
  toggling,
  onEdit,
  onToggle,
}: {
  s: LeadSource;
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
            <Megaphone className="size-3.5" />
          </div>
          <button
            type="button"
            onClick={canEdit ? onEdit : undefined}
            disabled={!canEdit}
            className="cursor-pointer truncate text-start text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan disabled:cursor-default disabled:hover:text-fg focus-visible:outline-none focus-visible:underline"
          >
            {s.name}
          </button>
        </div>
      </TableCell>
      <TableCell className="py-2.5">
        <button
          type="button"
          disabled={!canToggleActive || toggling}
          onClick={() => onToggle(s.active ? 0 : 1)}
          title={
            canToggleActive
              ? s.active
                ? 'Click to deactivate'
                : 'Click to activate'
              : undefined
          }
          className="inline-flex cursor-pointer items-center gap-1 rounded-full outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-accent-cyan/50 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Badge variant={s.active ? 'success' : 'neutral'} dot>
            {s.active ? 'Active' : 'Inactive'}
          </Badge>
          {toggling && <Loader2 className="size-3 animate-spin text-fg-subtle" />}
        </button>
      </TableCell>
      <TableCell className="py-2.5 text-[12.5px] text-fg-muted nums-tabular">
        {s.sort_number ?? '—'}
      </TableCell>
      <TableCell className="py-2.5 pr-3 text-end">
        <div className="flex items-center justify-end gap-0.5">
          {canToggleActive && (
            <RowIcon
              icon={s.active ? PowerOff : Power}
              label={s.active ? 'Deactivate' : 'Activate'}
              onClick={() => onToggle(s.active ? 0 : 1)}
              disabled={toggling}
              destructive={s.active}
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
