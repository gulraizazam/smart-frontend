import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, Users } from 'lucide-react';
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
    formState: { errors, isDirty },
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

  const mutation = useFormDialogMutation<unknown, Values, Values>({
    mutationFn: (values) => {
      const body: UserTypePayload = { name: values.name, type: values.type };
      return mode === 'create'
        ? api.post('/api/user_types', body)
        : api.put(`/api/user_types/${userTypeId}`, body);
    },
    invalidateKeys: [['user-types']],
    successMessage: mode === 'create' ? 'User type created' : 'User type updated',
    errorFallback: mode === 'create' ? 'Could not create user type' : 'Could not update user type',
    setError,
    fields: ['name', 'type'],
    onClose: () => onOpenChange(false),
  });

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
          <>
            <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="px-5 py-4 space-y-3" noValidate>
              <FormField label="Name" required error={errors.name?.message}>
                <Input {...register('name')} autoComplete="off" className="h-9" />
              </FormField>
              <FormField label="Type" required error={errors.type?.message}>
                <Select {...register('type')} className="h-9">
                  <option value="">Select a type…</option>
                  {typeOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </FormField>
            </form>
            <FormDialogFooter
              mode={mode}
              isSubmitting={mutation.isPending}
              isDirty={isDirty}
              onCancel={() => onOpenChange(false)}
              onSubmit={handleSubmit((v) => mutation.mutate(v))}
              submitLabel={mode === 'create' ? 'Create user type' : 'Save changes'}
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
