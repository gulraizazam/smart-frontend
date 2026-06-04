import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, Loader2, Pencil, Plane, Trash2 } from 'lucide-react';
import { ApiError } from '@/lib/api';
import {
  myLeavesApi,
  type ApplyLeaveInput,
  type LeaveDurationType,
  type MyLeaveApplication,
  type MyLeavesData,
} from '@/lib/my-leaves-api';
import { toast } from '@/lib/toast';
import { ListPageHeader } from '@/components/ui/list-page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ErrorBox } from '@/components/ui/error-box';
import { Spinner } from '@/components/ui/spinner';
import { Select } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

/**
 * Self-service "My Leaves" — the SPA twin of the Blade profile → My Leaves
 * page. Every signed-in user (FDM included) can see their own balances +
 * leave history and apply for a new leave. No `hr_*` permission: the
 * backend scopes everything to `Auth::id()`. The admin HRM "Leave
 * Applications" screen stays under People, gated on `hr_leave_view`.
 */

const DURATION_LABELS: Record<LeaveDurationType, string> = {
  full: 'Full Day',
  half: 'Half Day',
  short: 'Short Leave',
  custom: 'By Hours',
};

const applySchema = z
  .object({
    leave_type_id: z.coerce.number().int().positive('Pick a leave type.'),
    duration_type: z.enum(['full', 'half', 'short', 'custom']),
    start_date: z.string().min(1, 'Start date is required.'),
    end_date: z.string().min(1, 'End date is required.'),
    custom_hours: z.string().optional(),
    reason: z.string().min(1, 'A reason is required.').max(1000, 'Keep it under 1000 characters.'),
  })
  .refine((v) => v.duration_type !== 'full' || v.end_date >= v.start_date, {
    path: ['end_date'],
    message: 'End date must be on or after the start date.',
  })
  .refine((v) => v.duration_type !== 'custom' || (!!v.custom_hours && Number(v.custom_hours) > 0), {
    path: ['custom_hours'],
    message: 'Enter the number of hours.',
  });

type ApplyForm = z.infer<typeof applySchema>;

/** Form values for a new application (null) or prefilled from an edited one. */
function formDefaults(editing: MyLeaveApplication | null): ApplyForm {
  if (!editing) {
    return { leave_type_id: 0, duration_type: 'full', start_date: '', end_date: '', custom_hours: '', reason: '' };
  }
  return {
    leave_type_id: editing.leave_type?.id ?? 0,
    duration_type: editing.duration_type ?? 'full',
    // ISO → `YYYY-MM-DD` for the native date inputs (keep the stored day).
    start_date: (editing.start_date ?? '').slice(0, 10),
    end_date: (editing.end_date ?? '').slice(0, 10),
    custom_hours: editing.custom_hours != null ? String(editing.custom_hours) : '',
    reason: editing.reason ?? '',
  };
}

function statusTone(status: string | null): React.ComponentProps<typeof Badge>['variant'] {
  switch ((status ?? '').toLowerCase()) {
    case 'approved':
      return 'success';
    case 'rejected':
      return 'danger';
    case 'cancelled':
      return 'neutral';
    case 'pending':
    default:
      return 'warning';
  }
}

function fmtDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: '2-digit' });
}

/**
 * Days a request consumes, mirroring the backend
 * LeaveDurationType::fraction(): full = 1/day, half = 0.5, short = 0.25,
 * custom = hours / shift. A full-day range counts inclusive calendar days
 * (a safe upper bound for the balance guard). Returns null when not yet
 * computable (e.g. custom hours before a shift length is known).
 */
export function computeRequiredDays(
  durationType: LeaveDurationType,
  startDate: string,
  endDate: string,
  customHours: string | undefined,
  shiftHours: number | null,
): number | null {
  switch (durationType) {
    case 'half':
      return 0.5;
    case 'short':
      return 0.25;
    case 'custom': {
      const h = Number(customHours);
      if (!shiftHours || !Number.isFinite(h) || h <= 0) return null;
      return Math.round((h / shiftHours) * 100) / 100;
    }
    case 'full':
    default: {
      if (!startDate) return null;
      const s = new Date(startDate);
      const e = new Date(endDate || startDate);
      if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) return null;
      return Math.floor((e.getTime() - s.getTime()) / 86_400_000) + 1;
    }
  }
}

