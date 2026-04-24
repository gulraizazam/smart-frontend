import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CalendarOff, Loader2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
  const qc = useQueryClient();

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
    formState: { errors, isSubmitting },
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

  const submit = useMutation({
    mutationFn: (values: Values) => {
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
    onSuccess: () => {
      toast.success(mode === 'create' ? 'Leave type created' : 'Leave type updated');
      qc.invalidateQueries({ queryKey: ['hr-leave-types', 'list'] });
      onOpenChange(false);
    },
    onError: (err) => toast.error((err as Error).message || 'Could not save leave type'),
  });

  const onSubmit = async (values: Values) => {
    try {
      await submit.mutateAsync(values);
    } catch (err) {
      if (err instanceof ApiError) {
        for (const [field, messages] of Object.entries(err.fieldErrors)) {
          const key = field as keyof Values;
          if (key in values) setError(key, { message: messages[0] });
        }
      }
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !submit.isPending && onOpenChange(false)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={CalendarOff}
          title={mode === 'create' ? 'Add leave type' : 'Edit leave type'}
          description="Categories employees can pick from when requesting time off."
        />
        <form onSubmit={handleSubmit(onSubmit)} className="px-5 py-4 space-y-3" noValidate>
          <Field label="Name" required error={errors.name?.message}>
            <Input {...register('name')} autoComplete="off" className="h-9" />
          </Field>
          <Field label="Paid" required error={errors.is_paid?.message}>
            <Switch {...register('is_paid')} onLabel="Paid" offLabel="Unpaid" />
          </Field>
          <Field label="Status" error={errors.active?.message}>
            <Switch {...register('active')} />
          </Field>
          <DialogFooter className="-mx-5 -mb-4 mt-4 border-t border-hairline bg-surface/30 px-5 py-3">
            <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="size-4 animate-spin" />}
              {mode === 'create' ? 'Create leave type' : 'Save changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  required,
  error,
  children,
  className,
}: {
  label: string;
  required?: boolean;
  error?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('space-y-1', className)}>
      <Label className="flex items-center gap-1 text-[11.5px]">
        {label}
        {required && <span className="text-danger" aria-hidden>*</span>}
      </Label>
      {children}
      {error && (
        <p role="alert" className="text-[11px] text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
