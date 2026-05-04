import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Controller, useForm, type Control, type UseFormSetValue, type UseFormWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Receipt } from 'lucide-react';
import {
  type ExpenseCreateInput,
  type ExpenseFormData,
  type ExpenseListItem,
  adminEditExpense,
  createExpense,
  fetchExpenseFormData,
  resubmitExpense,
} from '@/lib/cashflow-api';
import { cn } from '@/lib/cn';
import { useFormDialogMutation } from '@/lib/use-form-dialog-mutation';
import { Dialog, DialogContent, DialogHero } from '@/components/ui/dialog';
import { FormDialogFooter } from '@/components/ui/form-dialog-footer';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { formatCurrency } from '@/lib/format';

interface Props {
  /**
   * - `create` — POST /expenses/store; adds a new expense.
   * - `edit` — POST /expenses/{id}/edit; admin override on any expense,
   *   requires an `edit_reason` field that lands in the audit log; status
   *   stays as-is.
   * - `resubmit` — POST /expenses/{id}/resubmit; only valid for rejected
   *   expenses; clears `verified_by` + `rejection_reason` and flips status
   *   back to `pending`. The original submitter typically uses this after
   *   addressing the rejection feedback.
   */
  mode: 'create' | 'edit' | 'resubmit';
  expense?: ExpenseListItem;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// Server requires expense_date >= 7 days ago and <= today.
const todayISO = () => new Date().toISOString().slice(0, 10);
const minDateISO = () => {
  const d = new Date();
  d.setDate(d.getDate() - 7);
  return d.toISOString().slice(0, 10);
};

const baseShape = {
  expense_date: z.string().min(1, 'Date is required'),
  amount: z.coerce.number().int('Whole numbers only').min(1, 'Amount must be at least 1').max(99_999_999),
  category_id: z.coerce.number().int().min(1, 'Category is required'),
  payment_method_id: z.coerce.number().int().min(1, 'Payment method is required'),
  // Branch vs General — UI: 'general' or a numeric id
  branch_target: z.string().min(1, 'Pick a branch or General/Company-wide'),
  // Source — UI: 'pool:<id>' or 'staff:<id>'
  source: z.string().min(1, 'Pick a cash pool or staff member'),
  vendor_id: z.string().optional().default(''),
  description: z.string().trim().min(3, 'Description must be at least 3 characters').max(100),
  reference_no: z.string().trim().max(100).optional().default(''),
  attachment_url: z.string().trim().max(500).optional().default(''),
  notes: z.string().trim().max(1000).optional().default(''),
};

const createSchema = z.object(baseShape);
const editSchema = z.object({
  ...baseShape,
  edit_reason: z.string().trim().min(5, 'Edit reason must be at least 5 characters').max(500),
});

type CreateValues = z.infer<typeof createSchema>;
type EditValues = z.infer<typeof editSchema>;

export function ExpenseFormDialog({ mode, expense, open, onOpenChange }: Props) {
  const formData = useQuery({
    queryKey: ['cashflow', 'expense-form-data'],
    queryFn: ({ signal }) => fetchExpenseFormData(signal),
    enabled: open,
    staleTime: 60_000,
  });

  if ((mode === 'edit' || mode === 'resubmit') && expense) {
    return (
      <EditExpenseDialog
        mode={mode}
        expense={expense}
        formData={formData.data}
        formDataLoading={formData.isLoading}
        open={open}
        onOpenChange={onOpenChange}
      />
    );
  }
  return (
    <CreateExpenseDialog
      formData={formData.data}
      formDataLoading={formData.isLoading}
      open={open}
      onOpenChange={onOpenChange}
    />
  );
}

/**
 * Two-bucket payment-method UX.
 *
 *   The backend has many payment modes (Cash, HBL, Visa, Online, …) but the
 *   expense form only needs the user to express *how the money moved*: cash
 *   in hand, or a bank/wire transfer. We collapse the list to two options
 *   and pick a representative `payment_modes.id` for each so the API still
 *   gets a real id.
 *
 *   Once a kind is picked we constrain the source dropdown:
 *     - cash  → only `branch_cash` / `head_office_cash` pools (and staff
 *       advances are still valid)
 *     - bank  → only `bank_account` pools, no staff source — wire transfers
 *       can't be fronted by a person; auto-select if there's only one bank
 *       pool so the user doesn't have to.
 */
type PaymentKind = 'cash' | 'bank' | null;

type SimpleFormShape = {
  payment_method_id: number;
  source: string;
  // Edit form has more, but the hook only touches these two.
  [key: string]: unknown;
};

function usePaymentSourceSync<T extends SimpleFormShape>({
  formData,
  watch,
  setValue,
}: {
  formData: ExpenseFormData | undefined;
  watch: UseFormWatch<T>;
  setValue: UseFormSetValue<T>;
}) {
  // RHF generic typing for watch is strict — string-key access works at
  // runtime but TS wants the literal-type union. Cast the path strings.
  const watchedPm = watch('payment_method_id' as never) as unknown as number | string | undefined;
  const watchedSource = watch('source' as never) as unknown as string | undefined;

  const paymentMethodOptions = useMemo(() => {
    if (!formData) return [] as Array<{ id: number; label: string; kind: 'cash' | 'bank' }>;
    const cash = formData.payment_modes.find((m) => m.name.toLowerCase().includes('cash'));
    // Anything not Cash is bucketed as bank/wire — first match wins.
    const bank = formData.payment_modes.find((m) => !m.name.toLowerCase().includes('cash'));
    const out: Array<{ id: number; label: string; kind: 'cash' | 'bank' }> = [];
    if (cash) out.push({ id: cash.id, label: 'Cash', kind: 'cash' });
    if (bank) out.push({ id: bank.id, label: 'Bank / Wire transfer', kind: 'bank' });
    return out;
  }, [formData]);

  const paymentKind: PaymentKind = useMemo(() => {
    if (!formData || !watchedPm) return null;
    const pm = formData.payment_modes.find((m) => Number(m.id) === Number(watchedPm));
    if (!pm) return null;
    return pm.name.toLowerCase().includes('cash') ? 'cash' : 'bank';
  }, [formData, watchedPm]);

  // Sync source when payment-kind changes. Runs only when the kind transitions
  // or when the current source becomes incompatible.
  useEffect(() => {
    if (!formData || !paymentKind) return;
    const current = watchedSource ?? '';
    const setSource = (v: string) => setValue('source' as never, v as never, { shouldValidate: false, shouldDirty: true });

    if (paymentKind === 'cash') {
      // Reject only if a bank pool is currently selected.
      if (current.startsWith('pool:')) {
        const id = Number(current.slice(5));
        const pool = formData.pools.find((p) => p.id === id);
        if (pool?.type === 'bank_account') setSource('');
      }
      return;
    }

    // paymentKind === 'bank'
    const bankPools = formData.pools.filter((p) => p.type === 'bank_account');
    const onlyBank = bankPools.length === 1 ? `pool:${bankPools[0].id}` : '';

    if (!current) {
      if (onlyBank) setSource(onlyBank);
      return;
    }
    if (current.startsWith('staff:')) {
      // Staff advance is invalid for bank/wire.
      setSource(onlyBank);
      return;
    }
    if (current.startsWith('pool:')) {
      const id = Number(current.slice(5));
      const pool = formData.pools.find((p) => p.id === id);
      if (!pool || pool.type !== 'bank_account') setSource(onlyBank);
    }
  }, [paymentKind, formData, watchedSource, setValue]);

  return { paymentMethodOptions, paymentKind };
}

function CreateExpenseDialog({
  formData,
  formDataLoading,
  open,
  onOpenChange,
}: {
  formData: ExpenseFormData | undefined;
  formDataLoading: boolean;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const {
    control,
    register,
    handleSubmit,
    reset,
    setError,
    setValue,
    watch,
    formState: { errors, isDirty },
  } = useForm<CreateValues>({
    resolver: zodResolver(createSchema),
    defaultValues: {
      expense_date: todayISO(),
      amount: 0,
      category_id: 0,
      payment_method_id: 0,
      branch_target: '',
      source: '',
      vendor_id: '',
      description: '',
      reference_no: '',
      attachment_url: '',
      notes: '',
    },
  });

  useEffect(() => {
    if (!open) reset();
  }, [open, reset]);

  const watchedAmount = watch('amount');
  const watchedCategoryId = watch('category_id');

  const { paymentMethodOptions, paymentKind } = usePaymentSourceSync<CreateValues>({
    formData,
    watch,
    setValue,
  });
  const isCashPm = paymentKind === 'cash';

  const willNeedApproval = useMemo(() => {
    if (!formData) return false;
    return Number(watchedAmount || 0) > Number(formData.threshold || 0);
  }, [formData, watchedAmount]);

  const vendorEmphasis = useMemo(() => {
    if (!formData) return false;
    return Boolean(formData.categories.find((c) => Number(c.id) === Number(watchedCategoryId))?.vendor_emphasis);
  }, [formData, watchedCategoryId]);

  // Match the legacy behaviour (resources/views/admin/cashflow/expenses
  // settings.js:124): when the category changes to one without
  // vendor_emphasis, hide the field AND clear any prior selection so the
  // payload doesn't carry a stale vendor id.
  useEffect(() => {
    if (!vendorEmphasis) setValue('vendor_id', '', { shouldDirty: true });
  }, [vendorEmphasis, setValue]);

  const mutation = useFormDialogMutation<ExpenseListItem, CreateValues, CreateValues>({
    mutationFn: (v) => createExpense(toApiPayload(v, isCashPm)),
    invalidateKeys: [['cashflow', 'expenses'], ['cashflow', 'settings']],
    successMessage: willNeedApproval ? 'Expense submitted for approval.' : 'Expense recorded.',
    errorFallback: 'Could not save expense',
    setError: setError as never,
    fields: [
      'expense_date',
      'amount',
      'category_id',
      'payment_method_id',
      'description',
      'reference_no',
      'attachment_url',
      'notes',
    ] as const,
    onClose: () => onOpenChange(false),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-3xl p-0 overflow-hidden">
        <DialogHero
          icon={Receipt}
          title="New expense"
          description={
            formData
              ? `Auto-approved up to ${formatCurrency(formData.threshold)}; above that an admin will review.`
              : 'Loading form…'
          }
        />
        <form
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
          className="max-h-[70vh] overflow-y-auto px-5 py-4"
        >
          {formDataLoading || !formData ? (
            <FormSkeleton />
          ) : (
            <ExpenseFormFields
              control={control as unknown as LooseControl}
              register={register as unknown as LooseRegister}
              errors={errors as Record<string, { message?: string } | undefined>}
              formData={formData}
              paymentMethodOptions={paymentMethodOptions}
              paymentKind={paymentKind}
              vendorEmphasis={vendorEmphasis}
              isCashPm={isCashPm}
              willNeedApproval={willNeedApproval}
              showEditReason={false}
            />
          )}
        </form>
        <FormDialogFooter
          mode="create"
          isSubmitting={mutation.isPending}
          isDirty={isDirty}
          submitDisabled={formDataLoading}
          onCancel={() => onOpenChange(false)}
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
        />
      </DialogContent>
    </Dialog>
  );
}

function EditExpenseDialog({
  mode,
  expense,
  formData,
  formDataLoading,
  open,
  onOpenChange,
}: {
  mode: 'edit' | 'resubmit';
  expense: ExpenseListItem;
  formData: ExpenseFormData | undefined;
  formDataLoading: boolean;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  // Resubmit doesn't ask for an edit_reason — the rejected status itself
  // is the audit signal, and the submitter is fixing their own entry.
  const isResubmit = mode === 'resubmit';
  const schemaForMode = isResubmit ? createSchema : editSchema;
  type ModeValues = EditValues;

  const {
    control,
    register,
    handleSubmit,
    reset,
    setError,
    setValue,
    watch,
    formState: { errors, isDirty },
  } = useForm<ModeValues>({
    resolver: zodResolver(schemaForMode) as never,
    defaultValues: expenseToFormValues(expense, true) as ModeValues,
  });

  useEffect(() => {
    if (open) {
      reset(expenseToFormValues(expense, true) as ModeValues);
    }
  }, [open, expense, reset]);

  const watchedAmount = watch('amount');
  const watchedCategoryId = watch('category_id');

  const { paymentMethodOptions, paymentKind } = usePaymentSourceSync<EditValues>({
    formData,
    watch,
    setValue,
  });
  const isCashPm = paymentKind === 'cash';

  const willNeedApproval = useMemo(() => {
    if (!formData) return false;
    return Number(watchedAmount || 0) > Number(formData.threshold || 0);
  }, [formData, watchedAmount]);

  const vendorEmphasis = useMemo(() => {
    if (!formData) return false;
    return Boolean(formData.categories.find((c) => Number(c.id) === Number(watchedCategoryId))?.vendor_emphasis);
  }, [formData, watchedCategoryId]);

  useEffect(() => {
    if (!vendorEmphasis) setValue('vendor_id', '', { shouldDirty: true });
  }, [vendorEmphasis, setValue]);

  const mutation = useFormDialogMutation<unknown, ModeValues, ModeValues>({
    mutationFn: async (v) => {
      const payload = toApiPayload(v, isCashPm);
      if (isResubmit) {
        await resubmitExpense(expense.id, payload);
        return null;
      }
      await adminEditExpense(expense.id, { ...payload, edit_reason: (v as EditValues).edit_reason });
      return null;
    },
    invalidateKeys: [['cashflow', 'expenses'], ['cashflow', 'settings']],
    successMessage: isResubmit ? 'Expense resubmitted for approval.' : 'Expense updated.',
    errorFallback: isResubmit ? 'Could not resubmit expense' : 'Could not save expense',
    setError: setError as never,
    fields: (isResubmit
      ? (['expense_date', 'amount', 'category_id', 'payment_method_id', 'description', 'reference_no', 'attachment_url', 'notes'] as const)
      : (['expense_date', 'amount', 'category_id', 'payment_method_id', 'description', 'reference_no', 'attachment_url', 'notes', 'edit_reason'] as const)
    ) as never,
    onClose: () => onOpenChange(false),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-3xl p-0 overflow-hidden">
        <DialogHero
          icon={Receipt}
          title={isResubmit ? 'Resubmit expense' : 'Edit expense'}
          description={
            isResubmit
              ? `Update fields and resubmit — status will return to Pending. Rejection reason: "${expense.rejection_reason ?? '—'}"`
              : 'Admin override — every change is logged. Provide a reason at the bottom.'
          }
        />
        <form
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
          className="max-h-[70vh] overflow-y-auto px-5 py-4"
        >
          {formDataLoading || !formData ? (
            <FormSkeleton />
          ) : (
            <ExpenseFormFields
              control={control as unknown as LooseControl}
              register={register as unknown as LooseRegister}
              errors={errors as Record<string, { message?: string } | undefined>}
              formData={formData}
              paymentMethodOptions={paymentMethodOptions}
              paymentKind={paymentKind}
              vendorEmphasis={vendorEmphasis}
              isCashPm={isCashPm}
              willNeedApproval={willNeedApproval}
              showEditReason={!isResubmit}
            />
          )}
        </form>
        <FormDialogFooter
          mode="edit"
          submitLabel={isResubmit ? 'Resubmit' : 'Save changes'}
          isSubmitting={mutation.isPending}
          isDirty={isDirty}
          submitDisabled={formDataLoading}
          onCancel={() => onOpenChange(false)}
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
        />
      </DialogContent>
    </Dialog>
  );
}

function FormSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="space-y-1.5">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-9 w-full" />
        </div>
      ))}
    </div>
  );
}

