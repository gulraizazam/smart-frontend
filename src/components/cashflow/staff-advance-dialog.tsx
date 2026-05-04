import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowDownToLine, ArrowUpFromLine } from 'lucide-react';
import {
  type EligibleStaffForAdvance,
  type StaffAdvanceItem,
  createStaffAdvance,
  createStaffReturn,
  fetchEligibleStaffForAdvance,
  fetchExpenseFormData,
  updateStaffAdvance,
} from '@/lib/cashflow-api';
import { useFormDialogMutation } from '@/lib/use-form-dialog-mutation';
import { Dialog, DialogContent, DialogHero } from '@/components/ui/dialog';
import { FormDialogFooter } from '@/components/ui/form-dialog-footer';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { formatCurrency } from '@/lib/format';

interface BaseProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface AdvanceCreateProps extends BaseProps {
  mode: 'advance-create';
  /** Pre-select a staff member when opening from a row context. */
  preselectUserId?: number;
}

interface AdvanceEditProps extends BaseProps {
  mode: 'advance-edit';
  advance: StaffAdvanceItem;
  staffName: string;
}

interface ReturnCreateProps extends BaseProps {
  mode: 'return-create';
  preselectUserId?: number;
}

export type StaffAdvanceDialogProps = AdvanceCreateProps | AdvanceEditProps | ReturnCreateProps;

const createAdvanceSchema = z.object({
  user_id: z.coerce.number().int().min(1, 'Pick a staff member'),
  pool_id: z.coerce.number().int().min(1, 'Pick a pool'),
  amount: z.coerce.number().int('Whole numbers only').min(1, 'Amount must be at least 1').max(99_999_999),
  description: z.string().trim().max(500).optional().default(''),
});

const editAdvanceSchema = z.object({
  pool_id: z.coerce.number().int().min(1, 'Pick a pool'),
  amount: z.coerce.number().int('Whole numbers only').min(1, 'Amount must be at least 1').max(99_999_999),
  description: z.string().trim().max(50).optional().default(''),
  edit_reason: z.string().trim().min(5, 'Edit reason must be at least 5 characters').max(50),
});

const createReturnSchema = z.object({
  user_id: z.coerce.number().int().min(1, 'Pick a staff member'),
  pool_id: z.coerce.number().int().min(1, 'Pick a pool'),
  amount: z.coerce.number().min(0.01, 'Amount must be greater than 0').max(99_999_999.99),
  description: z.string().trim().max(500).optional().default(''),
});

type CreateAdvanceValues = z.infer<typeof createAdvanceSchema>;
type EditAdvanceValues = z.infer<typeof editAdvanceSchema>;
type CreateReturnValues = z.infer<typeof createReturnSchema>;

export function StaffAdvanceDialog(props: StaffAdvanceDialogProps) {
  if (props.mode === 'advance-edit') {
    return <EditAdvanceForm {...props} />;
  }
  if (props.mode === 'return-create') {
    return <CreateReturnForm {...props} />;
  }
  return <CreateAdvanceForm {...props} />;
}

// ---------------------------------------------------------------------------

