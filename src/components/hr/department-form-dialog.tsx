import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Briefcase, Loader2 } from 'lucide-react';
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
import type { DepartmentPayload, DepartmentRow } from './department-types';

const schema = z.object({
  name: z.string().min(1, 'Name is required').max(255),
  active: z.union([z.literal('1'), z.literal('0')]).default('1'),
});

type Values = z.infer<typeof schema>;

interface Props {
  mode: 'create' | 'edit';
  departmentId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function DepartmentFormDialog({ mode, departmentId, open, onOpenChange }: Props) {
  const existing = useQuery({
    queryKey: ['hr-departments', 'show', departmentId],
    queryFn: () => api.get<DepartmentRow>(`/api/hr/departments/${departmentId}`),
    enabled: open && mode === 'edit' && departmentId != null,
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm<Values>({
    // zod's default() on optional/union gives cross-generic noise in RHF;
    // casting here keeps the resolver happy without changing runtime.
    resolver: zodResolver(schema) as unknown as import('react-hook-form').Resolver<Values>,
    defaultValues: { name: '', active: '1' },
  });

  useEffect(() => {
    if (!open) return;
    if (mode === 'create') {
      reset({ name: '', active: '1' });
      return;
    }
    const d = existing.data;
    if (!d) return;
    reset({ name: d.name, active: d.active ? '1' : '0' });
  }, [open, mode, existing.data, reset]);

  const submit = useFormDialogMutation<DepartmentRow, Values, Values>({
    mutationFn: (values) => {
      const body: DepartmentPayload = { name: values.name, active: values.active === '1' };
      if (mode === 'create') {
        return api.post<DepartmentRow>('/api/hr/departments', body);
      }
      return api.patch<DepartmentRow>(`/api/hr/departments/${departmentId}`, body);
    },
    // Department picker on the designation form reads the lookup too.
    invalidateKeys: [['hr-departments'], ['hr-departments', 'lookup']],
    successMessage: mode === 'create' ? 'Department created' : 'Department updated',
    errorFallback: 'Could not save department',
    setError,
    onClose: () => onOpenChange(false),
  });

  const isLoading = mode === 'edit' && existing.isLoading;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !submit.isPending && onOpenChange(false)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={Briefcase}
          title={mode === 'create' ? 'Add department' : 'Edit department'}
          description="Top-level org unit used for employee grouping and reporting."
        />
        {isLoading ? (
          <div className="flex items-center justify-center px-5 py-10 text-fg-muted text-[13px]">
            <Loader2 className="size-4 animate-spin mr-2" /> Loading…
          </div>
        ) : (
          <form onSubmit={handleSubmit((v) => submit.mutate(v))} className="px-5 py-4 space-y-3" noValidate>
            <FormField label="Name" required error={errors.name?.message}>
              <Input {...register('name')} autoComplete="off" className="h-9" />
            </FormField>
            <FormField label="Status" error={errors.active?.message}>
              <Switch {...register('active')} />
            </FormField>
          </form>
        )}
        {!isLoading && (
          <FormDialogFooter
            mode={mode}
            isSubmitting={submit.isPending}
            isDirty={isDirty}
            onCancel={() => onOpenChange(false)}
            onSubmit={handleSubmit((v) => submit.mutate(v))}
            submitLabel={mode === 'create' ? 'Create department' : 'Save changes'}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
