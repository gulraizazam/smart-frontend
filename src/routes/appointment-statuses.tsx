import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  Loader2,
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
import { AppointmentStatusFormDialog } from '@/components/appointment-statuses/appointment-status-form-dialog';
import { StatusConfirmDialog } from '@/components/ui/status-confirm-dialog';
import type { AppointmentStatus } from '@/components/appointment-statuses/types';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { useGetDataTable } from '@/lib/use-get-data-table';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

type DialogState =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; id: number }
  | { kind: 'delete'; id: number; name: string }
  | { kind: 'toggle'; id: number; name: string; nextActive: 0 | 1 };

const STATUS_OPTIONS = [
  { id: '1', name: 'Active' },
  { id: '0', name: 'Inactive' },
];

const TOP_LEVEL_OPTION = { id: '0', name: 'Top-level only' };

export default function AppointmentStatusesPage() {
  const qc = useQueryClient();
  const { has } = usePermissions();

  const canManage = has('appointment_statuses_manage');
  const canCreate = has('appointment_statuses_create');
  const canEdit = has('appointment_statuses_edit');
  const canDelete = has('appointment_statuses_destroy');
  const canViewInactive = has('view_inactive_appointmentstatuses');
  const canActivate = has('appointment_statuses_active');
  const canInactivate = has('appointment_statuses_inactive');

  const [searchInput, setSearchInput] = useState('');
  const search = useDebouncedValue(searchInput.trim(), 300);
  const [status, setStatus] = useState<'' | '0' | '1'>('');
  const [parentId, setParentId] = useState<string>('');
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });

  // Parents lookup is also the source for the Parent filter options —
  // "Top-level only" (`parent_id=0`) is prepended by the filter itself.
  const parents = useQuery({
    queryKey: ['appointment-statuses', 'parents'],
    queryFn: () => api.get<AppointmentStatus[]>('/api/appointment_statuses/parents'),
    enabled: canManage,
  });

  const parentOptions = useMemo(
    () => [
      TOP_LEVEL_OPTION,
      ...(parents.data ?? []).map((p) => ({ id: String(p.id), name: p.name })),
    ],
    [parents.data],
  );

  const dt = useGetDataTable<AppointmentStatus>({
    feature: 'appointment-statuses',
    endpoint: '/api/appointment_statuses',
    params: {
      search: search || undefined,
      status: status || undefined,
      parent_id: parentId || undefined,
    },
    filterDeps: [search, status, parentId],
    enabled: canManage,
  });
  const { rows, total, totalPages, page, perPage, setPage, setPerPage } = dt;
  const query = dt.query;
  const meta = dt.meta;

  const statusLabel = STATUS_OPTIONS.find((o) => o.id === status)?.name;
  const parentLabel = parentOptions.find((o) => o.id === parentId)?.name;

  const hasFilters = !!search || !!status || !!parentId;

  // Optimistic toggle — flip the row's `active` flag in every cached
  // index page before the request lands so the badge reacts instantly.
  // Snapshot the matching pages so onError can rollback if the server
  // rejects, and onSettled re-validates against the server in the
  // background to reconcile any drift.
  const statusMut = useMutation({
    mutationFn: ({ id, next }: { id: number; next: 0 | 1 }) =>
      api.patch(`/api/appointment_statuses/${id}/status`, { status: next }),
    onMutate: async ({ id, next }) => {
      await qc.cancelQueries({ queryKey: ['appointment-statuses', 'index'] });
      const snapshots = qc.getQueriesData<{ items: AppointmentStatus[] }>({
        queryKey: ['appointment-statuses', 'index'],
      });
      qc.setQueriesData<{ items: AppointmentStatus[] }>(
        { queryKey: ['appointment-statuses', 'index'] },
        (prev) =>
          prev
            ? {
                ...prev,
                items: prev.items.map((r) => (r.id === id ? { ...r, active: !!next } : r)),
              }
            : prev,
      );
      return { snapshots };
    },
    onError: (err, _vars, ctx) => {
      ctx?.snapshots.forEach(([key, value]) => {
        qc.setQueryData(key, value);
      });
      toast.error((err as ApiError).message || 'Could not update status');
    },
    onSuccess: () => {
      toast.success('Status updated.');
      setDialog({ kind: 'none' });
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['appointment-statuses'] });
    },
  });

  const deleteMut = useMutation({
    // The new REST group doesn't expose DELETE; the legacy route at the
    // same path is still wired up and remains the canonical destroy
    // endpoint. Response envelope is compatible with api.delete.
    mutationFn: (id: number) => api.delete(`/api/appointment_statuses/${id}`),
    onSuccess: () => {
      toast.success('Appointment status deleted.');
      setDialog({ kind: 'none' });
      qc.invalidateQueries({ queryKey: ['appointment-statuses'] });
    },
    onError: (err) => {
      const e = err as ApiError;
      // Keep the dialog open on child-record conflicts so the server's
      // message stays visible instead of flashing a toast-and-close.
      if (e.status !== 409) {
        toast.error(e.message || 'Could not delete appointment status');
      }
    },
  });

  const clearAll = () => {
    setSearchInput('');
    setStatus('');
    setParentId('');
  };

  if (!canManage) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Appointment Statuses</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to view appointment statuses.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader
        title="Appointment Statuses"
        total={total}
        actions={
          canCreate && (
            <Button size="sm" onClick={() => setDialog({ kind: 'create' })}>
              <Plus className="size-3.5" /> Add status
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
            aria-label="Search appointment statuses"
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
          icon={CalendarCheck}
          label="Parent"
          value={parentLabel}
          onClear={() => setParentId('')}
          popover={
            <ComboPicker
              title="Parent"
              options={parentOptions}
              value={parentId}
              onChange={(v) => setParentId(v)}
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
              <TableHead className="w-[26%] pl-4">Name</TableHead>
              <TableHead className="w-[18%]">Parent</TableHead>
              <TableHead className="w-[32%]">Flags</TableHead>
              <TableHead className="w-[12%]">Status</TableHead>
              <TableHead className="w-[90px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.isLoading &&
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-40" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-20" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-48" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
            {!query.isLoading &&
              rows.map((s) => (
                <StatusRow
                  key={s.id}
                  s={s}
                  canEdit={canEdit}
                  canDelete={canDelete}
                  canToggleActive={s.active ? canInactivate : canActivate}
                  toggling={statusMut.isPending && statusMut.variables?.id === s.id}
                  onEdit={() => setDialog({ kind: 'edit', id: s.id })}
                  onDelete={() => setDialog({ kind: 'delete', id: s.id, name: s.name })}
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
              <CalendarCheck className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">
              {hasFilters ? 'No statuses match your filters' : 'No appointment statuses yet'}
            </h3>
            {!hasFilters && canCreate && (
              <Button size="sm" className="mt-3" onClick={() => setDialog({ kind: 'create' })}>
                <Plus className="size-3.5" /> Add your first status
              </Button>
            )}
          </div>
        )}

        {query.error && (
          <div className="border-t border-hairline bg-danger-soft px-4 py-3 text-[12.5px] text-danger">
            Couldn't load appointment statuses: {(query.error as Error).message}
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
        <AppointmentStatusFormDialog
          mode="create"
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'none' })}
        />
      )}
      {dialog.kind === 'edit' && (
        <AppointmentStatusFormDialog
          mode="edit"
          statusId={dialog.id}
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
            title="Delete appointment status?"
            description="The server blocks deletion if any appointments still reference this status."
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

      <StatusConfirmDialog
        open={dialog.kind === 'toggle'}
        onOpenChange={(o) => !o && setDialog({ kind: 'none' })}
        entity="appointment status"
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

function StatusRow({
  s,
  canEdit,
  canDelete,
  canToggleActive,
  toggling,
  onEdit,
  onDelete,
  onToggle,
}: {
  s: AppointmentStatus;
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
            <CalendarCheck className="size-3.5" />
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
      <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
        {s.parent_name ?? '—'}
      </TableCell>
      <TableCell className="py-2.5">
        <FlagBadges s={s} />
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
          {canDelete && <RowIcon icon={Trash2} label="Delete" destructive onClick={onDelete} />}
        </div>
      </TableCell>
    </TableRow>
  );
}

function FlagBadges({ s }: { s: AppointmentStatus }) {
  const flags: Array<{
    key: string;
    label: string;
    on: boolean;
    tone: 'brand' | 'success' | 'warning' | 'danger' | 'neutral';
  }> = [
    { key: 'is_default', label: 'Default', on: s.is_default, tone: 'brand' },
    { key: 'is_arrived', label: 'Arrived', on: s.is_arrived, tone: 'warning' },
    { key: 'is_converted', label: 'Converted', on: s.is_converted, tone: 'success' },
    { key: 'is_cancelled', label: 'Cancelled', on: s.is_cancelled, tone: 'danger' },
    { key: 'is_unscheduled', label: 'Unscheduled', on: s.is_unscheduled, tone: 'neutral' },
  ];
  const on = flags.filter((f) => f.on);
  if (on.length === 0) return <span className="text-[12px] text-fg-subtle">—</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {on.map((f) => (
        <Badge key={f.key} variant={f.tone}>
          {f.label}
        </Badge>
      ))}
    </div>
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
