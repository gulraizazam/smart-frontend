import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, Map } from 'lucide-react';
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
import type { CityDropdownItem } from '@/components/cities/types';
import type { Town } from './types';

interface Props {
  mode: 'create' | 'edit';
  townId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const schema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(255),
  city_id: z.string().min(1, 'City is required'),
  active: z.enum(['0', '1']),
});

type Values = z.infer<typeof schema>;

const CREATE_DEFAULTS: Values = {
  name: '',
  city_id: '',
  active: '1',
};

export function TownFormDialog({ mode, townId, open, onOpenChange }: Props) {
  const existing = useQuery({
    queryKey: ['towns', 'detail', townId],
    queryFn: () => api.get<Town>(`/api/towns/${townId}`),
    enabled: open && mode === 'edit' && !!townId,
  });

  const ready = mode === 'create' || !!existing.data;

  return (
    <Dialog open={open} onOpenChange={(o) => onOpenChange(o)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={Map}
          title={mode === 'create' ? 'Add town' : 'Edit town'}
          description="Towns belong to a city and group locations."
        />

        {ready ? (
          <TownFormBody
            key={mode === 'edit' ? `edit-${townId}` : 'create'}
            mode={mode}
            townId={townId}
            initial={
              mode === 'edit' && existing.data
                ? {
                    name: existing.data.name ?? '',
                    city_id: String(existing.data.city_id ?? ''),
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
            <Skeleton className="h-9 w-full" />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function TownFormBody({
  mode,
  townId,
  initial,
  onClose,
}: {
  mode: 'create' | 'edit';
  townId?: number;
  initial: Values;
  onClose: () => void;
}) {
  const qc = useQueryClient();

  const cities = useQuery({
    queryKey: ['cities', 'dropdown'],
    queryFn: () => api.get<CityDropdownItem[]>('/api/cities/dropdown'),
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
        city_id: Number(v.city_id),
        active: Number(v.active) as 0 | 1,
      };
      return mode === 'create'
        ? api.post<Town>('/api/towns/create', payload)
        : api.patch<Town>(`/api/towns/${townId}`, payload);
    },
    onSuccess: () => {
      toast.success(mode === 'create' ? 'Town created.' : 'Town updated.');
      qc.invalidateQueries({ queryKey: ['towns'] });
      onClose();
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not save town'),
  });

  return (
    <>
      <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="px-5 py-4 space-y-3">
        <Field label="Name" error={errors.name?.message} required>
          <Input {...register('name')} placeholder="e.g. Camden, Marina" />
        </Field>
        <Field label="City" error={errors.city_id?.message} required>
          <Select
            {...register('city_id')}
            defaultValue={initial.city_id}
            disabled={cities.isLoading}
          >
            <option value="">Select a city…</option>
            {(cities.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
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
