import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { BadgeCheck, Loader2 } from 'lucide-react';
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
  const qc = useQueryClient();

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
    formState: { errors, isSubmitting },
  } = useForm<Values>({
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

  const submit = useMutation({
    mutationFn: (values: Values) => {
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
    onSuccess: () => {
      toast.success(
        mode === 'create' ? 'Designation created' : 'Designation updated',
      );
      qc.invalidateQueries({ queryKey: ['hr-designations'] });
      onOpenChange(false);
    },
    onError: (err) =>
      toast.error((err as Error).message || 'Could not save designation'),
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
          <form onSubmit={handleSubmit(onSubmit)} className="px-5 py-4 space-y-3" noValidate>
            <Field label="Name" required error={errors.name?.message}>
              <Input {...register('name')} autoComplete="off" className="h-9" />
            </Field>
            <Field
              label="Department"
              error={errors.department_id?.message}
              hint={departments.isLoading ? 'Loading departments…' : undefined}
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
            </Field>
            <Field label="Status" error={errors.active?.message}>
              <Switch {...register('active')} />
            </Field>
            <DialogFooter className="-mx-5 -mb-4 mt-4 border-t border-hairline bg-surface/30 px-5 py-3">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => onOpenChange(false)}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isSubmitting}>
                {isSubmitting && <Loader2 className="size-4 animate-spin" />}
                {mode === 'create' ? 'Create designation' : 'Save changes'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  required,
  error,
  hint,
  children,
  className,
}: {
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('space-y-1', className)}>
      <Label className="flex items-center gap-1 text-[11.5px]">
        {label}
        {required && (
          <span className="text-danger" aria-hidden>
            *
          </span>
        )}
      </Label>
      {children}
      {error ? (
        <p role="alert" className="text-[11px] text-danger">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[11px] text-fg-subtle">{hint}</p>
      ) : null}
    </div>
  );
}
