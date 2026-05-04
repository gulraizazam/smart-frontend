import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import {
  Eye,
  EyeOff,
  Globe,
  Key,
  MessageSquare,
  Settings2,
  Sparkles,
  User,
  Wand2,
} from 'lucide-react';
import { api } from '@/lib/api';
import { toast } from '@/lib/toast';
import { useFormDialogMutation } from '@/lib/use-form-dialog-mutation';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHero,
} from '@/components/ui/dialog';
import { FormDialogFooter } from '@/components/ui/form-dialog-footer';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type {
  GlobalOperatorSetting,
  OperatorSetting,
  OperatorUpdatePayload,
} from './types';

interface Props {
  operatorId: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type Values = {
  operator_name: string;
  url: string;
  username: string;
  password: string;
  mask: string;
  string_1: string;
  string_2: string;
  test_mode: '0' | '1';
};

export function OperatorEditDialog({ operatorId, open, onOpenChange }: Props) {
  const [showPassword, setShowPassword] = useState(false);

  const detail = useQuery({
    queryKey: ['operator-settings', 'detail', operatorId],
    queryFn: () => api.get<OperatorSetting>(`/api/operator-settings/${operatorId}`),
    enabled: open && !!operatorId,
  });

  const templates = useQuery({
    queryKey: ['operator-settings', 'global'],
    queryFn: () => api.get<GlobalOperatorSetting[]>('/api/operator-settings/global'),
    enabled: open,
    staleTime: 10 * 60 * 1000,
  });

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    setError,
    watch,
    formState: { errors, isDirty },
  } = useForm<Values>({
    defaultValues: {
      operator_name: '',
      url: '',
      username: '',
      password: '',
      mask: '',
      string_1: '',
      string_2: '',
      test_mode: '0',
    },
  });

  useEffect(() => {
    if (!detail.data) return;
    reset({
      operator_name: detail.data.operator_name ?? '',
      url: detail.data.url ?? '',
      username: detail.data.username ?? '',
      password: '', // blank = keep existing
      mask: detail.data.mask ?? '',
      string_1: detail.data.string_1 ?? '',
      string_2: detail.data.string_2 ?? '',
      test_mode: detail.data.test_mode === 1 ? '1' : '0',
    });
  }, [detail.data, reset]);

  useEffect(() => {
    if (!open) {
      reset();
      setShowPassword(false);
    }
  }, [open, reset]);

  const mutation = useFormDialogMutation<OperatorSetting, Values, Values>({
    mutationFn: (v) => {
      const payload: OperatorUpdatePayload = {
        operator_name: v.operator_name || null,
        url: v.url || null,
        username: v.username || null,
        mask: v.mask || null,
        string_1: v.string_1 || null,
        string_2: v.string_2 || null,
        test_mode: v.test_mode === '1' ? 1 : 0,
      };
      // Only send password if the user actually typed one — blank = keep existing.
      if (v.password) payload.password = v.password;
      return api.patch<OperatorSetting>(`/api/operator-settings/${operatorId}`, payload);
    },
    invalidateKeys: [['operator-settings']],
    successMessage: 'Operator settings saved.',
    errorFallback: 'Could not save operator',
    setError,
    onClose: () => onOpenChange(false),
  });

  const applyTemplate = (tpl: GlobalOperatorSetting) => {
    // Pre-fill the form with the template. Password stays blank — credentials
    // are never copied because the API ships masked values only.
    setValue('operator_name', tpl.operator_name ?? '');
    setValue('url', tpl.url ?? '');
    setValue('username', tpl.username ?? '');
    setValue('mask', tpl.mask ?? '');
    setValue('string_1', tpl.string_1 ?? '');
    setValue('string_2', tpl.string_2 ?? '');
    setValue('test_mode', tpl.test_mode === 1 ? '1' : '0');
    toast.success(`Prefilled from "${tpl.operator_name ?? 'template'}"`);
  };

  const templateList = useMemo(() => templates.data ?? [], [templates.data]);
  const testMode = watch('test_mode');

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHero
          icon={Settings2}
          title={detail.data?.operator_name || 'Operator settings'}
          description="Leave password blank to keep the existing credentials."
        />

