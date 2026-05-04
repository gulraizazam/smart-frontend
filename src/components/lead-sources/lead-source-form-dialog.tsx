import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Megaphone } from 'lucide-react';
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
import type { LeadSource } from './types';

interface Props {
  mode: 'create' | 'edit';
  sourceId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const schema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(255),
  active: z.enum(['0', '1']),
});

type Values = z.infer<typeof schema>;

const CREATE_DEFAULTS: Values = { name: '', active: '1' };

export function LeadSourceFormDialog({ mode, sourceId, open, onOpenChange }: Props) {
  const existing = useQuery({
    queryKey: ['lead-sources', 'detail', sourceId],
    queryFn: () => api.get<LeadSource>(`/api/lead_sources/${sourceId}`),
    enabled: open && mode === 'edit' && !!sourceId,
  });

  const ready = mode === 'create' || !!existing.data;

  return (
    <Dialog open={open} onOpenChange={(o) => onOpenChange(o)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={Megaphone}
          title={mode === 'create' ? 'Add lead source' : 'Edit lead source'}
          description="Channels and campaigns that leads come in through."
        />

        {ready ? (
          <LeadSourceFormBody
            key={mode === 'edit' ? `edit-${sourceId}` : 'create'}
            mode={mode}
            sourceId={sourceId}
            initial={
              mode === 'edit' && existing.data
                ? {
                    name: existing.data.name ?? '',
                    active: existing.data.active ? '1' : '0',
                  }
                : CREATE_DEFAULTS
            }
            onClose={() => onOpenChange(false)}
          />
        ) : (
          <div className="px-5 py-4 space-y-3">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function LeadSourceFormBody({
  mode,
  sourceId,
  initial,
  onClose,
}: {
  mode: 'create' | 'edit';
  sourceId?: number;
  initial: Values;
  onClose: () => void;
}) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isDirty },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: initial,
  });

  const mutation = useFormDialogMutation<LeadSource, Values, Values>({
    mutationFn: (v) => {
      const payload = { name: v.name, active: Number(v.active) as 0 | 1 };
      return mode === 'create'
        ? api.post<LeadSource>('/api/lead_sources/create', payload)
        : api.patch<LeadSource>(`/api/lead_sources/${sourceId}`, payload);
    },
    invalidateKeys: [['lead-sources']],
    successMessage: mode === 'create' ? 'Lead source created.' : 'Lead source updated.',
    errorFallback: 'Could not save lead source',
    setError,
    onClose,
  });

  return (
    <>
      <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="px-5 py-4 space-y-3">
        <FormField label="Name" error={errors.name?.message} required>
          <Input
            autoFocus
            {...register('name')}
            placeholder="e.g. Google Ads, Referral, Walk-in"
          />
        </FormField>
        <FormField label="Status" error={errors.active?.message}>
          <Switch defaultValue={initial.active} {...register('active')} />
        </FormField>
      </form>

      <FormDialogFooter
        mode={mode}
        isSubmitting={mutation.isPending}
        isDirty={isDirty}
        onCancel={onClose}
        onSubmit={handleSubmit((v) => mutation.mutate(v))}
      />
    </>
  );
}
