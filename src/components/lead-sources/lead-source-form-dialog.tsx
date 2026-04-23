import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, Megaphone } from 'lucide-react';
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
  const qc = useQueryClient();

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: initial,
  });

  const mutation = useMutation({
    mutationFn: (v: Values) => {
      const payload = { name: v.name, active: Number(v.active) as 0 | 1 };
      return mode === 'create'
        ? api.post<LeadSource>('/api/lead_sources/create', payload)
        : api.patch<LeadSource>(`/api/lead_sources/${sourceId}`, payload);
    },
    onSuccess: () => {
      toast.success(mode === 'create' ? 'Lead source created.' : 'Lead source updated.');
      qc.invalidateQueries({ queryKey: ['lead-sources'] });
      onClose();
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        for (const [field, messages] of Object.entries(err.fieldErrors)) {
          if (field in schema.shape) {
            setError(field as keyof Values, { message: messages[0] });
            return;
          }
        }
      }
      toast.error((err as ApiError).message || 'Could not save lead source');
    },
  });

  return (
    <>
      <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="px-5 py-4 space-y-3">
        <Field label="Name" error={errors.name?.message} required>
          <Input
            autoFocus
            {...register('name')}
            placeholder="e.g. Google Ads, Referral, Walk-in"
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
