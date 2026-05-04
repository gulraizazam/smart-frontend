import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Building2 } from 'lucide-react';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import type { Region } from '@/components/regions/types';
import type { City } from './types';

interface Props {
  mode: 'create' | 'edit';
  cityId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const schema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(255),
  region_id: z.string().min(1, 'Region is required'),
  active: z.enum(['0', '1']),
  is_featured: z.enum(['0', '1']),
});

type Values = z.infer<typeof schema>;

const CREATE_DEFAULTS: Values = {
  name: '',
  region_id: '',
  active: '1',
  is_featured: '0',
};

export function CityFormDialog({ mode, cityId, open, onOpenChange }: Props) {
  const existing = useQuery({
    queryKey: ['cities', 'detail', cityId],
    queryFn: () => api.get<City>(`/api/cities/${cityId}`),
    enabled: open && mode === 'edit' && !!cityId,
  });

  // Hidden-select-backed inputs (Switch/Select) read their display from
  // `ref.current.value` once at render; RHF's `reset` updates the ref but
  // doesn't trigger a re-render. So instead of resetting after data load,
  // mount the form only once data is ready and key it on cityId — each
  // edit starts fresh with the right `defaultValues`.
  const ready = mode === 'create' || !!existing.data;

  return (
    <Dialog open={open} onOpenChange={(o) => onOpenChange(o)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={Building2}
          title={mode === 'create' ? 'Add city' : 'Edit city'}
          description="Cities belong to a region and group towns + locations."
        />

        {ready ? (
          <CityFormBody
            key={mode === 'edit' ? `edit-${cityId}` : 'create'}
            mode={mode}
            cityId={cityId}
            initial={
              mode === 'edit' && existing.data
                ? {
                    name: existing.data.name ?? '',
                    region_id: String(existing.data.region_id ?? ''),
                    active: existing.data.active ? '1' : '0',
                    is_featured: existing.data.is_featured ? '1' : '0',
                  }
                : CREATE_DEFAULTS
            }
            onClose={() => onOpenChange(false)}
          />
        ) : (
          <div className="px-5 py-4 space-y-3">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function CityFormBody({
  mode,
  cityId,
  initial,
  onClose,
}: {
  mode: 'create' | 'edit';
  cityId?: number;
  initial: Values;
  onClose: () => void;
}) {
  const regions = useQuery({
    queryKey: ['regions', 'dropdown'],
    queryFn: () => api.get<Region[]>('/api/regions/dropdown'),
  });

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isDirty },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: initial,
  });

  const mutation = useFormDialogMutation<City, Values, Values>({
    mutationFn: (v) => {
      const payload = {
        name: v.name,
        region_id: Number(v.region_id),
        active: Number(v.active) as 0 | 1,
        is_featured: Number(v.is_featured) as 0 | 1,
      };
      return mode === 'create'
        ? api.post<City>('/api/cities/create', payload)
        : api.patch<City>(`/api/cities/${cityId}`, payload);
    },
    invalidateKeys: [['cities']],
    successMessage: mode === 'create' ? 'City created.' : 'City updated.',
    errorFallback: 'Could not save city',
    setError,
    onClose,
  });

  return (
    <>
      <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="px-5 py-4 space-y-3">
        <FormField label="Name" error={errors.name?.message} required>
          <Input {...register('name')} placeholder="e.g. London, Dubai" />
        </FormField>
        <FormField label="Region" error={errors.region_id?.message} required>
          <Select
            {...register('region_id')}
            defaultValue={initial.region_id}
            disabled={regions.isLoading}
          >
            <option value="">Select a region…</option>
            {(regions.data ?? []).map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Featured" error={errors.is_featured?.message}>
          <Switch
            defaultValue={initial.is_featured}
            {...register('is_featured')}
            onLabel="Featured"
            offLabel="Not featured"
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
