import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Building2, Loader2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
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
  const qc = useQueryClient();

  const regions = useQuery({
    queryKey: ['regions', 'dropdown'],
    queryFn: () => api.get<Region[]>('/api/regions/dropdown'),
  });

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: initial,
  });

  const mutation = useMutation({
    mutationFn: (v: Values) => {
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
    onSuccess: () => {
      toast.success(mode === 'create' ? 'City created.' : 'City updated.');
      qc.invalidateQueries({ queryKey: ['cities'] });
      onClose();
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not save city'),
  });

  return (
    <>
      <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="px-5 py-4 space-y-3">
        <Field label="Name" error={errors.name?.message} required>
          <Input {...register('name')} placeholder="e.g. London, Dubai" />
        </Field>
        <Field label="Region" error={errors.region_id?.message} required>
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
        </Field>
        <Field label="Featured" error={errors.is_featured?.message}>
          <Switch
            defaultValue={initial.is_featured}
            {...register('is_featured')}
            onLabel="Featured"
            offLabel="Not featured"
          />
        </Field>
        <Field label="Status" error={errors.active?.message}>
          <Switch defaultValue={initial.active} {...register('active')} />
        </Field>
      </form>

      <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={onClose}
          disabled={mutation.isPending}
        >
          Cancel
        </Button>
        <Button
          size="sm"
          onClick={handleSubmit((v) => mutation.mutate(v))}
          disabled={mutation.isPending}
        >
          {mutation.isPending && <Loader2 className="size-4 animate-spin" />}
          {mode === 'create' ? 'Create' : 'Save changes'}
        </Button>
      </DialogFooter>
    </>
  );
}

function Field({
  label,
  error,
  required,
  children,
}: {
  label: string;
  error?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <Label className="mb-1 block text-[11.5px] font-medium text-fg-muted">
        {label}
        {required && <span className="ml-0.5 text-danger">*</span>}
      </Label>
      {children}
      {error && <div className="mt-1 text-[11px] text-danger">{error}</div>}
    </div>
  );
}
