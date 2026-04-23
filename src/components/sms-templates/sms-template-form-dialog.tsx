import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, MessageSquare } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/badge';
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
import type { SMSTemplate } from './types';

interface Props {
  mode: 'create' | 'edit';
  templateId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// Approximate SMS segment math (GSM-7, 160 chars per segment). Templates
// with variables produce a range once expanded, but the raw source is a
// useful guide — we show the resolved segment count when nothing is
// interpolated yet.
const SMS_SEGMENT_LIMIT = 160;
const CONTENT_MAX = 5000;

const schema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(255),
  content: z.string().trim().min(1, 'Content is required').max(CONTENT_MAX),
  active: z.enum(['0', '1']),
});

type Values = z.infer<typeof schema>;

const CREATE_DEFAULTS: Values = {
  name: '',
  content: '',
  active: '1',
};

export function SMSTemplateFormDialog({ mode, templateId, open, onOpenChange }: Props) {
  const existing = useQuery({
    queryKey: ['sms-templates', 'detail', templateId],
    queryFn: () => api.get<SMSTemplate>(`/api/sms_templates/${templateId}`),
    enabled: open && mode === 'edit' && !!templateId,
    refetchOnMount: 'always',
    staleTime: 0,
    gcTime: 0,
  });

  const ready = mode === 'create' || (!!existing.data && !existing.isFetching);

  return (
    <Dialog open={open} onOpenChange={(o) => onOpenChange(o)}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHero
          icon={MessageSquare}
          title={mode === 'create' ? 'Add SMS template' : 'Edit SMS template'}
          description="Reusable message bodies with placeholder variables like ##patient_name##."
        />
        {ready ? (
          <SMSTemplateFormBody
            key={mode === 'edit' ? `edit-${templateId}` : 'create'}
            mode={mode}
            templateId={templateId}
            initial={
              mode === 'edit' && existing.data
                ? {
                    name: existing.data.name ?? '',
                    content: existing.data.content ?? '',
                    active: existing.data.active ? '1' : '0',
                  }
                : CREATE_DEFAULTS
            }
            variables={existing.data?.variables}
            slug={existing.data?.slug ?? 'custom'}
            onClose={() => onOpenChange(false)}
          />
        ) : (
          <div className="px-5 py-4 space-y-3">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function SMSTemplateFormBody({
  mode,
  templateId,
  initial,
  variables,
  slug,
  onClose,
}: {
  mode: 'create' | 'edit';
  templateId?: number;
  initial: Values;
  variables?: SMSTemplate['variables'];
  slug?: string | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const contentRef = useRef<HTMLTextAreaElement>(null);
  const [content, setContent] = useState(initial.content);

  const {
    register,
    handleSubmit,
    setValue,
    setError,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: initial,
  });

  const mutation = useMutation({
    mutationFn: (v: Values) => {
      const payload = {
        name: v.name,
        content: v.content,
        active: Number(v.active) as 0 | 1,
      };
      return mode === 'create'
        ? api.post<SMSTemplate>('/api/sms_templates/create', payload)
        : api.patch<SMSTemplate>(`/api/sms_templates/${templateId}`, payload);
    },
    onSuccess: () => {
      toast.success(mode === 'create' ? 'Template created.' : 'Template updated.');
      qc.invalidateQueries({ queryKey: ['sms-templates'] });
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
      toast.error((err as ApiError).message || 'Could not save template');
    },
  });

  // Insert a token at the textarea's current cursor position. Falls back
  // to appending when the ref isn't available yet.
  const insertToken = (token: string) => {
    const el = contentRef.current;
    if (!el) {
      const next = content + token;
      setContent(next);
      setValue('content', next, { shouldDirty: true, shouldValidate: true });
      return;
    }
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? content.length;
    const next = content.slice(0, start) + token + content.slice(end);
    setContent(next);
    setValue('content', next, { shouldDirty: true, shouldValidate: true });
    // Return focus + move the caret to after the inserted token.
    requestAnimationFrame(() => {
      el.focus();
      const caret = start + token.length;
      el.setSelectionRange(caret, caret);
    });
  };

  const groups = useMemo(
    () => (variables ? Object.entries(variables) : []),
    [variables],
  );

  const charCount = content.length;
  const segments = Math.max(1, Math.ceil(charCount / SMS_SEGMENT_LIMIT));

  return (
    <>
      <form
        onSubmit={handleSubmit((v) => mutation.mutate(v))}
        className="px-5 py-4 space-y-3 max-h-[70vh] overflow-y-auto"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[2fr,1fr]">
          <Field label="Name" error={errors.name?.message} required>
            <Input autoFocus {...register('name')} placeholder="e.g. Appointment reminder" />
          </Field>
          {mode === 'edit' && slug && (
            <Field label="Slug">
              <div className="flex h-9 items-center rounded-lg bg-surface px-3 text-[12.5px] text-fg-muted ring-1 ring-inset ring-hairline">
                <code className="truncate">{slug}</code>
              </div>
            </Field>
          )}
        </div>

        <div>
          <div className="mb-1 flex items-baseline justify-between">
            <Label className="block text-[11.5px] font-medium text-fg-muted">
              Content <span className="ml-0.5 text-danger">*</span>
            </Label>
            <span className="text-[11px] text-fg-subtle nums-tabular">
              {charCount.toLocaleString()} / {CONTENT_MAX.toLocaleString()}
              {' · '}
              {segments} segment{segments === 1 ? '' : 's'}
            </span>
          </div>
          <textarea
            {...register('content', {
              onChange: (e) => setContent(e.target.value),
            })}
            ref={(el) => {
              register('content').ref(el);
              contentRef.current = el;
            }}
            rows={6}
            maxLength={CONTENT_MAX}
            placeholder="Hi ##patient_name##, your appointment on ##appointment_date## is confirmed."
            className="block w-full rounded-lg bg-elevated px-3 py-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          />
          {errors.content && (
            <div className="mt-1 text-[11px] text-danger">{errors.content.message}</div>
          )}
        </div>

        {groups.length > 0 && (
          <div className="rounded-lg bg-surface/50 px-3 py-2.5 ring-1 ring-inset ring-hairline">
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
              Available variables — click to insert
            </div>
            <div className="space-y-2">
              {groups.map(([group, tokens]) => (
                <div key={group}>
                  <div className="mb-1 text-[11.5px] font-medium text-fg-muted">
                    {group}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {Object.entries(tokens).map(([token, label]) => (
                      <button
                        key={token}
                        type="button"
                        onClick={() => insertToken(token)}
                        title={`Insert ${token}`}
                        className={cn(
                          'inline-flex items-center gap-1 rounded-md bg-elevated px-2 py-0.5 text-[11.5px] ring-1 ring-inset ring-hairline transition-colors',
                          'hover:bg-accent-cyan/10 hover:ring-accent-cyan/30 hover:text-fg',
                        )}
                      >
                        <code className="text-[11px] text-accent-cyan">{token}</code>
                        <span className="text-fg-subtle">·</span>
                        <span className="text-fg-muted">{label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {mode === 'create' && (
          <div className="rounded-md bg-surface/60 px-3 py-2 text-[11.5px] text-fg-muted ring-1 ring-inset ring-hairline">
            New templates are saved with slug{' '}
            <Badge variant="neutral" className="font-mono text-[10.5px]">custom</Badge>
            . System templates (e.g. appointment confirmation) are managed by
            the platform and can't be created from here.
          </div>
        )}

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
