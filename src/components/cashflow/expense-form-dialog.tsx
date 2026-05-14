import { useEffect, useMemo, useState } from 'react';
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
} from '@/lib/cashflow-api';
import { cn } from '@/lib/cn';
import { minDateISO, todayISO } from '@/lib/dates';
import { usePermissions } from '@/lib/permissions';
import { useFormDialogMutation } from '@/lib/use-form-dialog-mutation';
import { Dialog, DialogContent, DialogHero } from '@/components/ui/dialog';
import { FormDialogFooter } from '@/components/ui/form-dialog-footer';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { formatCurrency } from '@/lib/format';
import { AttachmentDropZone, type AttachmentDropZoneItem } from './attachment-drop-zone';
import { VendorFormDialog } from './vendor-form-dialog';

interface Props {
  /**
   * - `create` — POST /expenses/store; adds a new expense.
   * - `edit` — POST /expenses/{id}/edit; admin override on any expense,
   *   requires an `edit_reason` field that lands in the audit log.
   *
   * Resubmit-mode was retired 2026-05-13 (Option A — Pending workflow
   * collapsed into flags). Voided rows can still be Duplicated-as-new
   * via the create flow.
   */
  mode: 'create' | 'edit';
  expense?: ExpenseListItem;
  /** When provided in `create` mode, the form starts prefilled from this
   *  expense (date reset to today, edit_reason omitted). Used by the
   *  "Duplicate as new" action on voided rows. */
  prefillFrom?: ExpenseListItem;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// Server requires expense_date >= 7 days ago and <= today — both bounds
// come from `src/lib/dates.ts` so every cashflow form computes them the
// same way.

const baseShape = {
  expense_date: z.string().min(1, 'Date is required'),
  amount: z.coerce.number().int('Whole numbers only').min(1, 'Amount must be at least 1').max(99_999_999),
  category_id: z.coerce.number().int().min(1, 'Category is required'),
  payment_method_id: z.coerce.number().int().min(1, 'Payment method is required'),
  // Source — UI: 'pool:<id>' or 'staff:<id>'. The pool itself implies the
  // owning branch / head-office, so we no longer ask the user to attribute
  // the expense to a branch separately (the API still accepts the legacy
  // `for_branch_id` field but we hardcode `is_for_general: true`).
  source: z.string().min(1, 'Pick a cash pool or staff member'),
  // Branch attribution — UI value is either a numeric branch id (as a
  // string) or the literal 'general' for company-wide expenses. Kept
  // in the form so the SPA can record *which branch's books own this
  // payment* (separate from the pool, which only says where the money
  // physically came from).
  branch_target: z.string().min(1, 'Pick a branch or General/Company-wide'),
  vendor_id: z.string().optional().default(''),
  description: z.string().trim().min(3, 'Description must be at least 3 characters').max(100),
  reference_no: z.string().trim().max(100).optional().default(''),
  // Attachments live OUTSIDE react-hook-form because the drop-zone is
  // controlled separately and each file streams to R2 the moment it
  // hits the zone. The legacy `attachment_url` field has been retired
  // as a typeable input on the form (slice 2 of the URL→upload migration).
  // Notes was retired from the form 2026-05-13 — 0/626 existing rows
  // ever populated it. The DB column stays for back-compat and to
  // round-trip legacy values (the view dialog still renders any
  // populated notes from older imports).
};

const createSchema = z.object(baseShape);
const editSchema = z.object({
  ...baseShape,
  edit_reason: z.string().trim().min(5, 'Edit reason must be at least 5 characters').max(500),
});

type CreateValues = z.infer<typeof createSchema>;
type EditValues = z.infer<typeof editSchema>;

export function ExpenseFormDialog({ mode, expense, prefillFrom, open, onOpenChange }: Props) {
  const formData = useQuery({
    queryKey: ['cashflow', 'expense-form-data'],
    queryFn: ({ signal }) => fetchExpenseFormData(signal),
    enabled: open,
    staleTime: 60_000,
  });

  if (mode === 'edit' && expense) {
    return (
      <EditExpenseDialog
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
      prefillFrom={prefillFrom}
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
  prefillFrom,
}: {
  formData: ExpenseFormData | undefined;
  formDataLoading: boolean;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  prefillFrom?: ExpenseListItem;
}) {
  const initialValues: CreateValues = prefillFrom
    ? {
        // Reuse the legacy "duplicate" flow: copy everything, then reset the
        // date to today (the source's date may be outside the 7-day backdate
        // window, which the create endpoint rejects).
        ...(expenseToFormValues(prefillFrom, false) as CreateValues),
        expense_date: todayISO(),
      }
    : {
        expense_date: todayISO(),
        amount: 0,
        category_id: 0,
        payment_method_id: 0,
        source: '',
        branch_target: '',
        vendor_id: '',
        description: '',
        reference_no: '',
      };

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
    defaultValues: initialValues,
  });

