import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowRightLeft } from 'lucide-react';
import {
  type CashTransferItem,
  type TransferCreateInput,
  type TransferUpdateInput,
  createTransfer,
  editTransfer,
  fetchExpenseFormData,
} from '@/lib/cashflow-api';
import { useFormDialogMutation } from '@/lib/use-form-dialog-mutation';
import { Dialog, DialogContent, DialogHero } from '@/components/ui/dialog';
import { FormDialogFooter } from '@/components/ui/form-dialog-footer';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

interface Props {
  mode: 'create' | 'edit';
  transfer?: CashTransferItem;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const todayISO = () => new Date().toISOString().slice(0, 10);
const minDateISO = () => {
  const d = new Date();
  d.setDate(d.getDate() - 7);
  return d.toISOString().slice(0, 10);
};

const baseShape = {
  amount: z.coerce.number().int('Whole numbers only').min(1, 'Amount must be at least 1').max(99_999_999),
  method: z.enum(['physical_cash', 'bank_deposit'], { errorMap: () => ({ message: 'Pick a method' }) }),
  from_pool_id: z.coerce.number().int().min(1, 'From pool is required'),
  to_pool_id: z.coerce.number().int().min(1, 'To pool is required'),
  attachment_url: z.string().trim().min(1, 'Attachment is required').max(500),
  description: z.string().trim().max(100).optional().default(''),
};

const createSchema = z
  .object({ ...baseShape, transfer_date: z.string().min(1, 'Date is required') })
  .refine((v) => v.from_pool_id !== v.to_pool_id, {
    path: ['to_pool_id'],
    message: 'Source and destination pools must be different.',
  });

const editSchema = z
  .object({
    ...baseShape,
    edit_reason: z.string().trim().min(5, 'Edit reason must be at least 5 characters').max(50),
  })
  .refine((v) => v.from_pool_id !== v.to_pool_id, {
    path: ['to_pool_id'],
    message: 'Source and destination pools must be different.',
  });

type CreateValues = z.infer<typeof createSchema>;
type EditValues = z.infer<typeof editSchema>;

export function TransferFormDialog({ mode, transfer, open, onOpenChange }: Props) {
  const formData = useQuery({
    queryKey: ['cashflow', 'expense-form-data'],
    queryFn: ({ signal }) => fetchExpenseFormData(signal),
    enabled: open,
    staleTime: 60_000,
  });

  if (mode === 'edit' && transfer) {
    return (
      <EditDialog
        transfer={transfer}
        formData={formData.data}
        formDataLoading={formData.isLoading}
        open={open}
        onOpenChange={onOpenChange}
      />
    );
  }
  return (
    <CreateDialog
      formData={formData.data}
      formDataLoading={formData.isLoading}
      open={open}
      onOpenChange={onOpenChange}
    />
  );
}

function CreateDialog({
  formData,
  formDataLoading,
  open,
  onOpenChange,
}: {
  formData: { pools: Array<{ id: number; name: string }> } | undefined;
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
    formState: { errors, isDirty },
  } = useForm<CreateValues>({
    resolver: zodResolver(createSchema),
    defaultValues: {
      transfer_date: todayISO(),
      amount: 0,
      method: 'physical_cash',
      from_pool_id: 0,
      to_pool_id: 0,
      attachment_url: '',
      description: '',
    },
  });

  useEffect(() => {
    if (!open) reset();
  }, [open, reset]);

  const mutation = useFormDialogMutation<CashTransferItem, CreateValues, CreateValues>({
    mutationFn: (v) => createTransfer(toApiPayload(v)),
    invalidateKeys: [['cashflow', 'transfers'], ['cashflow', 'settings']],
    successMessage: 'Transfer recorded.',
    errorFallback: 'Could not record transfer',
    setError: setError as never,
    fields: ['transfer_date', 'amount', 'method', 'from_pool_id', 'to_pool_id', 'attachment_url', 'description'] as const,
    onClose: () => onOpenChange(false),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHero
          icon={ArrowRightLeft}
          title="New cash transfer"
          description="Move money between two pools — branch ↔ HO ↔ bank. Attachment is mandatory."
        />
        <form
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
          className="max-h-[70vh] overflow-y-auto px-5 py-4"
        >
          {formDataLoading || !formData ? (
            <FormSkeleton />
          ) : (
            <Body
              control={control as never}
              register={register as never}
              errors={errors as Record<string, { message?: string } | undefined>}
              pools={formData.pools as never}
              showDate
              showEditReason={false}
            />
          )}
        </form>
        <FormDialogFooter
          mode="create"
          submitLabel="Submit transfer"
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

function EditDialog({
  transfer,
  formData,
  formDataLoading,
  open,
  onOpenChange,
}: {
  transfer: CashTransferItem;
  formData: { pools: Array<{ id: number; name: string }> } | undefined;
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
    formState: { errors, isDirty },
  } = useForm<EditValues>({
    resolver: zodResolver(editSchema),
    defaultValues: transferToValues(transfer),
  });

  useEffect(() => {
    if (open) reset(transferToValues(transfer));
  }, [open, transfer, reset]);

  const mutation = useFormDialogMutation<CashTransferItem, EditValues, EditValues>({
    mutationFn: (v) =>
      editTransfer(transfer.id, {
        ...toApiPayload(v),
        edit_reason: v.edit_reason,
      } as TransferUpdateInput),
    invalidateKeys: [['cashflow', 'transfers'], ['cashflow', 'settings']],
    successMessage: 'Transfer updated.',
    errorFallback: 'Could not update transfer',
    setError: setError as never,
    fields: ['amount', 'method', 'from_pool_id', 'to_pool_id', 'attachment_url', 'description', 'edit_reason'] as const,
    onClose: () => onOpenChange(false),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHero
          icon={ArrowRightLeft}
          title="Edit cash transfer"
          description="Pool balances will be re-synced automatically. The edit reason is recorded in the audit log."
        />
        <form
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
          className="max-h-[70vh] overflow-y-auto px-5 py-4"
        >
          {formDataLoading || !formData ? (
            <FormSkeleton />
          ) : (
            <Body
              control={control as never}
              register={register as never}
              errors={errors as Record<string, { message?: string } | undefined>}
              pools={formData.pools as never}
              showDate={false}
              showEditReason
            />
          )}
        </form>
        <FormDialogFooter
          mode="edit"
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
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="space-y-1.5">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-9 w-full" />
        </div>
      ))}
    </div>
  );
}

type LooseControl = Parameters<typeof Controller>[0]['control'];
type LooseRegister = (name: string) => Record<string, unknown>;

function Body({
  control,
  register,
  errors,
  pools,
  showDate,
  showEditReason,
}: {
  control: LooseControl;
  register: LooseRegister;
  errors: Record<string, { message?: string } | undefined>;
  pools: Array<{ id: number; name: string }>;
  showDate: boolean;
  showEditReason: boolean;
}) {
  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {showDate && (
          <FormField label="Date" error={errors.transfer_date?.message} required description="Today or up to 7 days ago.">
            <Input type="date" min={minDateISO()} max={todayISO()} {...register('transfer_date')} />
          </FormField>
        )}
        <FormField label="Amount (PKR)" error={errors.amount?.message} required>
          <Input type="number" min="1" step="1" {...register('amount')} />
        </FormField>
        <FormField label="Method" error={errors.method?.message} required>
          <Controller
            control={control}
            name="method"
            render={({ field }) => (
              <Select
                value={field.value == null ? '' : String(field.value)}
                onChange={(e) => field.onChange(e.target.value)}
                onBlur={field.onBlur}
                ref={field.ref}
              >
                <option value="physical_cash">Physical cash</option>
                <option value="bank_deposit">Bank deposit</option>
              </Select>
            )}
          />
        </FormField>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField label="From pool" error={errors.from_pool_id?.message} required>
          <Controller
            control={control}
            name="from_pool_id"
            render={({ field }) => (
              <Select
                value={field.value == null ? '' : String(field.value)}
                onChange={(e) => field.onChange(e.target.value === '' ? 0 : Number(e.target.value))}
                onBlur={field.onBlur}
                ref={field.ref}
              >
                <option value="">Select source pool…</option>
                {pools.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            )}
          />
        </FormField>
        <FormField label="To pool" error={errors.to_pool_id?.message} required>
          <Controller
            control={control}
            name="to_pool_id"
            render={({ field }) => (
              <Select
                value={field.value == null ? '' : String(field.value)}
                onChange={(e) => field.onChange(e.target.value === '' ? 0 : Number(e.target.value))}
                onBlur={field.onBlur}
                ref={field.ref}
              >
                <option value="">Select destination pool…</option>
                {pools.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            )}
          />
        </FormField>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3">
        <FormField
          label="Attachment URL"
          error={errors.attachment_url?.message}
          required
          description="Google Drive share link for the deposit slip / transfer receipt."
        >
          <Input type="url" {...register('attachment_url')} placeholder="https://drive.google.com/..." />
        </FormField>
        <FormField label="Notes" error={errors.description?.message} description="Optional, max 100 chars.">
          <Input {...register('description')} maxLength={100} />
        </FormField>
      </div>

      {showEditReason && (
        <div className="mt-3">
          <FormField
            label="Edit reason"
            error={errors.edit_reason?.message}
            required
            description="At least 5 characters — captured in the audit trail."
          >
            <Input {...register('edit_reason')} maxLength={50} />
          </FormField>
        </div>
      )}
    </>
  );
}

function transferToValues(t: CashTransferItem): EditValues {
  return {
    amount: Number(t.amount),
    method: t.method,
    from_pool_id: t.from_pool_id,
    to_pool_id: t.to_pool_id,
    attachment_url: t.attachment_url ?? '',
    description: t.description ?? '',
    edit_reason: '',
  };
}

function toApiPayload(v: CreateValues | EditValues): TransferCreateInput {
  return {
    transfer_date: 'transfer_date' in v ? v.transfer_date : '',
    amount: Number(v.amount),
    method: v.method,
    from_pool_id: Number(v.from_pool_id),
    to_pool_id: Number(v.to_pool_id),
    attachment_url: v.attachment_url,
    description: v.description || null,
  };
}
