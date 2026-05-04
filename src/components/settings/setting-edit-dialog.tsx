import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Settings2 } from 'lucide-react';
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
    setError,
    formState: { errors, isDirty },
  } = useForm<Values>({
    defaultValues: { name: '', data: '', min: '', max: '', pre: '', post: '' },
  });

  useEffect(() => {
    if (!edit.data) return;

    // Normalize a stored select value that isn't present in the dropdown's
    // option list back to '' so the placeholder ("Select…") renders and
    // the operator is forced to make a real choice. Without this, the
    // native <select> shows the FIRST option visually while the form
    // state still holds the stale value — operators would think the
    // setting was already correct, close the dialog, and the wrong
    // value would silently persist (we hit this with sys-tax-treatment
    // storing '1' while the valid IDs are '2'/'3').
    const list = edit.data.list;
    let dataValue: string = String(edit.data.data ?? '');
    if (edit.data.field_type === 'select' && list && dataValue !== '') {
      const validIds = Array.isArray(list)
        ? list.map((_, i) => String(i))
        : Object.keys(list).map(String);
      if (!validIds.includes(dataValue)) dataValue = '';
    }

    reset({
      name: edit.data.name ?? '',
      data: dataValue,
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

  const mutation = useFormDialogMutation<unknown, Values, Values>({
    mutationFn: (v) => {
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
    invalidateKeys: [['settings']],
    successMessage: 'Setting updated.',
    errorFallback: 'Could not update',
    setError,
    onClose: () => onOpenChange(false),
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
        <DialogHero
          icon={Settings2}
          title={edit.data?.name ?? 'Edit setting'}
          description={edit.data?.slug ? (
            <code className="rounded bg-surface/60 px-1 py-0.5 font-mono text-[10.5px]">
              {edit.data.slug}
            </code>
          ) : (
            'Configure this setting'
          )}
        />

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
              <FormField label="Name" error={errors.name?.message} required>
                <Input {...register('name', { required: 'Name is required' })} />
              </FormField>

              {fieldType === 'text' && (
                <FormField label="Value" error={errors.data?.message}>
                  <Input {...register('data')} placeholder="Enter value…" />
                </FormField>
              )}

              {fieldType === 'select' && (
                <FormField label="Value" error={errors.data?.message}>
                  {/* `value` is passed explicitly so the custom Select renders
                      controlled and re-syncs whenever RHF's reset() updates
                      the underlying field — its uncontrolled path only
                      re-renders on user interaction, not on programmatic
                      ref mutations. */}
                  <Select {...register('data')} value={watched.data ?? ''}>
                    <option value="">Select…</option>
                    {selectOptions.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </Select>
                </FormField>
              )}

              {fieldType === 'minmax' && (
                <div className="grid grid-cols-2 gap-3">
                  <FormField label="Min" error={errors.min?.message} required>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      {...register('min', { required: 'Min is required' })}
                    />
                  </FormField>
                  <FormField label="Max" error={errors.max?.message} required>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      {...register('max', { required: 'Max is required' })}
                    />
                  </FormField>
                </div>
              )}

              {fieldType === 'prepost' && (
                <div className="grid grid-cols-2 gap-3">
                  <FormField label="Pre days" error={errors.pre?.message} required>
                    <Input
                      type="number"
                      step="1"
                      min="0"
                      {...register('pre', { required: 'Pre days is required' })}
                    />
                  </FormField>
                  <FormField label="Post days" error={errors.post?.message} required>
                    <Input
                      type="number"
                      step="1"
                      min="0"
                      {...register('post', { required: 'Post days is required' })}
                    />
                  </FormField>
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

        <FormDialogFooter
          mode="edit"
          isSubmitting={mutation.isPending}
          isDirty={isDirty}
          submitDisabled={edit.isLoading}
          onCancel={() => onOpenChange(false)}
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
        />
      </DialogContent>
    </Dialog>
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
