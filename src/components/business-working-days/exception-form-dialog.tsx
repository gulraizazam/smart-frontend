import React, { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Calendar, CalendarCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { useFormDialogMutation } from '@/lib/use-form-dialog-mutation';
import { cn } from '@/lib/cn';
import {
  Dialog,
  DialogContent,
  DialogHero,
} from '@/components/ui/dialog';
import { FormDialogFooter } from '@/components/ui/form-dialog-footer';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import type { WorkingDayException } from './types';

interface Props {
  mode: 'create' | 'edit';
  exception?: WorkingDayException;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const schema = z.object({
  exception_date: z.string().min(1, 'Date is required'),
  is_working: z.enum(['working', 'closed']),
  title: z.string().max(255).optional().or(z.literal('')),
});

type Values = z.infer<typeof schema>;

export function ExceptionFormDialog({ mode, exception, open, onOpenChange }: Props) {
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      exception_date: '',
      is_working: 'closed',
      title: '',
    },
  });

  useEffect(() => {
    if (!open) return;
    if (mode === 'edit' && exception) {
      reset({
        exception_date: exception.exception_date,
        is_working: exception.is_working ? 'working' : 'closed',
        title: exception.title ?? '',
      });
    } else {
      reset();
    }
  }, [open, mode, exception, reset]);

  const mutation = useFormDialogMutation<unknown, Values, Values>({
    mutationFn: (v) => {
      const payload = {
        exception_date: v.exception_date,
        is_working: v.is_working === 'working',
        ...(v.title ? { title: v.title } : {}),
      };
      if (mode === 'create') {
        // Backend uses `updateOrCreate` so POST is idempotent per date.
        return api.post('/api/business-working-days/exceptions', payload);
      }
      return api.patch(
        `/api/business-working-days/exceptions/${exception!.id}`,
        payload,
      );
    },
    invalidateKeys: [['business-working-days']],
    successMessage: mode === 'create' ? 'Exception saved.' : 'Exception updated.',
    errorFallback: 'Could not save exception',
    setError,
    onClose: () => onOpenChange(false),
  });

  const isWorking = watch('is_working');

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <DialogHero
          icon={CalendarCheck}
          title={mode === 'create' ? 'Add exception' : 'Edit exception'}
          description="Override the weekly pattern on a specific date."
        />

        <form
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
          className="px-5 py-4 space-y-3"
        >
          <FormField
            label="Date"
            error={errors.exception_date?.message}
            required
            description={
              mode === 'edit'
                ? 'Date is fixed for existing exceptions — delete and re-add to change.'
                : undefined
            }
          >
            <IconInput
              icon={Calendar}
              type="date"
              {...register('exception_date')}
              disabled={mode === 'edit'}
            />
          </FormField>

          <FormField label="Kind" required>
            <div className="grid grid-cols-2 gap-2">
              <KindChoice
                value="working"
                current={isWorking}
                tone="success"
                label="Working"
                description="Open on this date"
                onSelect={() => setValue('is_working', 'working')}
              />
              <KindChoice
                value="closed"
                current={isWorking}
                tone="danger"
                label="Closed"
                description="Closed on this date"
                onSelect={() => setValue('is_working', 'closed')}
              />
            </div>
          </FormField>

          <FormField label="Title" error={errors.title?.message}>
            <Input
              placeholder="e.g. Public holiday, Training day"
              {...register('title')}
            />
          </FormField>
        </form>

        <FormDialogFooter
          isSubmitting={mutation.isPending}
          isDirty={isDirty}
          onCancel={() => onOpenChange(false)}
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
          submitLabel={mode === 'create' ? 'Save exception' : 'Save changes'}
        />
      </DialogContent>
    </Dialog>
  );
}

function KindChoice({
  value,
  current,
  label,
  description,
  tone,
  onSelect,
}: {
  value: 'working' | 'closed';
  current: 'working' | 'closed';
  label: string;
  description: string;
  tone: 'success' | 'danger';
  onSelect: () => void;
}) {
  const active = current === value;
  const toneRing = tone === 'success' ? 'ring-success/40 bg-success-soft' : 'ring-danger/40 bg-danger-soft';
  const toneDot = tone === 'success' ? 'bg-success' : 'bg-danger';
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
      <span
        className={cn(
          'mt-1 size-2 shrink-0 rounded-full',
          active ? toneDot : 'bg-fg-subtle',
        )}
      />
      <span className="flex-1">
        <span className="block text-[12.5px] font-medium text-fg">{label}</span>
        <span className="block text-[11px] text-fg-subtle">{description}</span>
      </span>
    </button>
  );
}

const IconInput = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement> & { icon: typeof Calendar }
>(({ icon: Icon, className, ...props }, ref) => (
  <div className="relative">
    <input
      ref={ref}
      {...props}
      className={cn(
        'no-native-picker-icon flex h-10 w-full rounded-lg bg-elevated pl-3 pr-8 py-2 text-sm text-fg ring-1 ring-inset ring-hairline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue disabled:cursor-not-allowed disabled:opacity-60',
        className,
      )}
    />
    <Icon className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
  </div>
));
IconInput.displayName = 'IconInput';
