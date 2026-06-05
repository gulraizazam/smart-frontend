import { useEffect, useMemo } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CalendarClock, Loader2 } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { consultationsApi, type Consultancy } from '@/lib/consultations-api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { DatePickerInput } from '@/components/ui/date-picker-input';
import { TimePickerInput } from '@/components/ui/time-picker-input';
import { Label } from '@/components/ui/label';
import { snapToInterval } from '@/lib/time';

/**
 * Schedule a consultation:
 *   POST /api/consultancy/{id}/schedule — { start, doctor_id, location_id }
 *
 * Location and doctor are fixed — operators reschedule the same booking,
 * never relocate / re-route it from here. The list / form dialogs handle
 * those changes. We seed `location_id` and `doctor_id` from the targeted
 * row and submit them silently; only the new date and time are picked.
 */

const schema = z.object({
  // Split into two inputs in the UI; we recombine to the legacy
  // `start` ISO format the API expects on submit.
  scheduled_date: z.string().min(1, 'Date is required.'),
  scheduled_time: z.string().min(1, 'Time is required.'),
  location_id: z.coerce.number({ invalid_type_error: 'Location is required.' }).int().positive('Location is required.'),
  doctor_id: z.coerce.number({ invalid_type_error: 'Doctor is required.' }).int().positive('Doctor is required.'),
});

type FormValues = z.infer<typeof schema>;

interface Props {
  target: Consultancy | null;
  onOpenChange: (open: boolean) => void;
}

export function ConsultationScheduleDialog({ target, onOpenChange }: Props) {
  const qc = useQueryClient();
  const open = !!target;

  const {
    register,
    handleSubmit,
    setValue,
    reset,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { scheduled_date: '', scheduled_time: '', location_id: 0, doctor_id: 0 },
  });

  // Seed from the targeted consultation whenever the dialog opens.
  // Location and doctor are preserved silently — only date/time can be
  // edited here.
  useEffect(() => {
    if (!target) return;
    reset({
      scheduled_date: target.scheduled_date ?? '',
      scheduled_time: target.scheduled_time ? target.scheduled_time.slice(0, 5) : '',
      location_id: target.location?.id ?? 0,
      doctor_id: target.doctor?.id ?? 0,
    });
  }, [target, reset]);

  const mutation = useMutation({
    mutationFn: (values: FormValues) => {
      // Recombine into the `YYYY-MM-DDTHH:mm:ss` shape the API expects.
      // Time arrives as `HH:mm` from the time input — pad to seconds.
      const time = values.scheduled_time.length === 5
        ? `${values.scheduled_time}:00`
        : values.scheduled_time;
      const start = `${values.scheduled_date}T${time}`;
      return consultationsApi.schedule(target!.id, {
        start,
        doctor_id: values.doctor_id,
        location_id: values.location_id,
      });
    },
    onSuccess: () => {
      toast.success('Consultation scheduled.');
      qc.invalidateQueries({ queryKey: ['consultations'] });
      qc.invalidateQueries({ queryKey: ['calendar', 'scheduled-consultations'], refetchType: 'all' });
      onOpenChange(false);
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        const entries = Object.entries(err.fieldErrors);
        for (const [field, messages] of entries) {
          // Backend reports validation errors against the `start` /
          // `scheduled_date` / `scheduled_time` keys depending on the
          // path it takes — surface all three on the date field as a
          // sensible default, with explicit handling for the others.
          const knownDirect: Array<keyof FormValues> = [
            'scheduled_date', 'scheduled_time', 'doctor_id', 'location_id',
          ];
          if (knownDirect.includes(field as keyof FormValues)) {
            setError(field as keyof FormValues, { message: (messages as string[])[0] });
          } else if (field === 'start') {
            setError('scheduled_date', { message: (messages as string[])[0] });
          }
        }
        // The doctor-shift time check (and other scheduling rules) return a
        // top-level message with NO field errors. Pin it inline on the time
        // field so the reason is visible on the form, not just a toast that
        // can be missed — which read as "submit does nothing, no error".
        if (entries.length === 0 && err.message) {
          setError('scheduled_time', { message: err.message });
        }
        toast.error(err.message || 'Could not schedule consultation.');
      } else {
        toast.error((err as Error).message || 'Could not schedule consultation.');
      }
    },
  });

  const onSubmit = handleSubmit((values) => mutation.mutate(values));

  const targetName = useMemo(() => {
    if (!target) return '';
    return target.patient?.name ?? target.name ?? `#${target.id}`;
  }, [target]);

  /** Reschedule when the row already has a date on it; first-time
   * schedule otherwise. Drives the dialog title + submit button. */
  const isReschedule = !!target?.scheduled_date;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !mutation.isPending && onOpenChange(false)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={CalendarClock}
          title={isReschedule ? 'Reschedule consultation' : 'Schedule consultation'}
          description={target ? (
            <>
              {isReschedule ? 'Pick a new date and time for ' : 'Pick a date and time for '}
              <span className="font-medium text-fg">{targetName}</span>.
            </>
          ) : undefined}
        />

        {/* `noValidate` suppresses the browser's native step-mismatch
            popup ("two nearest valid values are 12:30 and 12:45") on
            the time input — we snap typed-in off-grid values to the
            nearest 15-min slot ourselves on blur. */}
        <form onSubmit={onSubmit} noValidate className="px-5 py-4 space-y-3">
          {/* `location_id` and `doctor_id` are intentionally not rendered.
              They're still in the form schema so the POST body keeps its
              shape; we seed both from the targeted row so the reschedule
              preserves the existing centre / doctor binding without the
              operator having to repick. */}

          <div>
            <Label htmlFor="schedule-date">
              Date <span className="text-danger">*</span>
            </Label>
            <DatePickerInput id="schedule-date" {...register('scheduled_date')} />
            {errors.scheduled_date && (
              <p role="alert" className="mt-1 text-[12px] text-danger">{errors.scheduled_date.message}</p>
            )}
          </div>

          <div>
            <Label htmlFor="schedule-time">
              Time <span className="text-danger">*</span>
            </Label>
            <TimePickerInput
              id="schedule-time"
              step={60 * 15}
              {...register('scheduled_time', {
                onBlur: (e) => {
                  const v = e.target.value;
                  if (!v) return;
                  const snapped = snapToInterval(v, 15);
                  if (snapped !== v) {
                    setValue('scheduled_time', snapped, { shouldDirty: true, shouldValidate: true });
                  }
                },
              })}
            />
            {errors.scheduled_time && (
              <p role="alert" className="mt-1 text-[12px] text-danger">{errors.scheduled_time.message}</p>
            )}
          </div>

          <DialogFooter className="-mx-5 -mb-4 mt-4 border-t border-hairline bg-surface/30 px-5 py-3">
            <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={isSubmitting || mutation.isPending || !isDirty}>
              {(isSubmitting || mutation.isPending) && <Loader2 className="size-3.5 animate-spin" />}
              {isReschedule ? 'Reschedule' : 'Schedule'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