  useEffect(() => {
    if (!open) {
      reset();
      setAttachments([]);
    }
  }, [open, reset]);

  // Controlled list passed to <AttachmentDropZone>. Orphan uploads — no
  // expense_id passed to the upload endpoint — so the backend binds them
  // when the form is submitted.
  const [attachments, setAttachments] = useState<AttachmentDropZoneItem[]>([]);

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
    mutationFn: (v) =>
      createExpense(toApiPayload(v, isCashPm, {
        attachmentIds: attachments.map((a) => a.id),
      })),
    invalidateKeys: [['cashflow', 'expenses'], ['cashflow', 'settings']],
    successMessage: 'Payment recorded.',
    errorFallback: 'Could not save payment',
    setError: setError as never,
    fields: [
      'expense_date',
      'amount',
      'category_id',
      'payment_method_id',
      'description',
      'reference_no',
    ] as const,
    onClose: () => onOpenChange(false),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-3xl p-0 overflow-hidden">
        <DialogHero
          icon={Receipt}
          title={prefillFrom ? 'New payment (from voided)' : 'New payment'}
          description={prefillFrom ? 'Pre-filled from a voided entry — date reset to today.' : undefined}
        />
        <form
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
          className="max-h-[70vh] overflow-y-auto px-5 py-4"
        >
          {formDataLoading || !formData ? (
            <FormSkeleton />
          ) : (
            <ExpenseFormFieldsWithSuggestions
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
              attachments={attachments}
              onAttachmentsChange={setAttachments}
              legacyUrl={null}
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
  expense,
  formData,
  formDataLoading,
  open,
  onOpenChange,
}: {
  expense: ExpenseListItem;
  formData: ExpenseFormData | undefined;
  formDataLoading: boolean;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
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
    resolver: zodResolver(editSchema) as never,
    defaultValues: expenseToFormValues(expense, true) as ModeValues,
  });

  // Attachments are streamed straight to R2 by the drop-zone. We seed
  // from the expense's existing list so the user can see + remove what
  // was previously attached. New uploads pass `expense_id` to the
  // upload endpoint so they're bound immediately (no orphan window).
  const initialAttachmentIds = (expense.attachments ?? []).map((a) => a.id).sort().join(',');
  const [attachments, setAttachments] = useState<AttachmentDropZoneItem[]>(
    (expense.attachments ?? []).map((a) => ({ ...a })),
  );
  // Legacy `attachment_url` lives outside the form schema in slice 2 —
  // it's no longer typeable. We keep the original URL in local state
  // so a Remove click can both hide the badge AND signal the backend to
  // null the column on save.
  const initialLegacyUrl = expense.attachment_url ?? '';
  const [removeLegacyUrl, setRemoveLegacyUrl] = useState(false);
  const showLegacyUrl = !!initialLegacyUrl && !removeLegacyUrl;

  useEffect(() => {
    if (open) {
      reset(expenseToFormValues(expense, true) as ModeValues);
      setAttachments((expense.attachments ?? []).map((a) => ({ ...a })));
      setRemoveLegacyUrl(false);
    }
  }, [open, expense, reset]);

