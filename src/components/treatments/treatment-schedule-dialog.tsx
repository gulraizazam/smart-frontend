import { useEffect, useMemo } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CalendarClock, Loader2 } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { treatmentsApi, type Treatment } from '@/lib/treatments-api';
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
 * Schedule a treatment:
 *   POST /api/treatment/{id}/schedule
 *     — { start, doctor_id, location_id, resource_id? }
 *
 * Location is fixed at the row's existing centre — operators reschedule
 * at the same centre, never relocate. Machine (`resource_id`) is also
 * preserved silently from the loaded row; the picker UI was removed
 * because the schedule modal only handles slot reassignment, not
 * machine re-routing.
 */

const schema = z.object({
  // Split into two inputs in the UI; we recombine to the legacy
  // `start` ISO format the API expects on submit.
  scheduled_date: z.string().min(1, 'Date is required.'),
  scheduled_time: z.string().min(1, 'Time is required.'),
  location_id: z.coerce.number({ invalid_type_error: 'Location is required.' }).int().positive('Location is required.'),
  doctor_id: z.coerce.number({ invalid_type_error: 'Doctor is required.' }).int().positive('Doctor is required.'),
  /** Carried through silently from the loaded row. */
  resource_id: z.coerce.number().int().positive().optional().or(z.literal(0).transform(() => undefined)),
});

type FormValues = z.infer<typeof schema>;

interface Props {
  target: Treatment | null;
  onOpenChange: (open: boolean) => void;
}

export function TreatmentScheduleDialog({ target, onOpenChange }: Props) {
  const qc = useQueryClient();
  const open = !!target;

  const {
    register,
    handleSubmit,
    reset,
    setError,
    setValue,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { scheduled_date: '', scheduled_time: '', location_id: 0, doctor_id: 0, resource_id: undefined },
  });

  // Seed from the targeted treatment whenever the dialog opens.
  // Location, doctor and machine are preserved silently — operators
  // reschedule the same booking, never relocate / re-route it from
  // here. The list / form dialogs handle those changes.
  useEffect(() => {
    if (!target) return;
    reset({
      scheduled_date: target.scheduled_date ?? '',
      scheduled_time: target.scheduled_time ? target.scheduled_time.slice(0, 5) : '',
      location_id: target.location?.id ?? target.location_id ?? 0,
      doctor_id: target.doctor?.id ?? target.doctor_id ?? 0,
      resource_id: target.resource?.id ?? target.resource_id ?? undefined,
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
      return treatmentsApi.schedule(target!.id, {
        start,
        doctor_id: values.doctor_id,
        location_id: values.location_id,
        resource_id: values.resource_id ?? null,
      });
    },
    onSuccess: () => {
      toast.success('Treatment scheduled.');
      qc.invalidateQueries({ queryKey: ['treatments'] });
      // Resource calendar events are keyed `['calendar', 'scheduled-treatments', …]`;
      // without this the scheduled card doesn't appear until manual reload.
      qc.invalidateQueries({
        queryKey: ['calendar', 'scheduled-treatments'],
        refetchType: 'all',
      });
      onOpenChange(false);
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        for (const [field, messages] of Object.entries(err.fieldErrors)) {
          // Backend reports validation errors against the `start` /
          // `scheduled_date` / `scheduled_time` keys depending on the
          // path it takes — surface all three on the date field as a
          // sensible default, with explicit handling for the others.
          const knownDirect: Array<keyof FormValues> = [
            'scheduled_date', 'scheduled_time', 'doctor_id', 'location_id', 'resource_id',
          ];
          if (knownDirect.includes(field as keyof FormValues)) {
            setError(field as keyof FormValues, { message: (messages as string[])[0] });
          } else if (field === 'start') {
            setError('scheduled_date', { message: (messages as string[])[0] });
          }
        }
        toast.error(err.message || 'Could not schedule treatment.');
      } else {
        toast.error((err as Error).message || 'Could not schedule treatment.');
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
          title={isReschedule ? 'Reschedule treatment' : 'Schedule treatment'}
          description={target ? (
            <>
              {isReschedule ? 'Pick a new date and time for ' : 'Pick a date and time for '}
              <span className="font-medium text-fg">{targetName}</span>.
            </>
          ) : undefined}
        />

        {/* `noValidate` suppresses the browser's native step-mismatch
            popup ("two nearest valid values are 12:30 and 12:45")
            on the time input — we snap typed-in off-grid values to
            the nearest 15-min slot ourselves on blur, so the picker
            spinner stays useful but typing 12:32 silently lands on
            12:30 instead of erroring. */}
        <form onSubmit={onSubmit} noValidate className="px-5 py-4 space-y-3">
          {/* `location_id`, `doctor_id` and `resource_id` (machine)
              are intentionally not rendered. They're still in the
              form schema so the POST body keeps its shape; we seed
              all three from the targeted row so the reschedule
              preserves the existing centre / doctor / machine
              binding without the operator having to repick. */}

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

          <DialogFooter className="-mx-5 -mb-4 mt-4 border-t border-hairline px-5 py-3">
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