function CreateAdvanceForm({ open, onOpenChange, preselectUserId }: AdvanceCreateProps) {
  const lookups = useLookups(open);

  const {
    control,
    register,
    handleSubmit,
    reset,
    setError,
    watch,
    formState: { errors, isDirty },
  } = useForm<CreateAdvanceValues>({
    resolver: zodResolver(createAdvanceSchema),
    defaultValues: { user_id: preselectUserId ?? 0, pool_id: 0, amount: 0, description: '' },
  });

  useEffect(() => {
    if (open) reset({ user_id: preselectUserId ?? 0, pool_id: 0, amount: 0, description: '' });
  }, [open, preselectUserId, reset]);

  const watchedUserId = watch('user_id');
  const selectedStaff = lookups.eligibleStaff?.find((s) => s.id === Number(watchedUserId));

  const mutation = useFormDialogMutation<unknown, CreateAdvanceValues, CreateAdvanceValues>({
    mutationFn: (v) =>
      createStaffAdvance({
        user_id: Number(v.user_id),
        pool_id: Number(v.pool_id),
        amount: Number(v.amount),
        description: v.description || null,
      }),
    invalidateKeys: [
      ['cashflow', 'staff'],
      ['cashflow', 'staff-summary'],
      ['cashflow', 'staff-recent'],
      ['cashflow', 'settings'],
    ],
    successMessage: 'Advance recorded.',
    errorFallback: 'Could not record advance',
    setError: setError as never,
    fields: ['user_id', 'pool_id', 'amount', 'description'] as const,
    onClose: () => onOpenChange(false),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <DialogHero
          icon={ArrowUpFromLine}
          title="Record staff advance"
          description="Cash fronted from a pool to a staff member. Subject to the cumulative-advance threshold from settings."
        />
        <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="px-5 py-4 space-y-3">
          {lookups.loading ? (
            <FormSkeleton rows={4} />
          ) : (
            <>
              <FormField
                label="Staff member"
                error={errors.user_id?.message}
                required
                description={
                  selectedStaff
                    ? `Currently outstanding: ${formatCurrency(selectedStaff.outstanding)}`
                    : 'Only advance-eligible staff appear here (set in Settings).'
                }
              >
                <Controller
                  control={control}
                  name="user_id"
                  render={({ field }) => (
                    <Select
                      value={field.value == null ? '' : String(field.value)}
                      onChange={(e) => field.onChange(e.target.value === '' ? 0 : Number(e.target.value))}
                      onBlur={field.onBlur}
                      ref={field.ref}
                    >
                      <option value="">Select staff…</option>
                      {(lookups.eligibleStaff ?? []).map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </Select>
                  )}
                />
              </FormField>
              <FormField label="Source pool" error={errors.pool_id?.message} required>
                <Controller
                  control={control}
                  name="pool_id"
                  render={({ field }) => (
                    <Select
                      value={field.value == null ? '' : String(field.value)}
                      onChange={(e) => field.onChange(e.target.value === '' ? 0 : Number(e.target.value))}
                      onBlur={field.onBlur}
                      ref={field.ref}
                    >
                      <option value="">Select pool…</option>
                      {(lookups.pools ?? []).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </Select>
                  )}
                />
              </FormField>
              <FormField label="Amount (PKR)" error={errors.amount?.message} required>
                <Input type="number" min="1" step="1" {...register('amount')} />
              </FormField>
              <FormField label="Notes" error={errors.description?.message} description="Optional, max 500 chars.">
                <textarea
                  rows={2}
                  maxLength={500}
                  {...register('description')}
                  className="block w-full rounded-lg bg-elevated px-3 py-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                />
              </FormField>
            </>
          )}
        </form>
        <FormDialogFooter
          mode="create"
          submitLabel="Record advance"
          isSubmitting={mutation.isPending}
          isDirty={isDirty}
          submitDisabled={lookups.loading}
          onCancel={() => onOpenChange(false)}
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
        />
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------

function EditAdvanceForm({ open, onOpenChange, advance, staffName }: AdvanceEditProps) {
  const lookups = useLookups(open);

  const {
    control,
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm<EditAdvanceValues>({
    resolver: zodResolver(editAdvanceSchema),
    defaultValues: {
      pool_id: advance.pool_id,
      amount: Number(advance.amount),
      description: advance.description ?? '',
      edit_reason: '',
    },
  });

  useEffect(() => {
    if (open) {
      reset({
        pool_id: advance.pool_id,
        amount: Number(advance.amount),
        description: advance.description ?? '',
        edit_reason: '',
      });
    }
  }, [open, advance, reset]);

  const mutation = useFormDialogMutation<unknown, EditAdvanceValues, EditAdvanceValues>({
    mutationFn: (v) =>
      updateStaffAdvance(advance.id, {
        amount: Number(v.amount),
        pool_id: Number(v.pool_id),
        description: v.description || null,
        edit_reason: v.edit_reason,
      }),
    invalidateKeys: [
      ['cashflow', 'staff'],
      ['cashflow', 'staff-summary'],
      ['cashflow', 'settings'],
    ],
    successMessage: 'Advance updated.',
    errorFallback: 'Could not update advance',
    setError: setError as never,
    fields: ['pool_id', 'amount', 'description', 'edit_reason'] as const,
    onClose: () => onOpenChange(false),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <DialogHero
          icon={ArrowUpFromLine}
          title={`Edit advance — ${staffName}`}
          description="Pool balances are re-synced automatically. The edit reason is recorded in the audit log."
        />
        <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="px-5 py-4 space-y-3">
          {lookups.loading ? (
            <FormSkeleton rows={3} />
          ) : (
            <>
              <FormField label="Source pool" error={errors.pool_id?.message} required>
                <Controller
                  control={control}
                  name="pool_id"
                  render={({ field }) => (
                    <Select
                      value={field.value == null ? '' : String(field.value)}
                      onChange={(e) => field.onChange(e.target.value === '' ? 0 : Number(e.target.value))}
                      onBlur={field.onBlur}
                      ref={field.ref}
                    >
                      <option value="">Select pool…</option>
                      {(lookups.pools ?? []).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </Select>
                  )}
                />
              </FormField>
              <FormField label="Amount (PKR)" error={errors.amount?.message} required>
                <Input type="number" min="1" step="1" {...register('amount')} />
              </FormField>
              <FormField label="Notes" error={errors.description?.message} description="Optional, max 50 chars.">
                <Input maxLength={50} {...register('description')} />
              </FormField>
              <FormField label="Edit reason" error={errors.edit_reason?.message} required description="At least 5 characters.">
                <Input maxLength={50} {...register('edit_reason')} />
              </FormField>
            </>
          )}
        </form>
        <FormDialogFooter
          mode="edit"
          submitLabel="Save changes"
          isSubmitting={mutation.isPending}
          isDirty={isDirty}
          submitDisabled={lookups.loading}
          onCancel={() => onOpenChange(false)}
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
        />
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------

function CreateReturnForm({ open, onOpenChange, preselectUserId }: ReturnCreateProps) {
  const lookups = useLookups(open);

  const {
    control,
    register,
    handleSubmit,
    reset,
    setError,
    watch,
    formState: { errors, isDirty },
  } = useForm<CreateReturnValues>({
    resolver: zodResolver(createReturnSchema),
    defaultValues: { user_id: preselectUserId ?? 0, pool_id: 0, amount: 0, description: '' },
  });

  useEffect(() => {
    if (open) reset({ user_id: preselectUserId ?? 0, pool_id: 0, amount: 0, description: '' });
  }, [open, preselectUserId, reset]);

  const watchedUserId = watch('user_id');
  const selectedStaff = lookups.eligibleStaff?.find((s) => s.id === Number(watchedUserId));

  const mutation = useFormDialogMutation<unknown, CreateReturnValues, CreateReturnValues>({
    mutationFn: (v) =>
      createStaffReturn({
        user_id: Number(v.user_id),
        pool_id: Number(v.pool_id),
        amount: Number(v.amount),
        description: v.description || null,
      }),
    invalidateKeys: [
      ['cashflow', 'staff'],
      ['cashflow', 'staff-summary'],
      ['cashflow', 'staff-recent'],
      ['cashflow', 'settings'],
    ],
    successMessage: 'Return recorded.',
    errorFallback: 'Could not record return',
    setError: setError as never,
    fields: ['user_id', 'pool_id', 'amount', 'description'] as const,
    onClose: () => onOpenChange(false),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <DialogHero
          icon={ArrowDownToLine}
          title="Record staff return"
          description="Money the staff member has paid back. Credits the destination pool."
        />
        <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="px-5 py-4 space-y-3">
          {lookups.loading ? (
            <FormSkeleton rows={4} />
          ) : (
            <>
              <FormField
                label="Staff member"
                error={errors.user_id?.message}
                required
                description={
                  selectedStaff
                    ? `Currently outstanding: ${formatCurrency(selectedStaff.outstanding)}`
                    : undefined
                }
              >
                <Controller
                  control={control}
                  name="user_id"
                  render={({ field }) => (
                    <Select
                      value={field.value == null ? '' : String(field.value)}
                      onChange={(e) => field.onChange(e.target.value === '' ? 0 : Number(e.target.value))}
                      onBlur={field.onBlur}
                      ref={field.ref}
                    >
                      <option value="">Select staff…</option>
                      {(lookups.eligibleStaff ?? []).map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </Select>
                  )}
                />
              </FormField>
              <FormField label="Destination pool" error={errors.pool_id?.message} required>
                <Controller
                  control={control}
                  name="pool_id"
                  render={({ field }) => (
                    <Select
                      value={field.value == null ? '' : String(field.value)}
                      onChange={(e) => field.onChange(e.target.value === '' ? 0 : Number(e.target.value))}
                      onBlur={field.onBlur}
                      ref={field.ref}
                    >
                      <option value="">Select pool…</option>
                      {(lookups.pools ?? []).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </Select>
                  )}
                />
              </FormField>
              <FormField label="Amount (PKR)" error={errors.amount?.message} required>
                <Input type="number" min="0.01" step="0.01" {...register('amount')} />
              </FormField>
              <FormField label="Notes" error={errors.description?.message} description="Optional, max 500 chars.">
                <textarea
                  rows={2}
                  maxLength={500}
                  {...register('description')}
                  className="block w-full rounded-lg bg-elevated px-3 py-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                />
              </FormField>
            </>
          )}
        </form>
        <FormDialogFooter
          mode="create"
          submitLabel="Record return"
          isSubmitting={mutation.isPending}
          isDirty={isDirty}
          submitDisabled={lookups.loading}
          onCancel={() => onOpenChange(false)}
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
        />
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Shared lookups: pools (from expense-form-data) + eligible-with-outstanding.
// Both queries are dialog-gated; cached for a minute so reopening is instant.
// ---------------------------------------------------------------------------

function useLookups(open: boolean) {
  const expenseFormData = useQuery({
    queryKey: ['cashflow', 'expense-form-data'],
    queryFn: ({ signal }) => fetchExpenseFormData(signal),
    enabled: open,
    staleTime: 60_000,
  });

  const eligible = useQuery({
    queryKey: ['cashflow', 'staff', 'eligible-for-advance'],
    queryFn: ({ signal }) => fetchEligibleStaffForAdvance(signal),
    enabled: open,
    staleTime: 30_000,
  });

  return {
    pools: expenseFormData.data?.pools as Array<{ id: number; name: string }> | undefined,
    eligibleStaff: eligible.data as EligibleStaffForAdvance[] | undefined,
    loading: expenseFormData.isLoading || eligible.isLoading,
  };
}

function FormSkeleton({ rows }: { rows: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="space-y-1.5">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-9 w-full" />
        </div>
      ))}
    </div>
  );
}