// Shared form body rendered inside both Create and Edit dialogs. Kept inline
// here (not exported) because the field set is too tied to this dialog's
// specific RHF instance to abstract cleanly.
// Loose register type — both Create and Edit forms share these fields, but
// edit-mode adds `edit_reason`. Typing it as a generic UseFormRegister so the
// shared body accepts either form's `register`.
type LooseRegister = (name: string) => Record<string, unknown>;

// Loose Control type for the same reason as LooseRegister — both Create
// and Edit dialogs share most fields; edit adds `edit_reason`.
type LooseControl = Control<Record<string, unknown>>;

function ExpenseFormFields({
  control,
  register,
  errors,
  formData,
  paymentMethodOptions,
  paymentKind,
  vendorEmphasis,
  isCashPm,
  willNeedApproval,
  showEditReason,
}: {
  control: LooseControl;
  register: LooseRegister;
  errors: Record<string, { message?: string } | undefined>;
  formData: ExpenseFormData;
  paymentMethodOptions: Array<{ id: number; label: string; kind: 'cash' | 'bank' }>;
  paymentKind: PaymentKind;
  vendorEmphasis: boolean;
  isCashPm: boolean;
  willNeedApproval: boolean;
  showEditReason: boolean;
}) {
  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <FormField label="Date" error={errors.expense_date?.message} required description="Today or up to 7 days ago.">
          <Input type="date" min={minDateISO()} max={todayISO()} {...register('expense_date')} />
        </FormField>
        <FormField
          label="Amount (PKR)"
          error={errors.amount?.message}
          required
          description={
            willNeedApproval
              ? `Above threshold ${formatCurrency(formData.threshold)} — needs approval.`
              : `Auto-approved up to ${formatCurrency(formData.threshold)}.`
          }
        >
          <Input type="number" min="1" step="1" {...register('amount')} />
        </FormField>
        <FormField label="Category" error={errors.category_id?.message} required>
          <Controller
            control={control}
            name="category_id"
            render={({ field }) => (
              <Select
                value={field.value == null ? '' : String(field.value)}
                onChange={(e) => field.onChange(e.target.value === '' ? 0 : Number(e.target.value))}
                onBlur={field.onBlur}
                ref={field.ref}
              >
                <option value="">Select category…</option>
                {formData.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            )}
          />
        </FormField>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <FormField
          label="Payment method"
          error={errors.payment_method_id?.message}
          required
          description={isCashPm ? 'Cash → attachment is required.' : undefined}
        >
          <Controller
            control={control}
            name="payment_method_id"
            render={({ field }) => (
              <Select
                value={field.value == null ? '' : String(field.value)}
                onChange={(e) => field.onChange(e.target.value === '' ? 0 : Number(e.target.value))}
                onBlur={field.onBlur}
                ref={field.ref}
              >
                <option value="">Select method…</option>
                {paymentMethodOptions.map((pm) => (
                  <option key={pm.id} value={pm.id}>
                    {pm.label}
                  </option>
                ))}
              </Select>
            )}
          />
        </FormField>
        <FormField
          label="Source"
          error={errors.source?.message}
          required
          description={
            paymentKind === 'bank'
              ? 'Bank/wire payments must come from a bank account.'
              : paymentKind === 'cash'
                ? 'Cash from a branch/HO pool, or a staff advance.'
                : 'The pool the money leaves, or the staff member fronting it.'
          }
        >
          <Controller
            control={control}
            name="source"
            render={({ field }) => (
              <Select
                value={field.value == null ? '' : String(field.value)}
                onChange={(e) => field.onChange(e.target.value)}
                onBlur={field.onBlur}
                ref={field.ref}
              >
                <option value="">Select source…</option>
                <optgroup label={paymentKind === 'bank' ? 'Bank accounts' : 'Cash pools'}>
                  {formData.pools.map((p) => {
                    const isBank = p.type === 'bank_account';
                    const disabled =
                      (paymentKind === 'cash' && isBank) || (paymentKind === 'bank' && !isBank);
                    return (
                      <option
                        key={`pool-${p.id}`}
                        value={`pool:${p.id}`}
                        disabled={disabled}
                      >
                        {p.name}
                        {disabled ? ' — not available for this payment method' : ''}
                      </option>
                    );
                  })}
                </optgroup>
                {paymentKind !== 'bank' && (
                  <optgroup label="Staff (advance)">
                    {formData.staff.map((s) => (
                      <option key={`staff-${s.id}`} value={`staff:${s.id}`}>
                        {s.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </Select>
            )}
          />
        </FormField>
        <FormField label="For branch" error={errors.branch_target?.message} required>
          <Controller
            control={control}
            name="branch_target"
            render={({ field }) => (
              <Select
                value={field.value == null ? '' : String(field.value)}
                onChange={(e) => field.onChange(e.target.value)}
                onBlur={field.onBlur}
                ref={field.ref}
              >
                <option value="">Select branch…</option>
                <option value="general">General / Company-wide</option>
                {formData.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            )}
          />
        </FormField>
      </div>

      <div
        className={cn(
          'mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2',
          vendorEmphasis && 'lg:grid-cols-2',
        )}
      >
        {vendorEmphasis && (
          <FormField
            label="Vendor"
            error={errors.vendor_id?.message}
            description="This category is tagged as vendor-driven — pick the supplier this expense was paid to."
            className="rounded-lg bg-accent-amber/10 ring-1 ring-inset ring-accent-amber/20 p-2"
          >
            <Controller
              control={control}
              name="vendor_id"
              render={({ field }) => (
                <Select
                  value={field.value == null ? '' : String(field.value)}
                  onChange={(e) => field.onChange(e.target.value)}
                  onBlur={field.onBlur}
                  ref={field.ref}
                >
                  <option value="">Select vendor…</option>
                  {formData.vendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </Select>
              )}
            />
          </FormField>
        )}
        <FormField
          label={isCashPm ? 'Attachment URL (required for cash)' : 'Attachment URL'}
          error={errors.attachment_url?.message}
          required={isCashPm}
          description="Google Drive share link to the receipt or supporting document."
        >
          <Input
            type="url"
            {...register('attachment_url')}
            placeholder="https://drive.google.com/..."
          />
        </FormField>
      </div>
      {/* `reference_no` is no longer collected via the UI but remains in the
          form state so an existing value on an edited expense round-trips
          unchanged. Hidden input keeps RHF aware of the field. */}
      <input type="hidden" {...register('reference_no')} />

      <div className="mt-3 grid grid-cols-1 gap-3">
        <FormField label="Description" error={errors.description?.message} required description="Short label that shows in lists and reports.">
          <Input {...register('description')} placeholder="e.g. Office stationery purchase" maxLength={100} />
        </FormField>
        <FormField label="Notes" error={errors.notes?.message} description="Optional extra context (max 1000 chars).">
          <textarea
            rows={3}
            maxLength={1000}
            {...register('notes')}
            className="block w-full rounded-lg bg-elevated px-3 py-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          />
        </FormField>
      </div>

      {showEditReason && (
        <div className="mt-3">
          <FormField
            label="Reason for edit"
            error={errors.edit_reason?.message}
            required
            description="Captured in the audit trail. Be specific."
          >
            <textarea
              rows={2}
              {...register('edit_reason')}
              className="block w-full rounded-lg bg-elevated px-3 py-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            />
          </FormField>
        </div>
      )}
    </>
  );
}

function expenseToFormValues(e: ExpenseListItem, includeEditReason: boolean): CreateValues | EditValues {
  const branchTarget = e.is_for_general ? 'general' : e.for_branch_id ? String(e.for_branch_id) : '';
  const source = e.paid_from_pool_id
    ? `pool:${e.paid_from_pool_id}`
    : e.staff_id
      ? `staff:${e.staff_id}`
      : '';
  const base: CreateValues = {
    expense_date: e.expense_date.slice(0, 10),
    amount: Number(e.amount),
    category_id: e.category_id,
    payment_method_id: e.payment_method_id,
    branch_target: branchTarget,
    source,
    vendor_id: e.vendor_id ? String(e.vendor_id) : '',
    description: e.description,
    reference_no: e.reference_no ?? '',
    attachment_url: e.attachment_url ?? '',
    notes: e.notes ?? '',
  };
  if (!includeEditReason) return base;
  return { ...base, edit_reason: '' } satisfies EditValues;
}

function toApiPayload(v: CreateValues, _isCashPm: boolean): ExpenseCreateInput {
  const branchTarget = v.branch_target;
  const source = v.source;
  const isGeneral = branchTarget === 'general';
  const branchId = !isGeneral && branchTarget ? Number(branchTarget) : null;

  let paid_from_pool_id: number | null = null;
  let staff_id: number | null = null;
  if (source.startsWith('pool:')) {
    paid_from_pool_id = Number(source.slice(5));
  } else if (source.startsWith('staff:')) {
    staff_id = Number(source.slice(6));
  }

  return {
    expense_date: v.expense_date,
    amount: Number(v.amount),
    category_id: Number(v.category_id),
    payment_method_id: Number(v.payment_method_id),
    paid_from_pool_id,
    staff_id,
    for_branch_id: branchId,
    is_for_general: isGeneral,
    vendor_id: v.vendor_id ? Number(v.vendor_id) : null,
    description: v.description,
    reference_no: v.reference_no || null,
    attachment_url: v.attachment_url || null,
    notes: v.notes || null,
  };
}
