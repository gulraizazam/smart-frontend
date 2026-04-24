import { useEffect, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, Users } from 'lucide-react';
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
import {
  normalizeUserTypeOptions,
  type UserTypeOptions,
  type UserTypePayload,
  type UserTypeRow,
} from './types';

/**
 * Create / edit a user type.
 *
 *   POST /api/user_types         { name, type }
 *   PUT  /api/user_types/{id}    { name, type }
 *
 * `type` comes from a fixed config lookup (application user / patient /
 * practitioner). We fetch it from /create or /edit so new types added
 * server-side flow through without a client release.
 */

const schema = z.object({
  name: z.string().min(1, 'Name is required').max(255),
  type: z.string().min(1, 'Type is required').max(100),
});

type Values = z.infer<typeof schema>;

interface UserTypeFormDialogProps {
  mode: 'create' | 'edit';
  userTypeId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function UserTypeFormDialog({
  mode,
  userTypeId,
  open,
  onOpenChange,
}: UserTypeFormDialogProps) {
  const qc = useQueryClient();

  const lookup = useQuery({
    queryKey: ['user-types', 'form-lookup', mode, userTypeId ?? 'new'],
    queryFn: () =>
      mode === 'create'
        ? api.get<{ types: UserTypeOptions }>('/api/user_types/create')
        : api.get<{ usertype: UserTypeRow; types: UserTypeOptions }>(
            `/api/user_types/${userTypeId}/edit`,
          ),
    enabled: open && (mode === 'create' || userTypeId != null),
    staleTime: 60_000,
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', type: '' },
  });

  useEffect(() => {
    if (!open) return;
    if (mode === 'create') {
      reset({ name: '', type: '' });
      return;
    }
    const record = (lookup.data as { usertype?: UserTypeRow } | undefined)?.usertype;
    if (!record) return;
    reset({ name: record.name ?? '', type: record.type ?? '' });
  }, [open, mode, lookup.data, reset]);

  // `/create` returns full UserType *records* under `types`; `/edit` returns
  // the config `{key:label}` map. normalizeUserTypeOptions papers over the
  // difference and falls back to the fixed enum so the picker always works.
  const typeOptions = useMemo(
    () => normalizeUserTypeOptions((lookup.data as { types?: UserTypeOptions } | undefined)?.types),
    [lookup.data],
  );

  const submit = useMutation({
    mutationFn: (values: Values) => {
      const body: UserTypePayload = { name: values.name, type: values.type };
      return mode === 'create'
        ? api.post('/api/user_types', body)
        : api.put(`/api/user_types/${userTypeId}`, body);
    },
    onSuccess: () => {
      toast.success(mode === 'create' ? 'User type created' : 'User type updated');
      qc.invalidateQueries({ queryKey: ['user-types', 'datatable'] });
      if (mode === 'edit' && userTypeId != null) {
        qc.invalidateQueries({ queryKey: ['user-types', 'form-lookup', 'edit', userTypeId] });
      }
      onOpenChange(false);
    },
    onError: (err) => {
      toast.error(
        (err as Error).message ||
          (mode === 'create' ? 'Could not create user type' : 'Could not update user type'),
      );
    },
  });

  const onSubmit = async (values: Values) => {
    try {
      await submit.mutateAsync(values);
    } catch (err) {
      if (err instanceof ApiError) {
        for (const [field, messages] of Object.entries(err.fieldErrors)) {
          if (field === 'name' || field === 'type') {
            setError(field as keyof Values, { message: messages[0] });
          }
        }
      }
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={Users}
          title={mode === 'create' ? 'Add a user type' : 'Edit user type'}
          description="Classification bucket used when onboarding users."
        />

        {lookup.isLoading ? (
          <div className="flex items-center justify-center px-5 py-10 text-fg-muted text-[13px]">
            <Loader2 className="size-4 animate-spin mr-2" /> Loading…
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="px-5 py-4 space-y-3" noValidate>
            <Field label="Name" required error={errors.name?.message}>
              <Input {...register('name')} autoComplete="off" className="h-9" />
            </Field>
            <Field label="Type" required error={errors.type?.message}>
              <Select {...register('type')} className="h-9">
                <option value="">Select a type…</option>
                {typeOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
            <DialogFooter className="-mx-5 -mb-4 mt-4 border-t border-hairline bg-surface/30 px-5 py-3">
              <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isSubmitting}>
                {isSubmitting && <Loader2 className="size-4 animate-spin" />}
                {mode === 'create' ? 'Create user type' : 'Save changes'}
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
