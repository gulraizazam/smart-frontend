import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CalendarClock } from 'lucide-react';
import { api } from '@/lib/api';
import { useFormDialogMutation } from '@/lib/use-form-dialog-mutation';
import {
  Dialog,
  DialogContent,
  DialogHero,
} from '@/components/ui/dialog';
import { FormDialogFooter } from '@/components/ui/form-dialog-footer';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import type {
  AllocateLeaveBalancePayload,
  LeaveBalanceMatrix,
} from './leave-balance-types';
import type { LeaveTypeRow } from './leave-type-entity-types';

/**
 * Allocate a single employee's leave balance.
 *
 *   POST /api/hr/leave-balances/allocate
 *     { user_id, leave_type_id, allocated (0..365), fiscal_year }
 *
 * Server-side is an upsert keyed on (user_id, leave_type_id, fiscal_year)
 * — this dialog works for both new allocations and edits. When the
 * consumer opens the dialog pre-filled (cell click), the existing row is
 * updated in place.
 */
const schema = z.object({
  user_id: z.string().min(1, 'Pick an employee'),
  leave_type_id: z.string().min(1, 'Pick a leave type'),
  allocated: z
    .string()
    .min(1, 'Days is required')
    .refine((v) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 && n <= 365;
    }, 'Days must be between 0 and 365'),
  fiscal_year: z
    .string()
    .regex(/^\d{4}-\d{2}$/, 'Format: 2025-26'),
});

type Values = z.infer<typeof schema>;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fiscalYear: string;
  /** Pre-selected employee (when the user clicked a specific cell). */
  presetUserId?: number;
  presetLeaveTypeId?: number;
}

export function LeaveBalanceAllocateDialog({
  open,
  onOpenChange,
  fiscalYear,
  presetUserId,
  presetLeaveTypeId,
}: Props) {
  // Employees + leave types come from existing endpoints. We lean on
  // the matrix endpoint for the employee list because it's already scoped
  // to `hr_managed=1, active=1` and requires `hr_leave_manage` (which the
  // caller must hold to be here in the first place).
  const matrix = useQuery({
    queryKey: ['hr-leave-balances', 'matrix', fiscalYear],
    queryFn: () =>
      api.get<LeaveBalanceMatrix>(
        `/api/hr/leave-balances/matrix?fiscal_year=${encodeURIComponent(fiscalYear)}`,
      ),
    enabled: open,
    staleTime: 30_000,
  });

  const leaveTypesQuery = useQuery({
    queryKey: ['hr-leave-types', 'list'],
    queryFn: () => api.get<LeaveTypeRow[]>('/api/hr/leave-types'),
    enabled: open,
    staleTime: 60_000,
  });

  const employeeOptions = useMemo(
    () => matrix.data?.rows.map((r) => ({ id: r.user_id, name: r.user_name })) ?? [],
    [matrix.data],
  );
  const leaveTypeOptions = useMemo(
    () => (leaveTypesQuery.data ?? []).filter((t) => t.active),
    [leaveTypesQuery.data],
  );

  const {
    register,
    handleSubmit,
    reset,
    setError,
    watch,
    formState: { errors, isDirty },
  } = useForm<Values>({
    // zod's default() on optional/union gives cross-generic noise in RHF;
    // casting here keeps the resolver happy without changing runtime.
    resolver: zodResolver(schema) as unknown as import('react-hook-form').Resolver<Values>,
    defaultValues: {
      user_id: '',
      leave_type_id: '',
      allocated: '',
      fiscal_year: fiscalYear,
    },
  });

  // Surface the existing allocation (if any) so the operator knows they're
  // editing rather than creating fresh.
  const userIdVal = watch('user_id');
  const leaveTypeIdVal = watch('leave_type_id');
  const currentAllocation = useMemo(() => {
    if (!userIdVal || !leaveTypeIdVal || !matrix.data) return null;
    const row = matrix.data.rows.find((r) => r.user_id === Number(userIdVal));
    if (!row) return null;
    return row.balances.find((b) => b.leave_type_id === Number(leaveTypeIdVal)) ?? null;
  }, [userIdVal, leaveTypeIdVal, matrix.data]);

  useEffect(() => {
    if (!open) return;
    reset({
      user_id: presetUserId ? String(presetUserId) : '',
      leave_type_id: presetLeaveTypeId ? String(presetLeaveTypeId) : '',
      allocated: '',
      fiscal_year: fiscalYear,
    });
  }, [open, presetUserId, presetLeaveTypeId, fiscalYear, reset]);

  // When the user picks (employee, leave type), prefill `allocated` with
  // the existing row so they can nudge instead of retyping.
  useEffect(() => {
    if (currentAllocation) {
      // Only preset when allocated is still blank — don't clobber user input.
      reset(
        (prev) => ({
          ...prev,
          allocated: prev.allocated || String(currentAllocation.allocated),
        }),
        { keepDefaultValues: true, keepDirty: true },
      );
    }
  }, [currentAllocation, reset]);

  const submit = useFormDialogMutation<unknown, Values, Values>({
    mutationFn: (values) => {
      const body: AllocateLeaveBalancePayload = {
        user_id: Number(values.user_id),
        leave_type_id: Number(values.leave_type_id),
        allocated: Number(values.allocated),
        fiscal_year: values.fiscal_year,
      };
      return api.post('/api/hr/leave-balances/allocate', body);
    },
    invalidateKeys: [['hr-leave-balances']],
    successMessage: 'Leave balance saved',
    errorFallback: 'Could not allocate',
    setError,
    onClose: () => onOpenChange(false),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !submit.isPending && onOpenChange(false)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={CalendarClock}
          title="Allocate leave balance"
          description="Upserts the balance for this employee / leave type / fiscal year."
        />

        <form onSubmit={handleSubmit((v) => submit.mutate(v))} className="px-5 py-4 space-y-3" noValidate>
          <FormField label="Employee" required error={errors.user_id?.message}>
            <Select {...register('user_id')} className="h-9" disabled={matrix.isLoading}>
              <option value="">Select an employee</option>
              {employeeOptions.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Leave type" required error={errors.leave_type_id?.message}>
            <Select {...register('leave_type_id')} className="h-9" disabled={leaveTypesQuery.isLoading}>
              <option value="">Select a leave type</option>
              {leaveTypeOptions.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField
            label="Days allocated"
            required
            error={errors.allocated?.message}
            description={
              currentAllocation
                ? `Currently: allocated ${currentAllocation.allocated}, used ${currentAllocation.used}, remaining ${currentAllocation.remaining}.`
                : 'Between 0 and 365.'
            }
          >
            <Input
              {...register('allocated')}
              type="number"
              step="0.5"
              min={0}
              max={365}
              className="h-9 nums-tabular"
            />
          </FormField>
          <FormField label="Fiscal year" required error={errors.fiscal_year?.message} description='Format "2025-26".'>
            <Input {...register('fiscal_year')} className="h-9 nums-tabular" />
          </FormField>
        </form>

        <FormDialogFooter
          isSubmitting={submit.isPending}
          isDirty={isDirty}
          onCancel={() => onOpenChange(false)}
          onSubmit={handleSubmit((v) => submit.mutate(v))}
          submitLabel="Save balance"
        />
      </DialogContent>
    </Dialog>
  );
}
