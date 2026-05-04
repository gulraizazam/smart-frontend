import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CreditCard } from 'lucide-react';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { PAYMENT_TYPE_OPTIONS, type PaymentMode } from './types';

interface Props {
  mode: 'create' | 'edit';
  paymentModeId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const schema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(255),
  type: z.string().trim().min(1, 'Type is required').max(100),
  payment_type: z.string().min(1, 'Payment type is required'),
  active: z.enum(['0', '1']),
});

type Values = z.infer<typeof schema>;

export function PaymentModeFormDialog({ mode, paymentModeId, open, onOpenChange }: Props) {
  const existing = useQuery({
    queryKey: ['payment-modes', 'edit', paymentModeId],
    queryFn: () => api.get<PaymentMode>(`/api/payment_modes/${paymentModeId}/edit`),
    enabled: open && mode === 'edit' && !!paymentModeId,
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', type: '', payment_type: '', active: '1' },
  });

  useEffect(() => {
    if (mode !== 'edit' || !existing.data) return;
    const p = existing.data;
    reset({
      name: p.name ?? '',
      type: typeof p.type === 'string' ? p.type.toLowerCase() : '',
      payment_type:
        typeof p.payment_type === 'number'
          ? String(p.payment_type)
          : // list/display may have returned a label — fall back to matching by label
            (PAYMENT_TYPE_OPTIONS.find((o) => o.name === p.payment_type)?.id ?? ''),
      active: p.active === 1 || p.active === true ? '1' : '0',
    });
  }, [mode, existing.data, reset]);

  useEffect(() => {
    if (!open) reset();
  }, [open, reset]);

  const mutation = useFormDialogMutation<PaymentMode, Values, Values>({
    mutationFn: (v) => {
      const payload = {
        name: v.name,
        type: v.type,
        payment_type: Number(v.payment_type),
        active: Number(v.active),
      };
      return mode === 'create'
        ? api.post<PaymentMode>('/api/payment_modes', payload)
        : api.put<PaymentMode>(`/api/payment_modes/${paymentModeId}`, payload);
    },
    invalidateKeys: [['payment-modes']],
    successMessage: mode === 'create' ? 'Payment mode created.' : 'Payment mode updated.',
    errorFallback: 'Could not save payment mode',
    setError,
    onClose: () => onOpenChange(false),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <DialogHero
          icon={CreditCard}
          title={mode === 'create' ? 'Add payment mode' : 'Edit payment mode'}
          description="Set the display name and the category it maps to in reports."
        />

        <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="px-5 py-4 space-y-3">
          {mode === 'edit' && existing.isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          ) : (
            <>
              <FormField label="Name" error={errors.name?.message} required>
                <Input {...register('name')} placeholder="e.g. Cash at counter, Visa Terminal" />
              </FormField>

              <FormField
                label="Type"
                error={errors.type?.message}
                required
                description="Free-form identifier used internally."
              >
                <Input {...register('type')} placeholder="e.g. cash, card, bank" />
              </FormField>

              <FormField
                label="Payment type"
                error={errors.payment_type?.message}
                required
                description="Reporting bucket (Cash / Credit Card / …) this mode rolls up into."
              >
                <Select {...register('payment_type')} placeholder="Select category…">
                  <option value="">Select category…</option>
                  {PAYMENT_TYPE_OPTIONS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </Select>
              </FormField>

              <FormField label="Status" error={errors.active?.message}>
                <Switch {...register('active')} />
              </FormField>
            </>
          )}
        </form>

        <FormDialogFooter
          mode={mode}
          isSubmitting={mutation.isPending}
          isDirty={isDirty}
          submitDisabled={mode === 'edit' && existing.isLoading}
          onCancel={() => onOpenChange(false)}
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
        />
      </DialogContent>
    </Dialog>
  );
}
