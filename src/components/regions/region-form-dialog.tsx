import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { MapPin } from 'lucide-react';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import type { Region } from './types';

interface Props {
  mode: 'create' | 'edit';
  regionId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const schema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(255),
  active: z.enum(['0', '1']),
});

type Values = z.infer<typeof schema>;

export function RegionFormDialog({ mode, regionId, open, onOpenChange }: Props) {
  const existing = useQuery({
    queryKey: ['regions', 'detail', regionId],
    queryFn: () => api.get<Region>(`/api/regions/${regionId}`),
    enabled: open && mode === 'edit' && !!regionId,
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', active: '1' },
  });

  useEffect(() => {
    if (mode !== 'edit' || !existing.data) return;
    reset({
      name: existing.data.name ?? '',
      active: existing.data.active ? '1' : '0',
    });
  }, [mode, existing.data, reset]);

  useEffect(() => {
    if (!open) reset();
  }, [open, reset]);

  const mutation = useFormDialogMutation<Region, Values, Values>({
    mutationFn: (v) => {
      const payload = { name: v.name, active: Number(v.active) as 0 | 1 };
      return mode === 'create'
        ? api.post<Region>('/api/regions', payload)
        : api.patch<Region>(`/api/regions/${regionId}`, payload);
    },
    invalidateKeys: [['regions']],
    successMessage: mode === 'create' ? 'Region created.' : 'Region updated.',
    errorFallback: 'Could not save region',
    setError,
    onClose: () => onOpenChange(false),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={MapPin}
          title={mode === 'create' ? 'Add region' : 'Edit region'}
          description="Regions group cities + locations for reporting."
        />

        <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="px-5 py-4 space-y-3">
          {mode === 'edit' && existing.isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          ) : (
            <>
              <FormField label="Name" error={errors.name?.message} required>
                <Input {...register('name')} placeholder="e.g. North America, APAC" />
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
