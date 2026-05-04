import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { BadgeCheck, Loader2 } from 'lucide-react';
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
import { Switch } from '@/components/ui/switch';
import type { DesignationPayload, DesignationRow } from './designation-types';
import type { DepartmentRow } from './department-types';

const schema = z.object({
  name: z.string().min(1, 'Name is required').max(255),
  department_id: z.string().optional().default(''),
  active: z.union([z.literal('1'), z.literal('0')]).default('1'),
});

type Values = z.infer<typeof schema>;

interface Props {
  mode: 'create' | 'edit';
  designationId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function DesignationFormDialog({ mode, designationId, open, onOpenChange }: Props) {
  // Edit hydrates from the dedicated show endpoint so stale list data
  // doesn't override a fresh update elsewhere.
  const existing = useQuery({
    queryKey: ['hr-designations', 'show', designationId],
    queryFn: () =>
      api.get<DesignationRow>(`/api/hr/designations/${designationId}`),
    enabled: open && mode === 'edit' && designationId != null,
  });

  // Department picker options. Cached 5 min because the list is tiny and
  // changes rarely. Shared cache key with other consumers (department
  // filter on /hr/employees once that lands).
  const departments = useQuery({
    queryKey: ['hr-departments', 'lookup'],
    queryFn: () => api.get<DepartmentRow[]>('/api/hr/departments'),
    enabled: open,
    staleTime: 5 * 60 * 1000,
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
    defaultValues: { name: '', department_id: '', active: '1' },
  });

  useEffect(() => {
    if (!open) return;
    if (mode === 'create') {
      reset({ name: '', department_id: '', active: '1' });
      return;
    }
    const d = existing.data;
    if (!d) return;
    reset({
      name: d.name,
      department_id: d.department_id != null ? String(d.department_id) : '',
      active: d.active ? '1' : '0',
    });
  }, [open, mode, existing.data, reset]);

  const submit = useFormDialogMutation<DesignationRow, Values, Values>({
    mutationFn: (values) => {
      const body: DesignationPayload = {
        name: values.name,
        department_id: values.department_id
          ? Number(values.department_id)
          : null,
        active: values.active === '1',
      };
      if (mode === 'create') {
        return api.post<DesignationRow>('/api/hr/designations', body);
      }
      return api.patch<DesignationRow>(`/api/hr/designations/${designationId}`, body);
    },
    invalidateKeys: [['hr-designations']],
    successMessage: mode === 'create' ? 'Designation created' : 'Designation updated',
    errorFallback: 'Could not save designation',
    setError,
    onClose: () => onOpenChange(false),
  });

  const isLoading = mode === 'edit' && existing.isLoading;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !submit.isPending && onOpenChange(false)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={BadgeCheck}
          title={mode === 'create' ? 'Add designation' : 'Edit designation'}
          description="Role titles used for employees inside a department."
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
            <FormField
              label="Department"
              error={errors.department_id?.message}
              description={departments.isLoading ? 'Loading departments…' : undefined}
            >
              <Select
                {...register('department_id')}
                className="h-9"
                disabled={departments.isLoading}
              >
                <option value="">— None —</option>
                {(departments.data ?? [])
                  // Hide inactive departments from the picker unless one
                  // is already assigned (so we don't silently drop it on
                  // edit). The server's own filter keeps inactive out of
                  // index responses when the user lacks `hr_departments_manage`.
                  .filter((d) => d.active || String(d.id) === (existing.data?.department_id ?? ''))
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
              </Select>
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
            submitLabel={mode === 'create' ? 'Create designation' : 'Save changes'}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