  // Two side-channel mutations live outside RHF: the legacy-URL "Remove"
  // toggle and any change to the attachments list. RHF's `isDirty` only
  // tracks registered fields, so without this OR the user could click
  // Remove on the legacy badge (or add/delete an attachment) and the
  // Save button would stay disabled, leaving them stuck.
  const attachmentsChanged =
    attachments.map((a) => a.id).sort().join(',') !== initialAttachmentIds;
  const hasSideStateChanges = removeLegacyUrl || attachmentsChanged;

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
      // Only NEW attachments (uploaded this session) get re-bound; the
      // backend `bindAttachments` is a no-op on already-bound rows so
      // passing the full list is safe either way.
      const newIds = attachments
        .filter((a) => !(expense.attachments ?? []).some((existing) => existing.id === a.id))
        .map((a) => a.id);
      const payload = toApiPayload(v, isCashPm, {
        attachmentIds: newIds,
        removeAttachmentUrl: removeLegacyUrl,
      });
      await adminEditExpense(expense.id, { ...payload, edit_reason: (v as EditValues).edit_reason });
      return null;
    },
    invalidateKeys: [['cashflow', 'expenses'], ['cashflow', 'settings']],
    successMessage: 'Payment updated.',
    errorFallback: 'Could not save payment',
    setError: setError as never,
    fields: (['expense_date', 'amount', 'category_id', 'payment_method_id', 'description', 'reference_no', 'edit_reason'] as const) as never,
    onClose: () => onOpenChange(false),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-3xl p-0 overflow-hidden">
        <DialogHero
          icon={Receipt}
          title="Edit payment"
          description="Admin override — every change is logged. Provide a reason at the bottom."
        />
        <form
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
          className="max-h-[70vh] overflow-y-auto px-5 py-4"
        >
          {formDataLoading || !formData ? (
            <FormSkeleton />
          ) : (
            <ExpenseFormFieldsWithSuggestions
              control={control as unknown as LooseControl}
              register={register as unknown as LooseRegister}
              errors={errors as Record<string, { message?: string } | undefined>}
              formData={formData}
              paymentMethodOptions={paymentMethodOptions}
              paymentKind={paymentKind}
              vendorEmphasis={vendorEmphasis}
              isCashPm={isCashPm}
              willNeedApproval={willNeedApproval}
              showEditReason
              attachments={attachments}
              onAttachmentsChange={setAttachments}
              expenseId={expense.id}
              legacyUrl={showLegacyUrl ? initialLegacyUrl : null}
              onRemoveLegacyUrl={showLegacyUrl ? () => setRemoveLegacyUrl(true) : undefined}
            />
          )}
        </form>
        <FormDialogFooter
          mode="edit"
          submitLabel="Save changes"
          isSubmitting={mutation.isPending}
          isDirty={isDirty || hasSideStateChanges}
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
  onSuggestVendor,
  attachments,
  onAttachmentsChange,
  expenseId,
  legacyUrl,
  onRemoveLegacyUrl,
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
  /** Inline "Vendor not listed? Suggest one →" handler — caller decides when
   *  the user has the `cashflow_vendor_request` permission. */
  onSuggestVendor?: () => void;
  /** Drop-zone state — owned by the parent dialog. */
  attachments: AttachmentDropZoneItem[];
  onAttachmentsChange: (next: AttachmentDropZoneItem[]) => void;
  /** Existing expense id, passed to the upload endpoint so new uploads
   *  are bound immediately. Undefined in create mode. */
  expenseId?: number;
  /** Legacy `attachment_url` (when present + not yet removed). Edit mode
   *  renders a read-only badge with a Remove button. Pass `null` to
   *  suppress the badge entirely. */
  legacyUrl?: string | null;
  /** Called when the user clicks Remove on the legacy badge. */
  onRemoveLegacyUrl?: () => void;
}) {
  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <FormField
          label="Payment date"
          error={errors.expense_date?.message}
          required
          description={
            formData.has_period_locks ? (
              <>
                {showEditReason ? 'Any past date (audit logged).' : 'Today or up to 7 days ago.'}
                <span className="mt-1 block text-accent-amber">
                  ⚠ This account has locked periods — submitting with a date inside a locked range will be rejected.
                </span>
              </>
            ) : (
              showEditReason ? 'Any past date (audit logged).' : 'Today or up to 7 days ago.'
            )
          }
        >
          <Input type="date" min={minDateISO()} max={todayISO()} {...register('expense_date')} />
        </FormField>
        <FormField
          label="Amount (PKR)"
          error={errors.amount?.message}
          required
          description={
            // Inline cue only when the amount crosses the threshold —
            // we don't advertise the number up-front (telegraphs the
            // split-fraud cutoff). Under Option A this is informational
            // only: every payment still posts as Approved, just
            // surfaces an "Above threshold" flag for admin review.
            willNeedApproval
              ? `This entry will be flagged for admin review (above ${formatCurrency(formData.threshold)}).`
              : undefined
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
          label="Paid from"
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
        <FormField
          label="Paid for"
          error={errors.branch_target?.message}
          required
          description="Which branch's books this payment belongs to, or company-wide."
        >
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
            description="This category is tagged as vendor-driven — pick the supplier this payment was paid to."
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
            {onSuggestVendor && (
              <button
                type="button"
                onClick={onSuggestVendor}
                className="mt-1 text-[11.5px] text-accent-cyan hover:underline"
              >
                Vendor not listed? Suggest one →
              </button>
            )}
          </FormField>
        )}
      </div>
      {/* `reference_no` is no longer collected via the UI but remains in the
          form state so an existing value on an edited expense round-trips
          unchanged. Hidden input keeps RHF aware of the field. */}
      <input type="hidden" {...register('reference_no')} />

      {/* Description sits ABOVE the Receipts drop-zone so the most-typed
          free-text field is reachable before the heavy upload step. */}
      <div className="mt-3 grid grid-cols-1 gap-3">
        <FormField label="Description" error={errors.description?.message} required description="Short label that shows in lists and reports.">
          <Input {...register('description')} placeholder="e.g. Office stationery purchase" maxLength={100} />
        </FormField>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3">
        <FormField
          label="Receipts"
          required={isCashPm}
        >
          {legacyUrl && (
            <div className="mb-2 flex items-center gap-2 rounded-md bg-surface/40 px-2.5 py-1.5 text-[12px] ring-1 ring-inset ring-hairline">
              <span className="shrink-0 text-fg-subtle" aria-hidden>🔗</span>
              <a
                href={legacyUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-0 flex-1 truncate font-medium text-fg hover:underline"
                title={legacyUrl}
              >
                Legacy receipt link
              </a>
              {onRemoveLegacyUrl && (
                <button
                  type="button"
                  onClick={onRemoveLegacyUrl}
                  className="inline-flex h-6 items-center rounded-md px-1.5 text-[11px] font-medium text-fg-subtle transition-colors hover:bg-surface hover:text-danger"
                >
                  Remove
                </button>
              )}
            </div>
          )}
          <AttachmentDropZone
            value={attachments}
            onChange={onAttachmentsChange}
            expenseId={expenseId}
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

/**
 * Thin wrapper around `ExpenseFormFields` that owns the local state for the
 * "Suggest a vendor / category" inline dialogs. Lifting the state here keeps
 * both the Create and Edit/Resubmit dialog bodies clean — they just render
 * the wrapper and the suggestion-modal scaffolding rides along.
 */
function ExpenseFormFieldsWithSuggestions(props: Omit<
  React.ComponentProps<typeof ExpenseFormFields>,
  'onSuggestVendor'
>) {
  const { has } = usePermissions();
  const canSuggestVendor = has('cashflow_vendor_request');
  const [showVendorRequest, setShowVendorRequest] = useState(false);

  return (
    <>
      <ExpenseFormFields
        {...props}
        onSuggestVendor={canSuggestVendor ? () => setShowVendorRequest(true) : undefined}
      />
      <VendorFormDialog
        mode="request"
        open={showVendorRequest}
        onOpenChange={setShowVendorRequest}
      />
    </>
  );
}

function expenseToFormValues(e: ExpenseListItem, includeEditReason: boolean): CreateValues | EditValues {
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
    source,
    // `branch_target` is either 'general' (company-wide) or the branch
    // id as a string. Legacy rows that have neither default to '' and
    // force the user to pick before save — Zod required-string blocks
    // submission so we never lose attribution silently.
    branch_target: e.is_for_general
      ? 'general'
      : e.for_branch_id
        ? String(e.for_branch_id)
        : '',
    vendor_id: e.vendor_id ? String(e.vendor_id) : '',
    description: e.description,
    reference_no: e.reference_no ?? '',
  };
  if (!includeEditReason) return base;
  return { ...base, edit_reason: '' } satisfies EditValues;
}

