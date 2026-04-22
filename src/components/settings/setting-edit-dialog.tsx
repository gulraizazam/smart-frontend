import { useEffect, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Loader2, Settings2 } from 'lucide-react';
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
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import type { SettingEditResponse, SettingFieldType } from './types';

interface Props {
  settingId: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type Values = {
  name: string;
  data: string;
  min: string;
  max: string;
  pre: string;
  post: string;
};

export function SettingEditDialog({ settingId, open, onOpenChange }: Props) {
  const qc = useQueryClient();

  const edit = useQuery({
    queryKey: ['settings', 'edit', settingId],
    queryFn: () => api.get<SettingEditResponse>(`/api/settings/${settingId}/edit`),
    enabled: open && !!settingId,
  });

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    defaultValues: { name: '', data: '', min: '', max: '', pre: '', post: '' },
  });

  useEffect(() => {
    if (!edit.data) return;
    reset({
      name: edit.data.name ?? '',
      data: edit.data.data ?? '',
      min: edit.data.min != null ? String(edit.data.min) : '',
      max: edit.data.max != null ? String(edit.data.max) : '',
      pre: edit.data.pre != null ? String(edit.data.pre) : '',
      post: edit.data.post != null ? String(edit.data.post) : '',
    });
  }, [edit.data, reset]);

  useEffect(() => {
    if (!open) reset();
  }, [open, reset]);

  const fieldType: SettingFieldType = edit.data?.field_type ?? 'text';

  const selectOptions = useMemo(() => {
    const list = edit.data?.list;
    if (!list) return [] as Array<{ id: string; name: string }>;
    if (Array.isArray(list)) {
      return list.map((name, i) => ({ id: String(i), name: String(name) }));
    }
    return Object.entries(list).map(([id, name]) => ({ id: String(id), name: String(name) }));
  }, [edit.data]);

  const mutation = useMutation({
    mutationFn: (v: Values) => {
      const payload: Record<string, unknown> = { name: v.name };
      switch (fieldType) {
        case 'text':
          payload.data = v.data;
          break;
        case 'select':
          payload.data = v.data;
          break;
        case 'minmax': {
          const min = Number(v.min);
          const max = Number(v.max);
          if (!Number.isFinite(min) || !Number.isFinite(max)) {
            throw new Error('Min and Max must be numbers');
          }
          if (min > max) throw new Error('Min cannot be greater than Max');
          payload.min = min;
          payload.max = max;
          break;
        }
        case 'prepost': {
          const pre = Number(v.pre);
          const post = Number(v.post);
          if (!Number.isFinite(pre) || !Number.isFinite(post)) {
            throw new Error('Pre and Post must be numbers');
          }
          payload.pre = pre;
          payload.post = post;
          break;
        }
      }
      return api.put(`/api/settings/${settingId}`, payload);
    },
    onSuccess: () => {
      toast.success('Setting updated.');
      qc.invalidateQueries({ queryKey: ['settings'] });
      onOpenChange(false);
    },
    onError: (err) =>
      toast.error(err instanceof ApiError ? err.message : (err as Error).message || 'Could not update'),
  });

  // Live preview of what the user typed — the same formatter the list page uses,
  // mirrored on the frontend so saves feel instant.
  const watched = watch();
  const preview = useMemo(
    () => renderPreview(fieldType, watched, edit.data),
    [fieldType, watched, edit.data],
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-xl p-0 overflow-hidden">
        <DialogHeader className="bg-gradient-to-br from-accent-cyan/10 to-brand-blue/10 px-5 pt-5 pb-4 space-y-0">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-lg bg-accent-cyan text-white shadow-sm">
              <Settings2 className="size-4" />
            </span>
            <div>
              <DialogTitle className="text-[15px]">
                {edit.data?.name ?? 'Edit setting'}
              </DialogTitle>
              <p className="text-[11.5px] text-fg-subtle">
                {edit.data?.slug ? (
                  <code className="rounded bg-surface/60 px-1 py-0.5 font-mono text-[10.5px]">
                    {edit.data.slug}
                  </code>
                ) : (
                  'Configure this setting'
                )}
              </p>
            </div>
          </div>
        </DialogHeader>

        <form
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
          className="max-h-[calc(100vh-220px)] overflow-y-auto px-5 py-4 space-y-4"
        >
          {edit.isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          ) : (
            <>
              <Field label="Name" error={errors.name?.message} required>
                <Input {...register('name', { required: 'Name is required' })} />
              </Field>

              {fieldType === 'text' && (
                <Field label="Value" error={errors.data?.message}>
                  <Input {...register('data')} placeholder="Enter value…" />
                </Field>
              )}

              {fieldType === 'select' && (
                <Field label="Value" error={errors.data?.message}>
                  <Select {...register('data')}>
                    <option value="">Select…</option>
                    {selectOptions.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}

              {fieldType === 'minmax' && (
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Min" error={errors.min?.message} required>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      {...register('min', { required: 'Min is required' })}
                    />
                  </Field>
                  <Field label="Max" error={errors.max?.message} required>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      {...register('max', { required: 'Max is required' })}
                    />
                  </Field>
                </div>
              )}

              {fieldType === 'prepost' && (
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Pre days" error={errors.pre?.message} required>
                    <Input
                      type="number"
                      step="1"
                      min="0"
                      {...register('pre', { required: 'Pre days is required' })}
                    />
                  </Field>
                  <Field label="Post days" error={errors.post?.message} required>
                    <Input
                      type="number"
                      step="1"
                      min="0"
                      {...register('post', { required: 'Post days is required' })}
                    />
                  </Field>
                </div>
              )}

              {preview && (
                <div className="rounded-lg bg-surface/60 px-3 py-2 ring-1 ring-inset ring-hairline">
                  <div className="text-[10.5px] uppercase tracking-wide text-fg-subtle">
                    Preview
                  </div>
                  <div className="mt-0.5 text-[13px] font-medium text-fg">{preview}</div>
                </div>
              )}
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
            disabled={mutation.isPending || edit.isLoading || isSubmitting}
          >
            {mutation.isPending && <Loader2 className="size-4 animate-spin" />}
            Save changes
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

function renderPreview(
  fieldType: SettingFieldType,
  v: Values,
  meta: SettingEditResponse | undefined,
): string {
  if (!meta) return '';
  switch (fieldType) {
    case 'minmax':
      if (!v.min && !v.max) return '';
      return meta.slug === 'sys-discounts'
        ? `Min: ${v.min || 0}%, Max: ${v.max || 0}%`
        : `Min: ${v.min || 0}, Max: ${v.max || 0}`;
    case 'prepost':
      if (!v.pre && !v.post) return '';
      return `Pre Days: ${v.pre || 0}, Post Days: ${v.post || 0}`;
    case 'select': {
      if (!v.data) return '';
      const list = meta.list;
      if (Array.isArray(list)) return list[Number(v.data)] ?? v.data;
      if (list && typeof list === 'object') return list[v.data] ?? v.data;
      return v.data;
    }
    case 'text':
    default:
      return v.data;
  }
}
