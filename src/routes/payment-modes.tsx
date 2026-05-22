import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  CreditCard,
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
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { PaymentModeFormDialog } from '@/components/payment-modes/payment-mode-form-dialog';
import { StatusConfirmDialog } from '@/components/ui/status-confirm-dialog';
import { PaymentModesSortDialog } from '@/components/payment-modes/payment-modes-sort-dialog';
import {
  PAYMENT_TYPE_OPTIONS,
  type PaymentMode,
  type PaymentModesDatatableResponse,
} from '@/components/payment-modes/types';
import { useAppDispatch, useAppSelector } from '@/store';
import {
  clearFilters,
  closeDialog,
  openDialog,
  setFilter,
  setPage,
  setPerPage,
  setSort,
} from '@/store/payment-modes-slice';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

export default function PaymentModesPage() {
  const qc = useQueryClient();
  const dispatch = useAppDispatch();
  const { filters, page, perPage, sort, dialog } = useAppSelector((s) => s.paymentModes);
  const { has } = usePermissions();

  // Page-entry gate uses the new dotted catalog; the API enforces
  // the same gate server-side and turns a missing perm into a 403.
  const canManage = has('payment_modes.list.view');
  const canCreate = has('payment_modes.create');
  const canSort = has('payment_modes.sort');

  const [nameInput, setNameInput] = useState(filters.name);
  useEffect(() => {
    const t = setTimeout(() => {
      if (nameInput !== filters.name) dispatch(setFilter({ key: 'name', value: nameInput.trim() }));
    }, 300);
    return () => clearTimeout(t);
  }, [nameInput, filters.name, dispatch]);

  const query = useQuery({
    queryKey: [
      'payment-modes',
      'datatable',
      page,
      perPage,
      filters.name,
      filters.paymentType,
      filters.type,
      sort.field,
      sort.dir,
    ],
    placeholderData: keepPreviousData,
    enabled: canManage,
    queryFn: () =>
      api.post<PaymentModesDatatableResponse>(
        '/api/payment_modes/datatable',
        {
          pagination: { page, perpage: perPage },
          sort: { field: sort.field, sort: sort.dir },
          query: {
            ...(filters.name ? { name: filters.name } : {}),
            ...(filters.paymentType ? { payment_type: filters.paymentType } : {}),
            ...(filters.type ? { type: filters.type } : {}),
          },
        },
        { raw: true },
      ),
  });

  const rows = query.data?.data ?? [];
  const meta = query.data?.meta;
  const total = meta?.total ?? 0;
  const totalPages = meta?.pages ?? 1;
  const perms = query.data?.permissions ?? {};
  const canEdit = canManage && perms.edit !== false && has('payment_modes.edit');
  const canDelete = canManage && perms.delete !== false && has('payment_modes.destroy');
  const canToggleActive = canManage && (has('payment_modes.activate') || has('payment_modes.deactivate'));

  const paymentTypeLabel = PAYMENT_TYPE_OPTIONS.find((o) => o.id === filters.paymentType)?.name;

  // Unique `type` values from the current page for the type-filter pill —
  // the legacy datatable doesn't ship a filter_values.type map, so we derive
  // one from the data we already have.
  const typeOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ id: string; name: string }> = [];
    for (const r of rows) {
      const raw = typeof r.type === 'string' ? r.type.toLowerCase() : '';
      if (raw && !seen.has(raw)) {
        seen.add(raw);
        out.push({ id: raw, name: raw.replace(/^\w/, (c) => c.toUpperCase()) });
      }
    }
    return out;
  }, [rows]);
  const typeLabel = typeOptions.find((o) => o.id === filters.type)?.name;

  const hasFilters = !!filters.name || !!filters.paymentType || !!filters.type;

  const statusMut = useMutation({
    mutationFn: ({ id, status }: { id: number; status: 0 | 1 }) =>
      api.post('/api/payment_modes/status', { id, status }),
    onSuccess: () => {
      toast.success('Status updated.');
      dispatch(closeDialog());
      qc.invalidateQueries({ queryKey: ['payment-modes'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not update status'),
  });

  const deleteMut = useMutation({
    mutationFn: (id: number) => api.delete(`/api/payment_modes/${id}`),
    onSuccess: () => {
      toast.success('Payment mode deleted.');
      dispatch(closeDialog());
      qc.invalidateQueries({ queryKey: ['payment-modes'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not delete payment mode'),
  });

  const onSort = (field: typeof sort.field) => {
    if (sort.field === field) {
      dispatch(setSort({ field, dir: sort.dir === 'asc' ? 'desc' : 'asc' }));
    } else {
      dispatch(setSort({ field, dir: 'asc' }));
    }
  };

  const clearAll = () => {
    setNameInput('');
    dispatch(clearFilters());
  };

  if (!canManage) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Payment Modes</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to view payment modes.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader
        title="Payment Modes"
        total={total}
        actions={
          <>
            {canSort && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => dispatch(openDialog({ kind: 'sort' }))}
              >
                <ArrowUpDown className="size-3.5" /> Reorder
              </Button>
            )}
            {canCreate && (
              <Button size="sm" onClick={() => dispatch(openDialog({ kind: 'create' }))}>
                <Plus className="size-3.5" /> Add payment mode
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
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder="Search by name…"
            aria-label="Search payment modes"
            className="h-8 w-full rounded-lg bg-elevated pl-9 pr-8 text-[12.5px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          />
          {nameInput && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setNameInput('');
                dispatch(setFilter({ key: 'name', value: '' }));
              }}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-5 items-center justify-center rounded text-fg-subtle hover:bg-surface hover:text-fg"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
        <FilterPill
          icon={CreditCard}
          label="Payment type"
          value={paymentTypeLabel}
          onClear={() => dispatch(setFilter({ key: 'paymentType', value: '' }))}
          popover={
            <RadioPicker
              title="Payment type"
              options={PAYMENT_TYPE_OPTIONS}
              value={filters.paymentType}
              onChange={(v) => dispatch(setFilter({ key: 'paymentType', value: v || '' }))}
            />
          }
        />
        {typeOptions.length > 0 && (
          <FilterPill
            icon={Tag}
            label="Type"
            value={typeLabel}
            onClear={() => dispatch(setFilter({ key: 'type', value: '' }))}
            popover={
              <RadioPicker
                title="Type"
                options={typeOptions}
                value={filters.type}
                onChange={(v) => dispatch(setFilter({ key: 'type', value: v || '' }))}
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
              <TableHead className="w-[34%] pl-4">
                <SortHeader label="Name" field="name" current={sort.field} dir={sort.dir} onSort={onSort} />
              </TableHead>
              <TableHead className="w-[18%]">
                <SortHeader label="Type" field="type" current={sort.field} dir={sort.dir} onSort={onSort} />
              </TableHead>
              <TableHead className="w-[22%]">
                <SortHeader label="Payment type" field="payment_type" current={sort.field} dir={sort.dir} onSort={onSort} />
              </TableHead>
              <TableHead className="w-[10%]">
                <SortHeader label="Status" field="active" current={sort.field} dir={sort.dir} onSort={onSort} />
              </TableHead>
              <TableHead className="w-[110px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.isLoading &&
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-40" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-20" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-28" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
            {!query.isLoading &&
              rows.map((r) => (
                <Row
                  key={r.id}
                  r={r}
                  canEdit={canEdit}
                  canDelete={canDelete}
                  canToggleActive={canToggleActive}
                  toggling={statusMut.isPending && statusMut.variables?.id === r.id}
                  onEdit={() => dispatch(openDialog({ kind: 'edit', id: r.id }))}
                  onDelete={() => dispatch(openDialog({ kind: 'delete', id: r.id, name: r.name }))}
                  onToggleStatus={(next) =>
                    dispatch(openDialog({ kind: 'toggle', id: r.id, name: r.name, nextActive: next }))
                  }
                />
              ))}
          </TableBody>
        </Table>

        {!query.isLoading && rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <CreditCard className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">
              {hasFilters ? 'No payment modes match your filters' : 'No payment modes yet'}
            </h3>
            {!hasFilters && canCreate && (
              <Button size="sm" className="mt-3" onClick={() => dispatch(openDialog({ kind: 'create' }))}>
                <Plus className="size-3.5" /> Add your first payment mode
              </Button>
            )}
          </div>
        )}

        {query.error && (
          <div className="border-t border-hairline bg-danger-soft px-4 py-3 text-[12.5px] text-danger">
            Couldn't load payment modes: {(query.error as Error).message}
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
                {(page - 1) * perPage + 1}–{Math.min(page * perPage, total)} of {total.toLocaleString()}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <Button variant="secondary" size="sm" disabled={page <= 1 || query.isFetching} onClick={() => dispatch(setPage(page - 1))}>
                <ChevronLeft className="size-3.5" /> Prev
              </Button>
              <div className="px-2 text-[12.5px] text-fg-muted">
                Page <span className="font-medium text-fg">{page}</span> of {totalPages}
              </div>
              <Button variant="secondary" size="sm" disabled={page >= totalPages || query.isFetching} onClick={() => dispatch(setPage(page + 1))}>
                Next <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        )}
      </Card>

      {dialog.kind === 'create' && (
        <PaymentModeFormDialog
          mode="create"
          open
          onOpenChange={(o) => !o && dispatch(closeDialog())}
        />
      )}
      {dialog.kind === 'edit' && (
        <PaymentModeFormDialog
          mode="edit"
          paymentModeId={dialog.id}
          open
          onOpenChange={(o) => !o && dispatch(closeDialog())}
        />
      )}
      {dialog.kind === 'sort' && (
        <PaymentModesSortDialog
          open
          onOpenChange={(o) => !o && dispatch(closeDialog())}
        />
      )}

      <Dialog
        open={dialog.kind === 'delete'}
        onOpenChange={(o) => !o && !deleteMut.isPending && dispatch(closeDialog())}
      >
        <DialogContent className="max-w-md p-0 overflow-hidden">
          {dialog.kind === 'delete' && (
            <>
              <DialogHero
                icon={Trash2}
                tone="danger"
                title="Delete payment mode?"
                description={<><span className="font-medium text-fg">{dialog.name}</span> will be removed. If it's referenced by any transaction, the deletion will be blocked.</>}
              />
              {deleteMut.error && (
                <div role="alert" className="mx-5 mt-3 rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
                  {(deleteMut.error as ApiError).message}
                </div>
              )}
              <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
                <Button variant="secondary" size="sm" onClick={() => dispatch(closeDialog())} disabled={deleteMut.isPending}>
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
        onOpenChange={(o) => !o && dispatch(closeDialog())}
        entity="payment mode"
        name={dialog.kind === 'toggle' ? dialog.name : ''}
        nextActive={dialog.kind === 'toggle' ? dialog.nextActive : 1}
        busy={statusMut.isPending}
        errorMessage={statusMut.error ? (statusMut.error as ApiError).message : null}
        onConfirm={() => {
          if (dialog.kind !== 'toggle') return;
          statusMut.mutate({ id: dialog.id, status: dialog.nextActive });
        }}
      />
    </div>
  );
}

function Row({
  r,
  canEdit,
  canDelete,
  canToggleActive,
  toggling,
  onEdit,
  onDelete,
  onToggleStatus,
}: {
  r: PaymentMode;
  canEdit: boolean;
  canDelete: boolean;
  canToggleActive: boolean;
  toggling: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onToggleStatus: (next: 0 | 1) => void;
}) {
  const active = r.active === 1 || r.active === true;
  return (
    <TableRow className="group">
      <TableCell className="py-2.5 pl-4">
        <div className="flex items-center gap-2">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent-cyan/10 text-accent-cyan">
            <CreditCard className="size-3.5" />
          </div>
          <button
            type="button"
            onClick={canEdit ? onEdit : undefined}
            disabled={!canEdit}
            className="block max-w-full cursor-pointer truncate text-start text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan disabled:cursor-default disabled:hover:text-fg focus-visible:outline-none focus-visible:underline"
          >
            {r.name}
          </button>
        </div>
      </TableCell>
      <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
        <span className="truncate">{r.type || '—'}</span>
      </TableCell>
      <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
        <span className="truncate">{String(r.payment_type) || '—'}</span>
      </TableCell>
      <TableCell className="py-2.5">
        <button
          type="button"
          disabled={!canToggleActive || toggling}
          onClick={() => onToggleStatus(active ? 0 : 1)}
          title={canToggleActive ? (active ? 'Click to deactivate' : 'Click to activate') : undefined}
          className="inline-flex cursor-pointer items-center gap-1 rounded-full outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-accent-cyan/50 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Badge variant={active ? 'success' : 'neutral'} dot>
            {active ? 'Active' : 'Inactive'}
          </Badge>
          {toggling && <Loader2 className="size-3 animate-spin text-fg-subtle" />}
        </button>
      </TableCell>
      <TableCell className="py-2.5 pr-3 text-end">
        <div className="flex items-center justify-end gap-0.5">
          {canToggleActive && (
            <RowIcon
              icon={active ? PowerOff : Power}
              label={active ? 'Deactivate' : 'Activate'}
              onClick={() => onToggleStatus(active ? 0 : 1)}
              disabled={toggling}
              destructive={active}
            />
          )}
          {canEdit && (
            <RowIcon icon={Pencil} label="Edit" onClick={onEdit} />
          )}
          {canDelete && (
            <RowIcon icon={Trash2} label="Delete" destructive onClick={onDelete} />
          )}
        </div>
      </TableCell>
    </TableRow>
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
  field: 'name' | 'type' | 'payment_type' | 'active' | 'sort_number';
  current: 'name' | 'type' | 'payment_type' | 'active' | 'sort_number';
  dir: 'asc' | 'desc';
  onSort: (f: 'name' | 'type' | 'payment_type' | 'active' | 'sort_number') => void;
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