        <form
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
          className="max-h-[calc(100vh-220px)] overflow-y-auto px-5 py-4 space-y-4"
        >
          {templateList.length > 0 && (
            <div className="flex justify-end">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="secondary" size="sm">
                    <Wand2 className="size-3.5" /> Prefill
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  {templateList.map((tpl) => (
                    <DropdownMenuItem key={tpl.id} onSelect={() => applyTemplate(tpl)}>
                      {tpl.operator_name ?? `Template #${tpl.id}`}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
          {detail.isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          ) : (
            <>
              <section>
                <SectionHeader icon={Sparkles} title="Identity" />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <FormField label="Operator name" error={errors.operator_name?.message}>
                    <Input {...register('operator_name')} />
                  </FormField>
                  <FormField label="API URL" error={errors.url?.message}>
                    <IconInput icon={Globe} {...register('url')} placeholder="https://…" />
                  </FormField>
                </div>
              </section>

              <section>
                <SectionHeader icon={Key} title="Credentials" />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <FormField label="Username" error={errors.username?.message}>
                    <IconInput icon={User} {...register('username')} />
                  </FormField>
                  <FormField
                    label="Password"
                    error={errors.password?.message}
                    description="Leave blank to keep the existing password."
                  >
                    <div className="relative">
                      <Input
                        type={showPassword ? 'text' : 'password'}
                        placeholder={detail.data?.password === '********' ? '•••••••• (unchanged)' : ''}
                        {...register('password')}
                        className="pr-9"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex size-6 items-center justify-center rounded text-fg-subtle hover:bg-surface hover:text-fg"
                      >
                        {showPassword ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                      </button>
                    </div>
                  </FormField>
                </div>
              </section>

              <section>
                <SectionHeader icon={MessageSquare} title="Payload defaults" />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <FormField label="Mask / Sender ID" error={errors.mask?.message}>
                    <Input {...register('mask')} />
                  </FormField>
                  <FormField label="String 1" error={errors.string_1?.message}>
                    <Input {...register('string_1')} />
                  </FormField>
                  <FormField label="String 2" error={errors.string_2?.message} className="sm:col-span-2">
                    <Input {...register('string_2')} />
                  </FormField>
                </div>
              </section>

              <section>
                <SectionHeader icon={Sparkles} title="Mode" />
                <div className="grid grid-cols-2 gap-2">
                  <ModeChoice
                    value="1"
                    current={testMode}
                    tone="warning"
                    label="Test mode"
                    description="Sandbox — no real sends"
                    onSelect={() => setValue('test_mode', '1')}
                  />
                  <ModeChoice
                    value="0"
                    current={testMode}
                    tone="success"
                    label="Live"
                    description="Production — real traffic"
                    onSelect={() => setValue('test_mode', '0')}
                  />
                </div>
              </section>
            </>
          )}
        </form>

        <FormDialogFooter
          mode="edit"
          isSubmitting={mutation.isPending}
          isDirty={isDirty}
          submitDisabled={detail.isLoading}
          onCancel={() => onOpenChange(false)}
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
        />
      </DialogContent>
    </Dialog>
  );
}

function ModeChoice({
  value,
  current,
  label,
  description,
  tone,
  onSelect,
}: {
  value: '0' | '1';
  current: '0' | '1';
  label: string;
  description: string;
  tone: 'success' | 'warning';
  onSelect: () => void;
}) {
  const active = current === value;
  const toneRing = tone === 'success' ? 'ring-success/40 bg-success-soft' : 'ring-warning/40 bg-warning-soft';
  const toneDot = tone === 'success' ? 'bg-success' : 'bg-warning';
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        'flex items-start gap-2 rounded-lg px-3 py-2 text-left transition-all',
        active
          ? cn('ring-2 ring-inset', toneRing)
          : 'bg-elevated ring-1 ring-inset ring-hairline hover:bg-surface',
      )}
    >
      <span className={cn('mt-1 size-2 shrink-0 rounded-full', active ? toneDot : 'bg-fg-subtle')} />
      <span className="flex-1">
        <span className="block text-[12.5px] font-medium text-fg">{label}</span>
        <span className="block text-[11px] text-fg-subtle">{description}</span>
      </span>
    </button>
  );
}

function SectionHeader({
  icon: Icon,
  title,
}: {
  icon: typeof Settings2;
  title: string;
}) {
  return (
    <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
      <Icon className="size-3 text-fg-subtle" />
      {title}
    </div>
  );
}

const IconInput = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement> & { icon: typeof Globe }
>(({ icon: Icon, className, ...props }, ref) => (
  <div className="relative">
    <Icon className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
    <Input ref={ref} {...props} className={cn('pl-8', className)} />
  </div>
));
IconInput.displayName = 'IconInput';
