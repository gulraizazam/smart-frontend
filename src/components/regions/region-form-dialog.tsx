import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, MapPin } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
  const qc = useQueryClient();

  const existing = useQuery({
    queryKey: ['regions', 'detail', regionId],
    queryFn: () => api.get<Region>(`/api/regions/${regionId}`),
    enabled: open && mode === 'edit' && !!regionId,
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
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

  const mutation = useMutation({
    mutationFn: (v: Values) => {
      const payload = { name: v.name, active: Number(v.active) as 0 | 1 };
      return mode === 'create'
        ? api.post<Region>('/api/regions', payload)
        : api.patch<Region>(`/api/regions/${regionId}`, payload);
    },
    onSuccess: () => {
      toast.success(mode === 'create' ? 'Region created.' : 'Region updated.');
      qc.invalidateQueries({ queryKey: ['regions'] });
      onOpenChange(false);
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not save region'),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHeader className="bg-gradient-to-br from-accent-cyan/10 to-brand-blue/10 px-5 pt-5 pb-4 space-y-0">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-lg bg-accent-cyan text-white shadow-sm">
              <MapPin className="size-4" />
            </span>
            <div>
              <DialogTitle className="text-[15px]">
                {mode === 'create' ? 'Add region' : 'Edit region'}
              </DialogTitle>
              <p className="text-[11.5px] text-fg-subtle">
                Regions group cities + locations for reporting.
              </p>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="px-5 py-4 space-y-3">
          {mode === 'edit' && existing.isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          ) : (
            <>
              <Field label="Name" error={errors.name?.message} required>
                <Input {...register('name')} placeholder="e.g. North America, APAC" />
              </Field>
              <Field label="Status" error={errors.active?.message}>
                <Switch {...register('active')} />
              </Field>
            </>
          )}
        </form>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={mutation.isPending}
          >
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={handleSubmit((v) => mutation.mutate(v))}
            disabled={mutation.isPending || (mode === 'edit' && existing.isLoading)}
          >
            {mutation.isPending && <Loader2 className="size-4 animate-spin" />}
            {mode === 'create' ? 'Create' : 'Save changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
