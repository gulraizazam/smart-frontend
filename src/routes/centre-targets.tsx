import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import {
  AlertTriangle,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Pencil,
  Plus,
  Target,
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
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { CentreTargetFormDialog } from '@/components/centre-targets/centre-target-form-dialog';
import type {
  CentreTarget,
  CentreTargetFormData,
  CentreTargetsIndexResponse,
} from '@/components/centre-targets/types';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

type DialogState =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; id: number }
  | { kind: 'delete'; id: number; label: string };

export default function CentreTargetsPage() {
  const qc = useQueryClient();
  const { has } = usePermissions();

  const canManage = has('centre_targets_manage');
  const canCreate = has('centre_targets_create');
  const canEdit = has('centre_targets_edit');
  const canDelete = has('centre_targets_destroy');

  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [year, setYear] = useState<string>('');
  const [month, setMonth] = useState<string>('');
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });

  const formData = useQuery({
    queryKey: ['centre-targets', 'form-data'],
    queryFn: () => api.get<CentreTargetFormData>('/api/centre_targets/form-data'),
    enabled: canManage,
  });

  const monthOptions = useMemo(
    () =>
      (formData.data?.months ?? []).map((m) => ({ id: String(m.id), name: m.name })),
    [formData.data?.months],
  );
  const yearOptions = useMemo(
    () => (formData.data?.years ?? []).map((y) => ({ id: String(y), name: String(y) })),
    [formData.data?.years],
  );

  const query = useQuery({
    queryKey: ['centre-targets', 'index', page, perPage, year, month],
    placeholderData: keepPreviousData,
    enabled: canManage,
    queryFn: () => {
      const qs = new URLSearchParams();
      qs.set('page', String(page));
      qs.set('per_page', String(perPage));
      if (year) qs.set('year', year);
      if (month) qs.set('month', month);
      return api.get<CentreTargetsIndexResponse>(
        `/api/centre_targets?${qs.toString()}`,
      );
    },
  });

  const rows = query.data?.items ?? [];
  const meta = query.data?.meta;
  const total = meta?.total ?? 0;
  const totalPages = meta?.last_page ?? 1;
  const yearLabel = yearOptions.find((o) => o.id === year)?.name;
  const monthLabel = monthOptions.find((o) => o.id === month)?.name;
  const hasFilters = !!year || !!month;

  const deleteMut = useMutation({
    mutationFn: (id: number) => api.delete(`/api/centre_targets/${id}`),
    onSuccess: () => {
      toast.success('Centre target deleted.');
      setDialog({ kind: 'none' });
      qc.invalidateQueries({ queryKey: ['centre-targets'] });
    },
    onError: (err) => {
      const e = err as ApiError;
      if (e.status !== 409) {
        toast.error(e.message || 'Could not delete centre target');
      }
    },
  });

  const clearAll = () => {
    setYear('');
    setMonth('');
    setPage(1);
  };

  if (!canManage) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Centre Targets</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to view centre targets.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight">Centre Targets</h1>
          {total > 0 && (
            <span className="text-[13px] text-fg-subtle nums-tabular">
              <span className="font-medium text-fg-muted">{total.toLocaleString()}</span> total
            </span>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {canCreate && (
            <Button size="sm" onClick={() => setDialog({ kind: 'create' })}>
              <Plus className="size-3.5" /> Add target
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <FilterPill
          icon={CalendarRange}
          label="Year"
          value={yearLabel}
          onClear={() => setYear('')}
          popover={
            <ComboPicker
              title="Year"
              options={yearOptions}
              value={year}
              onChange={(v) => {
                setYear(v);
                setPage(1);
              }}
            />
          }
        />
        <FilterPill
          icon={CalendarRange}
          label="Month"
          value={monthLabel}
          onClear={() => setMonth('')}
          popover={
            <ComboPicker
              title="Month"
              options={monthOptions}
              value={month}
              onChange={(v) => {
                setMonth(v);
                setPage(1);
              }}
            />
          }
        />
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
              <TableHead className="w-[18%] pl-4">Month</TableHead>
              <TableHead className="w-[12%]">Year</TableHead>
              <TableHead className="w-[16%]">Working days</TableHead>
              <TableHead className="w-[18%]">Centres</TableHead>
              <TableHead className="w-[24%] text-end">Total target</TableHead>
              <TableHead className="w-[90px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.isLoading &&
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-14" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-10" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-16" /></TableCell>
                  <TableCell className="py-2.5 text-end"><Skeleton className="h-4 w-20 ml-auto" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
            {!query.isLoading &&
              rows.map((t) => (
                <TargetRow
                  key={t.id}
                  t={t}
                  canEdit={canEdit}
                  canDelete={canDelete}
                  onEdit={() => setDialog({ kind: 'edit', id: t.id })}
                  onDelete={() =>
                    setDialog({
                      kind: 'delete',
                      id: t.id,
                      label: `${t.month_name ?? t.month} ${t.year}`,
                    })
                  }
                />
              ))}
          </TableBody>
        </Table>

        {!query.isLoading && rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <Target className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">
              {hasFilters ? 'No targets match your filters' : 'No centre targets yet'}
            </h3>
            {!hasFilters && canCreate && (
              <Button size="sm" className="mt-3" onClick={() => setDialog({ kind: 'create' })}>
                <Plus className="size-3.5" /> Add your first target
              </Button>
            )}
          </div>
        )}

        {query.error && (
          <div className="border-t border-hairline bg-danger-soft px-4 py-3 text-[12.5px] text-danger">
            Couldn't load centre targets: {(query.error as Error).message}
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
        <CentreTargetFormDialog
          mode="create"
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'none' })}
        />
      )}
      {dialog.kind === 'edit' && (
        <CentreTargetFormDialog
          mode="edit"
          centreTargetId={dialog.id}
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
            icon={AlertTriangle}
            title="Delete centre target?"
            description="The monthly row and its per-centre amounts will be soft-deleted."
            tone="danger"
          />
          {dialog.kind === 'delete' && (
            <div className="px-5 py-4 space-y-3">
              <p className="text-[13px] text-fg-muted">
                <span className="font-medium text-fg">{dialog.label}</span> will be removed.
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

function TargetRow({
  t,
  canEdit,
  canDelete,
  onEdit,
  onDelete,
}: {
  t: CentreTarget;
  canEdit: boolean;
  canDelete: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <TableRow className="group">
      <TableCell className="py-2.5 pl-4">
        <div className="flex items-center gap-2">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent-cyan/10 text-accent-cyan">
            <Target className="size-3.5" />
          </div>
          <button
            type="button"
            onClick={canEdit ? onEdit : undefined}
            disabled={!canEdit}
            className="truncate text-start text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan disabled:hover:text-fg focus-visible:outline-none focus-visible:underline"
          >
            {t.month_name ?? t.month ?? '—'}
          </button>
        </div>
      </TableCell>
      <TableCell className="py-2.5 text-[12.5px] text-fg-muted nums-tabular">
        {t.year ?? '—'}
      </TableCell>
      <TableCell className="py-2.5 text-[12.5px] text-fg-muted nums-tabular">
        {t.working_days ?? '—'}
      </TableCell>
      <TableCell className="py-2.5 text-[12.5px] text-fg-muted nums-tabular">
        {t.centres ? t.centres.length : '—'}
      </TableCell>
      <TableCell className="py-2.5 text-end text-[13px] font-medium text-fg nums-tabular">
        {typeof t.total_target_amount === 'number'
          ? t.total_target_amount.toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })
          : '—'}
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
