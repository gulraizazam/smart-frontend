import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CreditCard, Loader2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
  const qc = useQueryClient();

  const existing = useQuery({
    queryKey: ['payment-modes', 'edit', paymentModeId],
    queryFn: () => api.get<PaymentMode>(`/api/payment_modes/${paymentModeId}/edit`),
    enabled: open && mode === 'edit' && !!paymentModeId,
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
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

  const mutation = useMutation({
    mutationFn: (v: Values) => {
      const payload = {
        name: v.name,
        type: v.type,
        payment_type: Number(v.payment_type),
        active: Number(v.active),
      };
      if (mode === 'create') {
        return api.post('/api/payment_modes', payload);
      }
      return api.put(`/api/payment_modes/${paymentModeId}`, payload);
    },
    onSuccess: () => {
      toast.success(mode === 'create' ? 'Payment mode created.' : 'Payment mode updated.');
      qc.invalidateQueries({ queryKey: ['payment-modes'] });
      onOpenChange(false);
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not save payment mode'),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <DialogHeader className="bg-gradient-to-br from-accent-cyan/10 to-brand-blue/10 px-5 pt-5 pb-4 space-y-0">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-lg bg-accent-cyan text-white shadow-sm">
              <CreditCard className="size-4" />
            </span>
            <div>
              <DialogTitle className="text-[15px]">
                {mode === 'create' ? 'Add payment mode' : 'Edit payment mode'}
              </DialogTitle>
              <p className="text-[11.5px] text-fg-subtle">
                Set the display name and the category it maps to in reports.
              </p>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="px-5 py-4 space-y-3">
          {mode === 'edit' && existing.isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          ) : (
            <>
              <Field label="Name" error={errors.name?.message} required>
                <Input {...register('name')} placeholder="e.g. Cash at counter, Visa Terminal" />
              </Field>

              <Field label="Type" error={errors.type?.message} required>
                <Input
                  {...register('type')}
                  placeholder="e.g. cash, card, bank"
                />
                <div className="mt-1 text-[11px] text-fg-subtle">
                  Free-form identifier used internally.
                </div>
              </Field>

              <Field label="Payment type" error={errors.payment_type?.message} required>
                <Select {...register('payment_type')} placeholder="Select category…">
                  <option value="">Select category…</option>
                  {PAYMENT_TYPE_OPTIONS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </Select>
                <div className="mt-1 text-[11px] text-fg-subtle">
                  Reporting bucket (Cash / Credit Card / …) this mode rolls up into.
                </div>
              </Field>

              <Field label="Status" error={errors.active?.message}>
                <Switch {...register('active')} />
              </Field>
            </>
          )}
        </form>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={mutation.isPending}
          >
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={handleSubmit((v) => mutation.mutate(v))}
            disabled={mutation.isPending || (mode === 'edit' && existing.isLoading)}
          >
            {mutation.isPending && <Loader2 className="size-4 animate-spin" />}
            {mode === 'create' ? 'Create' : 'Save changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  error,
  required,
  children,
}: {
  label: string;
  error?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <Label className="mb-1 block text-[11.5px] font-medium text-fg-muted">
        {label}
        {required && <span className="ml-0.5 text-danger">*</span>}
      </Label>
      {children}
      {error && <div className="mt-1 text-[11px] text-danger">{error}</div>}
    </div>
  );
}
