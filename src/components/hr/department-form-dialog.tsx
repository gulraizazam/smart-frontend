import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Briefcase, Loader2 } from 'lucide-react';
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
  const qc = useQueryClient();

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
    formState: { errors, isSubmitting },
  } = useForm<Values>({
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

  const submit = useMutation({
    mutationFn: (values: Values) => {
      const body: DepartmentPayload = { name: values.name, active: values.active === '1' };
      if (mode === 'create') {
        return api.post<DepartmentRow>('/api/hr/departments', body);
      }
      return api.patch<DepartmentRow>(`/api/hr/departments/${departmentId}`, body);
    },
    onSuccess: () => {
      toast.success(mode === 'create' ? 'Department created' : 'Department updated');
      qc.invalidateQueries({ queryKey: ['hr-departments'] });
      // Department picker on the designation form reads this lookup too.
      qc.invalidateQueries({ queryKey: ['hr-departments', 'lookup'] });
      onOpenChange(false);
    },
    onError: (err) =>
      toast.error((err as Error).message || 'Could not save department'),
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
          icon={Briefcase}
          title={mode === 'create' ? 'Add department' : 'Edit department'}
          description="Top-level org unit used for employee grouping and reporting."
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
                {mode === 'create' ? 'Create department' : 'Save changes'}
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
        {required && (
          <span className="text-danger" aria-hidden>
            *
          </span>
        )}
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
