import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CalendarOff } from 'lucide-react';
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
import { Switch } from '@/components/ui/switch';
import type { LeaveTypePayload, LeaveTypeRow } from './leave-type-entity-types';

const schema = z.object({
  name: z.string().min(1, 'Name is required').max(100),
  is_paid: z.union([z.literal('1'), z.literal('0')]),
  active: z.union([z.literal('1'), z.literal('0')]),
});

type Values = z.infer<typeof schema>;

interface Props {
  mode: 'create' | 'edit';
  leaveTypeId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function LeaveTypeFormDialog({ mode, leaveTypeId, open, onOpenChange }: Props) {
  // Edit uses the list cache when possible (no dedicated show endpoint).
  const existing = useQuery({
    queryKey: ['hr-leave-types', 'list'],
    queryFn: () => api.get<LeaveTypeRow[]>('/api/hr/leave-types'),
    enabled: open && mode === 'edit',
    staleTime: 60_000,
  });

  const record = mode === 'edit' ? existing.data?.find((t) => t.id === leaveTypeId) : undefined;

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', is_paid: '1', active: '1' },
  });

  useEffect(() => {
    if (!open) return;
    if (mode === 'create') {
      reset({ name: '', is_paid: '1', active: '1' });
      return;
    }
    if (!record) return;
    reset({
      name: record.name,
      is_paid: record.is_paid ? '1' : '0',
      active: record.active ? '1' : '0',
    });
  }, [open, mode, record, reset]);

  const submit = useFormDialogMutation<LeaveTypeRow, Values, Values>({
    mutationFn: (values) => {
      const body: LeaveTypePayload = {
        name: values.name,
        is_paid: values.is_paid === '1',
        active: values.active === '1',
      };
      if (mode === 'create') {
        return api.post<LeaveTypeRow>('/api/hr/leave-types', body);
      }
      return api.patch<LeaveTypeRow>(`/api/hr/leave-types/${leaveTypeId}`, body);
    },
    invalidateKeys: [['hr-leave-types', 'list']],
    successMessage: mode === 'create' ? 'Leave type created' : 'Leave type updated',
    errorFallback: 'Could not save leave type',
    setError,
    onClose: () => onOpenChange(false),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !submit.isPending && onOpenChange(false)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={CalendarOff}
          title={mode === 'create' ? 'Add leave type' : 'Edit leave type'}
          description="Categories employees can pick from when requesting time off."
        />
        <form onSubmit={handleSubmit((v) => submit.mutate(v))} className="px-5 py-4 space-y-3" noValidate>
          <FormField label="Name" required error={errors.name?.message}>
            <Input {...register('name')} autoComplete="off" className="h-9" />
          </FormField>
          <FormField label="Paid" required error={errors.is_paid?.message}>
            <Switch {...register('is_paid')} onLabel="Paid" offLabel="Unpaid" />
          </FormField>
          <FormField label="Status" error={errors.active?.message}>
            <Switch {...register('active')} />
          </FormField>
        </form>
        <FormDialogFooter
          mode={mode}
          isSubmitting={submit.isPending}
          isDirty={isDirty}
          onCancel={() => onOpenChange(false)}
          onSubmit={handleSubmit((v) => submit.mutate(v))}
          submitLabel={mode === 'create' ? 'Create leave type' : 'Save changes'}
        />
      </DialogContent>
    </Dialog>
  );
}
