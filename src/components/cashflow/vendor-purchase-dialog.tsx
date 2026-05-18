import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ShoppingCart } from 'lucide-react';
import {
  type CashFlowVendor,
  type VendorPurchaseInput,
  type VendorTransaction,
  deleteVendorTransactionAttachment,
  fetchExpenseFormData,
  fetchVendors,
  recordVendorPurchase,
  updateVendorTransaction,
  uploadVendorTransactionAttachment,
} from '@/lib/cashflow-api';
import {
  AttachmentDropZone,
  type AttachmentDropZoneItem,
} from '@/components/cashflow/attachment-drop-zone';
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
   *  only have a partial vendor record. Omit it for a global "New order"
   *  — the form then shows a vendor picker. Edit mode always passes one. */
  vendor?: Pick<CashFlowVendor, 'id' | 'name'>;
  transaction?: VendorTransaction;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const baseSchema = z.object({
  // Only used by the global "New order" entry (no fixed vendor); the
  // in-component resolver makes it required in that case.
  vendor_id: z.string().trim().optional().default(''),
  description: z.string().trim().min(3, 'Description must be at least 3 characters').max(100),
  // attachment_url retired — receipts are uploaded via AttachmentDropZone
  // and bound by `attachment_ids` (mirror of Payments).
  amount: z.coerce.number().int('Whole numbers only').min(1).max(99_999_999),
  transaction_date: z.string().min(1, 'Date is required'),
  reference_no: z.string().trim().max(100).optional().default(''),
  branch_target: z.string().min(1, 'Pick a branch or General/Company-wide'),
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
  const hasFixedVendor = vendor != null;

  const formData = useQuery({
    queryKey: ['cashflow', 'expense-form-data'],
    queryFn: ({ signal }) => fetchExpenseFormData(signal),
    enabled: open,
    staleTime: 60_000,
  });

  // Only the global "New order" needs the picker; a fixed vendor skips it.
  const vendorsList = useQuery({
    queryKey: ['cashflow', 'vendors', 'picker'] as const,
    queryFn: ({ signal }) => fetchVendors({ is_active: '1', sort: 'name' }, 1, 500, signal),
    enabled: open && !hasFixedVendor,
    staleTime: 60_000,
  });

  const resolverSchema = useMemo(() => {
    const base = mode === 'edit' ? editSchema : createSchema;
    if (hasFixedVendor) return base;
    return base.superRefine((val, ctx) => {
      if (!val.vendor_id) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['vendor_id'], message: 'Pick a vendor' });
      }
    });
  }, [mode, hasFixedVendor]);

  const {
    control,
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm<Values>({
    resolver: zodResolver(resolverSchema),
    defaultValues: txToValues(transaction),
  });

  // Receipts/invoices — uploaded to R2 (mirror of Payments), bound to the
  // transaction via `attachment_ids` on submit. Edit mode pre-loads any
  // already-bound files so they show in the zone.
  const [attachments, setAttachments] = useState<AttachmentDropZoneItem[]>([]);

  useEffect(() => {
    if (open) {
      reset(txToValues(transaction));
      setAttachments(
        (transaction?.attachments ?? []).map((a) => ({
          id: a.id,
          file_name: a.file_name,
          mime_type: a.mime_type,
          file_size: a.file_size,
          sha256: a.sha256,
          uploaded_at: a.uploaded_at,
        })),
      );
    }
  }, [open, transaction, reset]);

  const mutation = useFormDialogMutation<VendorTransaction, Values, Values>({
    mutationFn: (v) => {
      const isGeneral = v.branch_target === 'general';
      const payload: VendorPurchaseInput = {
        amount: Number(v.amount),
        description: v.description,
        reference_no: v.reference_no || null,
        transaction_date: v.transaction_date,
        is_for_general: isGeneral,
        for_branch_id: isGeneral ? null : Number(v.branch_target),
        status: v.status,
        // Fresh + already-bound ids; the server's bindAttachments only
        // claims still-orphan rows so re-sending bound ones is a no-op.
        attachment_ids: attachments.map((a) => a.id),
        // Edit-only — the schema gates this field's presence at validation
        // time, so on `create` it's undefined and the API ignores it.
        edit_reason: 'edit_reason' in v ? v.edit_reason : undefined,
      };
      const targetVendorId = vendor?.id ?? Number(v.vendor_id);
      return mode === 'create'
        ? recordVendorPurchase(targetVendorId, payload)
        : updateVendorTransaction(targetVendorId, transaction!.id, payload);
    },
    invalidateKeys: [
      ['cashflow', 'vendors'],
      ['cashflow', 'vendor-transactions'],
      ['cashflow', 'vendors-overview'],
      // Vendor `cached_balance` changes on amount edits / delivered toggles;
      // the Settings page surfaces those balances, so refresh that cache too.
      ['cashflow', 'settings'],
      ...(vendor ? [['cashflow', 'vendor-ledger', vendor.id] as const] : []),
    ],
    successMessage: mode === 'create' ? 'Order recorded.' : 'Order updated.',
    errorFallback: 'Could not save order',
    setError: setError as never,
    fields: ['description', 'amount', 'transaction_date', 'reference_no', 'status'] as const,
    onClose: () => onOpenChange(false),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHero
          icon={ShoppingCart}
          title={
            mode === 'create'
              ? vendor
                ? `New order — ${vendor.name}`
                : 'New order'
              : `Edit order — ${vendor?.name ?? ''}`
          }
          description={
            mode === 'create'
              ? 'New orders default to Awaiting delivery. Use Mark delivered later to attach the invoice.'
              : 'Update the order. If you change the status to Delivered, an attachment is required.'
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
              {!hasFixedVendor && (
                <FormField
                  label="Vendor"
                  error={(errors as Record<string, { message?: string } | undefined>).vendor_id?.message}
                  required
                  className="mb-3"
                >
                  <Controller
                    control={control}
                    name="vendor_id"
                    render={({ field }) => (
                      <Select
                        value={field.value ?? ''}
                        onChange={(e) => field.onChange(e.target.value)}
                        onBlur={field.onBlur}
                        ref={field.ref}
                      >
                        <option value="">Select a vendor…</option>
                        {(vendorsList.data?.data ?? []).map((vd) => (
                          <option key={vd.id} value={vd.id}>
                            {vd.name}
                          </option>
                        ))}
                      </Select>
                    )}
                  />
                </FormField>
              )}
              <FormField label="Description" error={errors.description?.message} required>
                <Input {...register('description')} placeholder="e.g. Medical consumables — syringes, gloves" maxLength={100} />
              </FormField>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FormField label="Amount (PKR)" error={errors.amount?.message} required>
                  <Input type="number" min="1" step="1" {...register('amount')} />
                </FormField>
                <FormField
                  label="Date"
                  error={errors.transaction_date?.message}
                  required
                  description={
                    formData.data?.has_period_locks
                      ? 'Up to 7 days back. A date in a locked month will be rejected.'
                      : 'Up to 7 days back.'
                  }
                >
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
                  label="Invoice / receipt"
                  description="PDF or image, up to 10 MB each. Optional now — required when you mark the order delivered."
                >
                  <AttachmentDropZone
                    value={attachments}
                    onChange={setAttachments}
                    upload={uploadVendorTransactionAttachment}
                    remove={deleteVendorTransactionAttachment}
                    disabled={mutation.isPending}
                    maxFiles={5}
                  />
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
          submitLabel={mode === 'create' ? 'New order' : 'Save changes'}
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
    vendor_id: t?.vendor_id ? String(t.vendor_id) : '',
    description: t?.description ?? '',
    amount: Number(t?.amount ?? 0),
    transaction_date: t?.transaction_date ? t.transaction_date.slice(0, 10) : todayISO(),
    reference_no: t?.reference_no ?? '',
    branch_target: t ? (t.is_for_general ? 'general' : t.for_branch_id ? String(t.for_branch_id) : '') : '',
    status: (t?.status as 'ordered' | 'delivered') ?? 'ordered',
    // `edit_reason` lives on the edit-mode schema only; harmless to seed
    // empty on create (the create resolver ignores it).
    edit_reason: '',
  };
}
