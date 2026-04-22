import React, { useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Calendar, CalendarCheck, Loader2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/cn';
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
  const qc = useQueryClient();

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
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

  const mutation = useMutation({
    mutationFn: (v: Values) => {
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
    onSuccess: () => {
      toast.success(mode === 'create' ? 'Exception saved.' : 'Exception updated.');
      qc.invalidateQueries({ queryKey: ['business-working-days'] });
      onOpenChange(false);
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not save exception'),
  });

  const isWorking = watch('is_working');

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <DialogHeader className="bg-gradient-to-br from-accent-cyan/10 to-brand-blue/10 px-5 pt-5 pb-4 space-y-0">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-lg bg-accent-cyan text-white shadow-sm">
              <CalendarCheck className="size-4" />
            </span>
            <div>
              <DialogTitle className="text-[15px]">
                {mode === 'create' ? 'Add exception' : 'Edit exception'}
              </DialogTitle>
              <p className="text-[11.5px] text-fg-subtle">
                Override the weekly pattern on a specific date.
              </p>
            </div>
          </div>
        </DialogHeader>

        <form
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
          className="px-5 py-4 space-y-3"
        >
          <Field label="Date" error={errors.exception_date?.message} required>
            <IconInput
              icon={Calendar}
              type="date"
              {...register('exception_date')}
              disabled={mode === 'edit'}
            />
            {mode === 'edit' && (
              <div className="mt-1 text-[11px] text-fg-subtle">
                Date is fixed for existing exceptions — delete and re-add to change.
              </div>
            )}
          </Field>

          <Field label="Kind" required>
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
          </Field>

          <Field label="Title" error={errors.title?.message}>
            <Input
              placeholder="e.g. Public holiday, Training day"
              {...register('title')}
            />
          </Field>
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
            disabled={mutation.isPending}
          >
            {mutation.isPending && <Loader2 className="size-4 animate-spin" />}
            {mode === 'create' ? 'Save exception' : 'Save changes'}
          </Button>
        </DialogFooter>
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
