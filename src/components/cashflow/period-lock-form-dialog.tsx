import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Lock } from 'lucide-react';
import { lockPeriod, type PeriodLock } from '@/lib/cashflow-api';
import { useFormDialogMutation } from '@/lib/use-form-dialog-mutation';
import { Dialog, DialogContent, DialogHero } from '@/components/ui/dialog';
import { FormDialogFooter } from '@/components/ui/form-dialog-footer';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';

const schema = z.object({
  month: z.coerce.number().int().min(1, 'Pick a month').max(12),
  year: z.coerce.number().int().min(2020, 'Year must be 2020 or later'),
});

type Values = z.infer<typeof schema>;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/**
 * Lock a past month so backdated writes against it 422 from the API.
 * Sequential rule enforced by the backend (`PeriodLockService::lockPeriod`):
 *   - current month cannot be locked
 *   - the immediately-previous month must already be locked (except first lock ever)
 *
 * We don't replicate those rules client-side — the backend's error message
 * surfaces inline via the standard form-dialog-mutation flow. Defaulting to
 * "last month" gets the user to the happy path with one click.
 */
export function PeriodLockFormDialog({ open, onOpenChange }: Props) {
  const now = new Date();
  // Default to the previous calendar month — that's the only sane "next lock".
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { month: prev.getMonth() + 1, year: prev.getFullYear() },
  });

  useEffect(() => {
    if (open) reset({ month: prev.getMonth() + 1, year: prev.getFullYear() });
    // `prev` is recomputed on each render; we only re-default on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, reset]);

  const mutation = useFormDialogMutation<PeriodLock, Values, Values>({
    mutationFn: (v) => lockPeriod(v.month, v.year),
    invalidateKeys: [
      ['cashflow', 'period-locks'],
      // Lock flipping affects `has_period_locks` on settings + every entity
      // form that surfaces the period-lock warning.
      ['cashflow', 'settings'],
      ['cashflow', 'expense-form-data'],
    ],
    successMessage: 'Period locked. New entries against this month will be blocked.',
    errorFallback: 'Could not lock the period',
    setError,
    onClose: () => onOpenChange(false),
  });

  // 6-year window: current year + 5 years back. Older closures are rare and
  // can be added by extending this list when a customer reports the need.
  const yearOptions = Array.from({ length: 6 }, (_, i) => now.getFullYear() - i);

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={Lock}
          title="Lock a period"
          description="Backdated writes against the chosen month will be rejected by the API. The current month cannot be locked."
        />
        <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="px-5 py-4 space-y-3">
          <FormField label="Month" error={errors.month?.message} required>
            <Select {...register('month')}>
              {MONTHS.map((label, idx) => (
                <option key={idx + 1} value={idx + 1}>{label}</option>
              ))}
            </Select>
          </FormField>
          <FormField label="Year" error={errors.year?.message} required>
            <Select {...register('year')}>
              {yearOptions.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </Select>
          </FormField>
        </form>
        <FormDialogFooter
          mode="create"
          isSubmitting={mutation.isPending}
          isDirty={isDirty}
          onCancel={() => onOpenChange(false)}
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
          submitLabel="Lock period"
        />
      </DialogContent>
    </Dialog>
  );
}
