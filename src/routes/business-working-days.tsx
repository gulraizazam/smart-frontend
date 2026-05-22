import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarCheck,
  CalendarDays,
  CalendarX,
  Check,
  Loader2,
  Pencil,
  Plus,
  RefreshCcw,
  Save,
  Trash2,
} from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { ExceptionFormDialog } from '@/components/business-working-days/exception-form-dialog';
import {
  WEEKDAYS,
  type BusinessWorkingDaysResponse,
  type WorkingDayException,
  type WorkingDaysMap,
  type WeekdayKey,
} from '@/components/business-working-days/types';

type DialogState =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; exception: WorkingDayException }
  | { kind: 'delete'; exception: WorkingDayException };

const DEFAULT_WEEK: WorkingDaysMap = {
  monday: true,
  tuesday: true,
  wednesday: true,
  thursday: true,
  friday: true,
  saturday: true,
  sunday: false,
};

export default function BusinessWorkingDaysPage() {
  const qc = useQueryClient();
  const { has } = usePermissions();
  // `canManage` here is "page works at all" — gated on view; the
  // backend further gates writes (save weekly, exception CRUD) on
  // `business_working_days.edit`. Splitting is overkill for this small
  // page so the SPA just refuses entry when view is missing.
  const canManage = has('business_working_days.list.view') || has('business_working_days.edit');
  const canEdit = has('business_working_days.edit');

  const [week, setWeek] = useState<WorkingDaysMap>(DEFAULT_WEEK);
  const [weekDirty, setWeekDirty] = useState(false);
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });

  const query = useQuery({
    queryKey: ['business-working-days'],
    queryFn: () => api.get<BusinessWorkingDaysResponse>('/api/business-working-days'),
    enabled: canManage,
  });

  // Seed local weekly state from server payload on first load / reload.
  useEffect(() => {
    if (query.data?.working_days) {
      setWeek(query.data.working_days);
      setWeekDirty(false);
    }
  }, [query.data?.working_days]);

  const exceptions = query.data?.exceptions ?? [];

  const saveWeek = useMutation({
    mutationFn: (working_days: WorkingDaysMap) =>
      api.put('/api/business-working-days', { working_days }),
    onSuccess: () => {
      toast.success('Weekly schedule saved.');
      setWeekDirty(false);
      qc.invalidateQueries({ queryKey: ['business-working-days'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not save weekly schedule'),
  });

  const deleteException = useMutation({
    mutationFn: (id: number) =>
      api.delete(`/api/business-working-days/exceptions/${id}`),
    onSuccess: () => {
      toast.success('Exception deleted.');
      setDialog({ kind: 'none' });
      qc.invalidateQueries({ queryKey: ['business-working-days'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not delete exception'),
  });

  const toggleDay = (day: WeekdayKey) => {
    setWeek((prev) => ({ ...prev, [day]: !prev[day] }));
    setWeekDirty(true);
  };

  const resetWeek = () => {
    if (query.data?.working_days) {
      setWeek(query.data.working_days);
      setWeekDirty(false);
    }
  };

  if (!canManage) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Business Working Days</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to manage working days.
          </p>
        </Card>
      </div>
    );
  }

  const activeDays = WEEKDAYS.filter((d) => week[d.key]).length;

  return (
    <div className="mx-auto max-w-[1200px] space-y-4 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Business Working Days</h1>
          <p className="mt-0.5 text-[12.5px] text-fg-muted">
            Define the default weekly pattern; override specific dates via exceptions.
          </p>
        </div>
      </div>

      {/* Weekly pattern */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-hairline px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="flex size-8 items-center justify-center rounded-lg bg-accent-cyan/10 text-accent-cyan">
              <CalendarDays className="size-4" />
            </div>
            <div>
              <div className="text-[13px] font-semibold text-fg">Weekly pattern</div>
              <div className="text-[11px] text-fg-subtle">
                {query.isLoading ? 'Loading…' : `${activeDays} working day${activeDays === 1 ? '' : 's'} per week`}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {weekDirty && canEdit && (
              <>
                <Button variant="secondary" size="sm" onClick={resetWeek} disabled={saveWeek.isPending}>
                  <RefreshCcw className="size-3.5" /> Revert
                </Button>
                <Button size="sm" onClick={() => saveWeek.mutate(week)} disabled={saveWeek.isPending}>
                  {saveWeek.isPending ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Save className="size-3.5" />
                  )}
                  Save changes
                </Button>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-7">
          {query.isLoading
            ? Array.from({ length: 7 }).map((_, i) => (
                <Skeleton key={i} className="h-20 w-full rounded-xl" />
              ))
            : WEEKDAYS.map((d) => (
                <DayToggle
                  key={d.key}
                  label={d.label}
                  short={d.short}
                  active={week[d.key]}
                  // View-only users get a non-interactive view of the
                  // weekly pattern. The dirty-state save row above is
                  // also gated on canEdit, so they can't reach save.
                  onToggle={canEdit ? () => toggleDay(d.key) : undefined}
                />
              ))}
        </div>
      </Card>

      {/* Exceptions */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-hairline px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="flex size-8 items-center justify-center rounded-lg bg-warning-soft text-warning">
              <CalendarX className="size-4" />
            </div>
            <div>
              <div className="text-[13px] font-semibold text-fg">Exceptions</div>
              <div className="text-[11px] text-fg-subtle">
                Per-date overrides on top of the weekly pattern · {exceptions.length} total
              </div>
            </div>
          </div>
          {canEdit && (
            <Button size="sm" onClick={() => setDialog({ kind: 'create' })}>
              <Plus className="size-3.5" /> Add exception
            </Button>
          )}
        </div>

        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[30%] pl-4">Date</TableHead>
              <TableHead className="w-[15%]">Kind</TableHead>
              <TableHead className="w-[35%]">Title</TableHead>
              <TableHead className="w-[15%]">Added by</TableHead>
              <TableHead className="w-[90px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.isLoading &&
              Array.from({ length: 3 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-40" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-56" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
            {!query.isLoading &&
              exceptions.map((e) => (
                <TableRow key={e.id} className="group">
                  <TableCell className="py-2.5 pl-4">
                    <div className="flex items-center gap-2">
                      <div className={cn(
                        'flex size-7 shrink-0 items-center justify-center rounded-lg',
                        e.is_working ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger',
                      )}>
                        {e.is_working ? <Check className="size-3.5" /> : <CalendarX className="size-3.5" />}
                      </div>
                      <div>
                        <div className="text-[13px] font-medium text-fg">
                          {e.exception_date_formatted}
                        </div>
                        <div className="text-[11px] text-fg-subtle nums-tabular">{e.exception_date}</div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="py-2.5">
                    <Badge variant={e.is_working ? 'success' : 'danger'} dot>
                      {e.is_working ? 'Working' : 'Closed'}
                    </Badge>
                  </TableCell>
                  <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
                    <span className="truncate">{e.title || '—'}</span>
                  </TableCell>
                  <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
                    {e.created_by?.name ?? '—'}
                  </TableCell>
                  <TableCell className="py-2.5 pr-3 text-end">
                    <div className="flex items-center justify-end gap-0.5">
                      {canEdit && (
                        <>
                          <RowIcon
                            icon={Pencil}
                            label="Edit"
                            onClick={() => setDialog({ kind: 'edit', exception: e })}
                          />
                          <RowIcon
                            icon={Trash2}
                            label="Delete"
                            destructive
                            onClick={() => setDialog({ kind: 'delete', exception: e })}
                          />
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
          </TableBody>
        </Table>

        {!query.isLoading && exceptions.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <CalendarCheck className="size-5" />
            </div>
            <h3 className="mt-3 text-[14px] font-medium text-fg">No exceptions yet</h3>
            <p className="mt-1 text-[12px] text-fg-muted">
              Add a date to override the weekly pattern (e.g. public holidays, ad-hoc open days).
            </p>
            {canEdit && (
              <Button className="mt-3" size="sm" onClick={() => setDialog({ kind: 'create' })}>
                <Plus className="size-3.5" /> Add exception
              </Button>
            )}
          </div>
        )}

        {query.error && (
          <div className="border-t border-hairline bg-danger-soft px-4 py-3 text-[12.5px] text-danger">
            Couldn't load working days: {(query.error as Error).message}
          </div>
        )}
      </Card>

      {(dialog.kind === 'create' || dialog.kind === 'edit') && (
        <ExceptionFormDialog
          mode={dialog.kind}
          exception={dialog.kind === 'edit' ? dialog.exception : undefined}
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'none' })}
        />
      )}

      <Dialog
        open={dialog.kind === 'delete'}
        onOpenChange={(o) => !o && !deleteException.isPending && setDialog({ kind: 'none' })}
      >
        <DialogContent className="max-w-md p-0 overflow-hidden">
          {dialog.kind === 'delete' && (
            <>
              <DialogHero
                icon={Trash2}
                tone="danger"
                title="Delete exception?"
                description={<>The override for <span className="font-medium text-fg">{dialog.exception.exception_date_formatted}</span> will be removed. That date will fall back to the weekly pattern.</>}
              />
              {deleteException.error && (
                <div role="alert" className="mx-5 mt-3 rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
                  {(deleteException.error as ApiError).message}
                </div>
              )}
              <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
                <Button variant="secondary" size="sm" onClick={() => setDialog({ kind: 'none' })} disabled={deleteException.isPending}>
                  Cancel
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => deleteException.mutate(dialog.exception.id)}
                  disabled={deleteException.isPending}
                >
                  {deleteException.isPending && <Loader2 className="size-4 animate-spin" />}
                  Delete
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DayToggle({
  label,
  short,
  active,
  onToggle,
}: {
  label: string;
  short: string;
  active: boolean;
  /** Omit to render in read-only mode (view-only users). */
  onToggle?: () => void;
}) {
  const disabled = !onToggle;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={active}
      onClick={onToggle}
      disabled={disabled}
      className={cn(
        'flex flex-col items-center justify-center gap-1 rounded-xl px-3 py-3 text-center transition-all',
        active
          ? 'bg-success-soft ring-2 ring-inset ring-success/40 text-success'
          : 'bg-surface/60 ring-1 ring-inset ring-hairline text-fg-subtle',
        !disabled && (active ? '' : 'hover:bg-surface'),
        disabled && 'cursor-default opacity-90',
      )}
    >
      <span className="text-[11px] font-semibold uppercase tracking-wide">{short}</span>
      <span className="text-[10.5px] text-fg-subtle">{label}</span>
      <span
        className={cn(
          'mt-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px]',
          active ? 'bg-success text-white' : 'bg-elevated ring-1 ring-inset ring-hairline',
        )}
      >
        {active && <Check className="size-2.5" />}
      </span>
    </button>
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