export default function MyLeavesPage() {
  const qc = useQueryClient();
  // One dialog for both "apply" (editTarget null) and "edit" (editTarget set).
  const [formOpen, setFormOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<MyLeaveApplication | null>(null);
  const [cancelTarget, setCancelTarget] = useState<MyLeaveApplication | null>(null);

  const openApply = () => {
    setEditTarget(null);
    setFormOpen(true);
  };
  const openEdit = (a: MyLeaveApplication) => {
    setEditTarget(a);
    setFormOpen(true);
  };
  const onFormOpenChange = (o: boolean) => {
    setFormOpen(o);
    if (!o) setEditTarget(null);
  };

  const q = useQuery({
    queryKey: ['my-leaves'],
    queryFn: () => myLeavesApi.list(),
  });

  const cancelMut = useMutation({
    mutationFn: (id: number) => myLeavesApi.cancel(id),
    onSuccess: () => {
      toast.success('Leave application cancelled.');
      setCancelTarget(null);
      qc.invalidateQueries({ queryKey: ['my-leaves'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not cancel the application.'),
  });

  const data = q.data;
  const applications = data?.applications ?? [];

  return (
    <div className="mx-auto max-w-[1100px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader
        title="My Leaves"
        actions={
          <Button size="sm" onClick={openApply} disabled={q.isLoading}>
            <CalendarPlus className="size-3.5" /> Apply for Leave
          </Button>
        }
      />

      <BalancesStrip data={data} loading={q.isLoading} />

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="pl-4 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Leave Type</TableHead>
              <TableHead className="text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Duration</TableHead>
              <TableHead className="text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Dates</TableHead>
              <TableHead className="text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Days</TableHead>
              <TableHead className="text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Status</TableHead>
              <TableHead className="pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.isLoading &&
              Array.from({ length: 4 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-28" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-20" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-32" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-8" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}

            {!q.isLoading &&
              applications.map((a) => {
                const pending = (a.status ?? '').toLowerCase() === 'pending';
                return (
                  <TableRow key={a.id} className="transition-colors hover:bg-surface/40">
                    <TableCell className="py-2.5 pl-4 text-[13px] font-medium text-fg">{a.leave_type?.name ?? '—'}</TableCell>
                    <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
                      {a.duration_label ?? '—'}
                      {a.duration_type === 'custom' && a.total_hours ? ` · ${a.total_hours}h` : ''}
                    </TableCell>
                    <TableCell className="whitespace-nowrap py-2.5 text-[12.5px] text-fg-muted">
                      {fmtDate(a.start_date)}
                      {a.duration_type === 'full' && a.end_date && a.end_date !== a.start_date
                        ? ` → ${fmtDate(a.end_date)}`
                        : ''}
                    </TableCell>
                    <TableCell className="py-2.5 text-[12.5px] tabular-nums text-fg-muted">{a.total_days}</TableCell>
                    <TableCell className="py-2.5">
                      <Badge variant={statusTone(a.status)} dot title={a.review_notes ?? undefined}>
                        {a.status_label ?? a.status ?? '—'}
                      </Badge>
                    </TableCell>
                    <TableCell className="py-2.5 pr-3 text-end">
                      {pending && (
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openEdit(a)}
                            title="Edit this pending application"
                          >
                            <Pencil className="size-3.5" /> Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-danger hover:text-danger"
                            onClick={() => setCancelTarget(a)}
                            title="Cancel this application"
                          >
                            <Trash2 className="size-3.5" /> Cancel
                          </Button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
          </TableBody>
        </Table>

        {!q.isLoading && applications.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <Plane className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">No leave applications yet</h3>
            <p className="mt-1 max-w-xs text-[12.5px] text-fg-muted">
              Use “Apply for Leave” to submit a new request.
            </p>
          </div>
        )}

        {q.error && (
          <ErrorBox className="rounded-none border-t border-hairline">
            Couldn’t load your leaves: {(q.error as Error).message}
          </ErrorBox>
        )}
      </Card>

      <ApplyLeaveDialog
        open={formOpen}
        onOpenChange={onFormOpenChange}
        data={data}
        editing={editTarget}
      />

      <Dialog
        open={cancelTarget !== null}
        onOpenChange={(o) => {
          if (o || cancelMut.isPending) return;
          setCancelTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Cancel leave application?</DialogTitle>
          </DialogHeader>
          <p className="px-1 text-[13px] text-fg-muted">
            This will withdraw your {cancelTarget?.leave_type?.name ?? 'leave'} request
            {cancelTarget?.start_date ? ` for ${fmtDate(cancelTarget.start_date)}` : ''}. The balance it
            consumed will be restored.
          </p>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setCancelTarget(null)} disabled={cancelMut.isPending}>
              Keep it
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => cancelTarget && cancelMut.mutate(cancelTarget.id)}
              disabled={cancelMut.isPending}
            >
              {cancelMut.isPending && <Spinner />}
              Cancel application
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function BalancesStrip({ data, loading }: { data: MyLeavesData | undefined; loading: boolean }) {
  const rows = useMemo(() => {
    if (!data) return [];
    const nameById = new Map(data.leave_types.map((t) => [t.id, t.name]));
    return data.balances.map((b) => ({
      ...b,
      name: nameById.get(b.leave_type_id) ?? `Type #${b.leave_type_id}`,
    }));
  }, [data]);

  if (loading) {
    return (
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-16 w-40 rounded-lg" />
        ))}
      </div>
    );
  }
  if (rows.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-2">
      {rows.map((b) => (
        <Card key={b.leave_type_id} className="px-3 py-2">
          <div className="text-[11px] font-medium uppercase tracking-wide text-fg-subtle">{b.name}</div>
          <div className="mt-0.5 flex items-baseline gap-1.5 nums-tabular">
            <span className="text-[18px] font-semibold text-fg">{b.remaining}</span>
            <span className="text-[11.5px] text-fg-muted">/ {b.allocated} left</span>
          </div>
        </Card>
      ))}
    </div>
  );
}

function ApplyLeaveDialog({
  open,
  onOpenChange,
  data,
  editing,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  data: MyLeavesData | undefined;
  /** When set, the dialog edits this pending application instead of creating one. */
  editing?: MyLeaveApplication | null;
}) {
  const qc = useQueryClient();
  const leaveTypes = data?.leave_types ?? [];
  const isEdit = !!editing;

  const form = useForm<ApplyForm>({
    resolver: zodResolver(applySchema),
    defaultValues: formDefaults(null),
  });

  // Reset the form each time the dialog opens — prefilled from the edited
  // application, or blank for a new one.
  useEffect(() => {
    if (open) form.reset(formDefaults(editing ?? null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing]);

  const durationType = form.watch('duration_type');
  const startDate = form.watch('start_date');
  const endDate = form.watch('end_date');
  const customHours = form.watch('custom_hours');
  const leaveTypeId = Number(form.watch('leave_type_id')) || 0;
  const isSingleDay = durationType !== 'full';

  // Balance of the picked leave type + the days this request would consume,
  // so we can show "X of Y left" and HARD-BLOCK an over-balance application
  // (the backend only warns). Fractions mirror the backend
  // LeaveDurationType::fraction(): full 1, half 0.5, short 0.25, custom =
  // hours / shift.
  const selectedBalance = useMemo(
    () => data?.balances.find((b) => b.leave_type_id === leaveTypeId) ?? null,
    [data, leaveTypeId],
  );
  const selectedTypeName = leaveTypes.find((t) => t.id === leaveTypeId)?.name ?? 'this leave type';
  const remaining = selectedBalance?.remaining ?? 0;
  const requiredDays = useMemo(
    () => computeRequiredDays(durationType, startDate, isSingleDay ? startDate : endDate, customHours, data?.shift_hours ?? null),
    [durationType, startDate, endDate, customHours, isSingleDay, data?.shift_hours],
  );
  const balanceError = useMemo<string | null>(() => {
    if (!leaveTypeId) return null;
    if (!selectedBalance) {
      return `You have no ${selectedTypeName} balance allocated. Ask HR to allocate it before applying.`;
    }
    if (requiredDays != null && requiredDays > remaining + 1e-9) {
      return `Insufficient ${selectedTypeName} balance — ${remaining} day(s) remaining, but this request needs ${requiredDays}.`;
    }
    return null;
  }, [leaveTypeId, selectedBalance, selectedTypeName, requiredDays, remaining]);

  // Single-day duration types collapse end_date → start_date (the backend
  // does the same); keep them in sync so validation passes.
  useEffect(() => {
    if (isSingleDay) form.setValue('end_date', startDate, { shouldValidate: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSingleDay, startDate]);

  const applyMut = useMutation({
    mutationFn: (input: ApplyLeaveInput) =>
      editing ? myLeavesApi.update(editing.id, input) : myLeavesApi.apply(input),
    onSuccess: (_res, _vars) => {
      toast.success(isEdit ? 'Leave application updated.' : 'Leave application submitted.');
      qc.invalidateQueries({ queryKey: ['my-leaves'] });
      onOpenChange(false);
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        // Surface field errors inline; everything else as a toast.
        const fields = err.fieldErrors;
        let mapped = false;
        for (const [key, msgs] of Object.entries(fields)) {
          if (key in form.getValues()) {
            form.setError(key as keyof ApplyForm, { message: msgs[0] });
            mapped = true;
          }
        }
        if (!mapped) toast.error(err.message || 'Could not submit the leave application.');
      } else {
        toast.error('Could not submit the leave application.');
      }
    },
  });

  const onSubmit = form.handleSubmit((values) => {
    // Belt-and-suspenders: the submit button is disabled on a balance
    // error, but guard the Enter-key path too.
    if (balanceError) return;
    const input: ApplyLeaveInput = {
      leave_type_id: values.leave_type_id,
      duration_type: values.duration_type,
      start_date: values.start_date,
      end_date: isSingleDay ? values.start_date : values.end_date,
      reason: values.reason,
      custom_hours: values.duration_type === 'custom' ? Number(values.custom_hours) : null,
    };
    applyMut.mutate(input);
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !applyMut.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit Leave Application' : 'Apply for Leave'}</DialogTitle>
        </DialogHeader>

        <form onSubmit={onSubmit} className="space-y-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="leave_type_id">Leave type</Label>
            <Select
              id="leave_type_id"
              value={String(form.watch('leave_type_id') || '')}
              onChange={(e) => form.setValue('leave_type_id', Number(e.target.value), { shouldValidate: true })}
            >
              <option value="">Select a leave type…</option>
              {leaveTypes.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </Select>
            <FieldError msg={form.formState.errors.leave_type_id?.message} />
            {leaveTypeId > 0 && (
              <p className={selectedBalance ? 'text-[11.5px] text-fg-subtle' : 'text-[11.5px] text-danger'}>
                {selectedBalance
                  ? `Balance: ${remaining} of ${selectedBalance.allocated} day(s) remaining${
                      requiredDays != null ? ` · this request: ${requiredDays} day(s)` : ''
                    }`
                  : 'No balance allocated for this leave type.'}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="duration_type">Duration</Label>
            <Select
              id="duration_type"
              value={durationType}
              onChange={(e) => form.setValue('duration_type', e.target.value as LeaveDurationType, { shouldValidate: true })}
              searchable={false}
            >
              {(Object.keys(DURATION_LABELS) as LeaveDurationType[]).map((d) => (
                <option key={d} value={d}>{DURATION_LABELS[d]}</option>
              ))}
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="start_date">{isSingleDay ? 'Date' : 'Start date'}</Label>
              <Input id="start_date" type="date" {...form.register('start_date')} />
              <FieldError msg={form.formState.errors.start_date?.message} />
            </div>
            {!isSingleDay && (
              <div className="space-y-1.5">
                <Label htmlFor="end_date">End date</Label>
                <Input id="end_date" type="date" min={startDate || undefined} {...form.register('end_date')} />
                <FieldError msg={form.formState.errors.end_date?.message} />
              </div>
            )}
            {durationType === 'custom' && (
              <div className="space-y-1.5">
                <Label htmlFor="custom_hours">Hours</Label>
                <Input id="custom_hours" type="number" step="0.5" min="0.5" {...form.register('custom_hours')} />
                <FieldError msg={form.formState.errors.custom_hours?.message} />
                {data?.shift_hours != null && (
                  <p className="text-[11px] text-fg-subtle">Less than your {data.shift_hours}h shift.</p>
                )}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reason">Reason</Label>
            <textarea
              id="reason"
              rows={3}
              maxLength={1000}
              {...form.register('reason')}
              className="w-full rounded-lg border border-hairline bg-elevated px-3 py-2 text-[13px] text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
              placeholder="Briefly describe the reason for your leave…"
            />
            <FieldError msg={form.formState.errors.reason?.message} />
          </div>

          {balanceError && <ErrorBox>{balanceError}</ErrorBox>}

          <DialogFooter>
            <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={applyMut.isPending}>
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              // Hard-block an over-balance request — the backend only warns.
              disabled={applyMut.isPending || !!balanceError}
            >
              {applyMut.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <CalendarPlus className="size-3.5" />}
              {isEdit ? 'Save changes' : 'Submit application'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function FieldError({ msg }: { msg?: string }) {
  if (!msg) return null;
  return <p className="text-[11.5px] text-danger">{msg}</p>;
}
