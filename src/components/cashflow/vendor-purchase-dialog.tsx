import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ShoppingCart } from 'lucide-react';
import {
  type CashFlowVendor,
  type VendorPurchaseInput,
  type VendorTransaction,
  fetchExpenseFormData,
  recordVendorPurchase,
  updateVendorTransaction,
} from '@/lib/cashflow-api';
import { minDateISO, todayISO } from '@/lib/dates';
import { useFormDialogMutation } from '@/lib/use-form-dialog-mutation';
import { Dialog, DialogContent, DialogHero } from '@/components/ui/dialog';
import { FormDialogFooter } from '@/components/ui/form-dialog-footer';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

interface Props {
  mode: 'create' | 'edit';
  /** Minimal vendor handle — id is used for the API path, name for the title.
   *  Accepting `Pick<CashFlowVendor, 'id' | 'name'>` lets callers open this
   *  dialog from contexts (overview, ledger, vendor list) where they may
   *  only have a partial vendor record. */
  vendor: Pick<CashFlowVendor, 'id' | 'name'>;
  transaction?: VendorTransaction;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const baseSchema = z.object({
  description: z.string().trim().min(3, 'Description must be at least 3 characters').max(100),
  amount: z.coerce.number().int('Whole numbers only').min(1).max(99_999_999),
  transaction_date: z.string().min(1, 'Date is required'),
  reference_no: z.string().trim().max(100).optional().default(''),
  branch_target: z.string().min(1, 'Pick a branch or General/Company-wide'),
  attachment_url: z.string().trim().max(500).optional().default(''),
  status: z.enum(['ordered', 'delivered']),
});

const createSchema = baseSchema;
// Edit mode requires `edit_reason` so the audit log captures why the row was
// touched (mirrors Expenses + Transfers edit contracts).
const editSchema = baseSchema.extend({
  edit_reason: z.string().trim().min(5, 'Edit reason must be at least 5 characters').max(500),
});

type Values = z.infer<typeof editSchema>;

export function VendorPurchaseDialog({ mode, vendor, transaction, open, onOpenChange }: Props) {
  const formData = useQuery({
    queryKey: ['cashflow', 'expense-form-data'],
    queryFn: ({ signal }) => fetchExpenseFormData(signal),
    enabled: open,
    staleTime: 60_000,
  });

  const {
    control,
    register,
    handleSubmit,
    reset,
    setError,
    watch,
    formState: { errors, isDirty },
  } = useForm<Values>({
    resolver: zodResolver(mode === 'edit' ? editSchema : createSchema),
    defaultValues: txToValues(transaction),
  });

  useEffect(() => {
    if (open) reset(txToValues(transaction));
  }, [open, transaction, reset]);

  // New purchases are always recorded as `ordered`; the `delivered` status
  // is reached later via the Mark Delivered flow which forces an attachment.
  // For edits we keep whatever status the row already has (txToValues
  // populates it). Attachment requirement only kicks in for delivered rows
  // — i.e. when admin-editing an already-delivered purchase.
  const watchedStatus = watch('status');
  const attachmentRequired = watchedStatus === 'delivered';

  const mutation = useFormDialogMutation<VendorTransaction, Values, Values>({
    mutationFn: (v) => {
      const isGeneral = v.branch_target === 'general';
      const payload: VendorPurchaseInput = {
        amount: Number(v.amount),
        description: v.description,
        reference_no: v.reference_no || null,
        attachment_url: v.attachment_url || null,
        transaction_date: v.transaction_date,
        is_for_general: isGeneral,
        for_branch_id: isGeneral ? null : Number(v.branch_target),
        status: v.status,
        // Edit-only — the schema gates this field's presence at validation
        // time, so on `create` it's undefined and the API ignores it.
        edit_reason: 'edit_reason' in v ? v.edit_reason : undefined,
      };
      // Server enforces attachment_url required when status is delivered.
      if (payload.status === 'delivered' && !payload.attachment_url) {
        throw new Error('Attachment is required when status is delivered.');
      }
      return mode === 'create'
        ? recordVendorPurchase(vendor.id, payload)
        : updateVendorTransaction(vendor.id, transaction!.id, payload);
    },
    invalidateKeys: [
      ['cashflow', 'vendors'],
      ['cashflow', 'vendors-overview'],
      ['cashflow', 'vendor-ledger', vendor.id] as const,
      // Vendor `cached_balance` changes on amount edits / delivered toggles;
      // the Settings page surfaces those balances, so refresh that cache too.
      ['cashflow', 'settings'],
    ],
    successMessage: mode === 'create' ? 'Purchase recorded.' : 'Purchase updated.',
    errorFallback: 'Could not save purchase',
    setError: setError as never,
    fields: ['description', 'amount', 'transaction_date', 'reference_no', 'attachment_url', 'status'] as const,
    onClose: () => onOpenChange(false),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHero
          icon={ShoppingCart}
          title={mode === 'create' ? `Record purchase — ${vendor.name}` : `Edit purchase — ${vendor.name}`}
          description={
            mode === 'create'
              ? 'New purchases default to Ordered. Use Mark Delivered later to attach the invoice.'
              : 'Update the purchase entry. If you change the status to Delivered, an attachment is required.'
          }
        />
        <form
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
          className="max-h-[70vh] overflow-y-auto px-5 py-4"
        >
          {formData.isLoading || !formData.data ? (
            <FormSkeleton />
          ) : (
            <>
              <FormField label="Description" error={errors.description?.message} required>
                <Input {...register('description')} placeholder="e.g. Medical consumables — syringes, gloves" maxLength={100} />
              </FormField>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FormField label="Amount (PKR)" error={errors.amount?.message} required>
                  <Input type="number" min="1" step="1" {...register('amount')} />
                </FormField>
                <FormField label="Date" error={errors.transaction_date?.message} required description="Up to 7 days back.">
                  <Input type="date" min={minDateISO()} max={todayISO()} {...register('transaction_date')} />
                </FormField>
              </div>
              {/* Status is hidden — every new purchase starts as `ordered`. The
                  Mark Delivered action on the ledger row promotes it later. */}
              <input type="hidden" {...register('status')} />
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FormField label="Reference / invoice no." error={errors.reference_no?.message}>
                  <Input {...register('reference_no')} placeholder="Optional" />
                </FormField>
                <FormField label="For" error={errors.branch_target?.message} required>
                  <Controller
                    control={control}
                    name="branch_target"
                    render={({ field }) => (
                      <Select
                        value={field.value ?? ''}
                        onChange={(e) => field.onChange(e.target.value)}
                        onBlur={field.onBlur}
                        ref={field.ref}
                      >
                        <option value="">Select…</option>
                        <option value="general">General / Company-wide</option>
                        {formData.data!.branches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </Select>
                    )}
                  />
                </FormField>
              </div>
              <div className="mt-3">
                <FormField
                  label={attachmentRequired ? 'Attachment URL (required for delivered)' : 'Attachment URL'}
                  error={errors.attachment_url?.message}
                  required={attachmentRequired}
                  description="Google Drive share link to the receipt or invoice."
                >
                  <Input type="url" {...register('attachment_url')} placeholder="https://drive.google.com/..." maxLength={500} />
                </FormField>
              </div>
              {mode === 'edit' && (
                <FormField
                  label="Edit reason"
                  error={(errors as Record<string, { message?: string } | undefined>).edit_reason?.message}
                  required
                  description="At least 5 characters — captured in the audit trail alongside the field diff."
                  className="mt-3"
                >
                  <Input
                    {...register('edit_reason' as never)}
                    maxLength={500}
                    placeholder="e.g. Corrected amount per supplier invoice"
                  />
                </FormField>
              )}
            </>
          )}
        </form>
        <FormDialogFooter
          mode={mode}
          submitLabel={mode === 'create' ? 'Record purchase' : 'Save changes'}
          isSubmitting={mutation.isPending}
          isDirty={isDirty}
          submitDisabled={formData.isLoading}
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
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="space-y-1.5">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-9 w-full" />
        </div>
      ))}
    </div>
  );
}

function txToValues(t?: VendorTransaction): Values {
  return {
    description: t?.description ?? '',
    amount: Number(t?.amount ?? 0),
    transaction_date: t?.transaction_date ? t.transaction_date.slice(0, 10) : todayISO(),
    reference_no: t?.reference_no ?? '',
    branch_target: t ? (t.is_for_general ? 'general' : t.for_branch_id ? String(t.for_branch_id) : '') : '',
    attachment_url: t?.attachment_url ?? '',
    status: (t?.status as 'ordered' | 'delivered') ?? 'ordered',
    // `edit_reason` lives on the edit-mode schema only; harmless to seed
    // empty on create (the create resolver ignores it).
    edit_reason: '',
  };
}