function toApiPayload(
  v: CreateValues,
  _isCashPm: boolean,
  extras: {
    attachmentIds?: number[];
    removeAttachmentUrl?: boolean;
  } = {},
): ExpenseCreateInput {
  const source = v.source;

  let paid_from_pool_id: number | null = null;
  let staff_id: number | null = null;
  if (source.startsWith('pool:')) {
    paid_from_pool_id = Number(source.slice(5));
  } else if (source.startsWith('staff:')) {
    staff_id = Number(source.slice(6));
  }

  // Branch attribution — the form's `branch_target` is either the literal
  // 'general' (company-wide) or the branch id as a string. Translate to the
  // backend's `for_branch_id` + `is_for_general` pair so the validator is
  // happy ("either a branch OR mark general") and the audit log is honest
  // about which branch's books the payment belongs to.
  const isGeneral = v.branch_target === 'general';
  const for_branch_id = !isGeneral && v.branch_target
    ? Number(v.branch_target)
    : null;

  return {
    expense_date: v.expense_date,
    amount: Number(v.amount),
    category_id: Number(v.category_id),
    payment_method_id: Number(v.payment_method_id),
    paid_from_pool_id,
    staff_id,
    for_branch_id,
    is_for_general: isGeneral,
    vendor_id: v.vendor_id ? Number(v.vendor_id) : null,
    description: v.description,
    reference_no: v.reference_no || null,
    // Attachments — bound by the backend post-save. Always sent (even
    // empty) so the request shape is stable.
    attachment_ids: extras.attachmentIds ?? [],
    ...(extras.removeAttachmentUrl ? { remove_attachment_url: true } : {}),
  };
}
