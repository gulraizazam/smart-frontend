import { useEffect, useMemo } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm, Controller, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CalendarClock, Loader2 } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { consultationsApi, type Consultancy } from '@/lib/consultations-api';
import { useDoctors, useLocations } from '@/lib/lookups';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';

/**
 * Schedule a consultation:
 *   POST /api/consultancy/{id}/schedule — { start, doctor_id, location_id }
 *
 * Location drives the doctor list (doctors are scoped per location). When
 * the user changes location mid-flow we reset the doctor selection so we
 * never submit a doctor who doesn't serve the new location.
 */

const schema = z.object({
  start: z.string().min(1, 'Schedule date & time is required.'),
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

  const locations = useLocations({ enabled: open });

  const {
    register,
    handleSubmit,
    reset,
    control,
    setValue,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { start: '', location_id: 0, doctor_id: 0 },
  });

  const locationId = useWatch({ control, name: 'location_id' });
  const doctors = useDoctors(locationId || undefined, { enabled: open });

  // Seed from the targeted consultation whenever the dialog opens.
  useEffect(() => {
    if (!target) return;
    reset({
      start: target.scheduled_date && target.scheduled_time
        ? `${target.scheduled_date}T${target.scheduled_time.slice(0, 5)}`
        : '',
      location_id: target.location?.id ?? 0,
      doctor_id: target.doctor?.id ?? 0,
    });
  }, [target, reset]);

  // If the user changes location and the currently-picked doctor isn't
  // part of the new list, clear the doctor field so the user has to
  // reselect. Using an effect driven by the doctors query result keeps
  // the check correct as the async list loads.
  const doctorId = useWatch({ control, name: 'doctor_id' });
  useEffect(() => {
    if (!doctorId || !doctors.data) return;
    const stillValid = doctors.data.some((d) => d.id === Number(doctorId));
    if (!stillValid) setValue('doctor_id', 0, { shouldValidate: false });
  }, [doctors.data, doctorId, setValue]);

  const mutation = useMutation({
    mutationFn: (values: FormValues) =>
      consultationsApi.schedule(target!.id, {
        start: values.start,
        doctor_id: values.doctor_id,
        location_id: values.location_id,
      }),
    onSuccess: () => {
      toast.success('Consultation scheduled.');
      qc.invalidateQueries({ queryKey: ['consultations'] });
      qc.invalidateQueries({ queryKey: ['calendar', 'scheduled'] });
      onOpenChange(false);
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        for (const [field, messages] of Object.entries(err.fieldErrors)) {
          const known: Array<keyof FormValues> = ['start', 'doctor_id', 'location_id'];
          if ((known as string[]).includes(field)) {
            setError(field as keyof FormValues, { message: (messages as string[])[0] });
          }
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

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !mutation.isPending && onOpenChange(false)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={CalendarClock}
          title="Schedule consultation"
          description={target ? (
            <>
              Pick date, time, location and doctor for{' '}
              <span className="font-medium text-fg">{targetName}</span>.
            </>
          ) : undefined}
        />

        <form onSubmit={onSubmit} className="px-5 py-4 space-y-3">
          <div>
            <Label htmlFor="schedule-start">
              Date &amp; time <span className="text-danger">*</span>
            </Label>
            <Input id="schedule-start" type="datetime-local" {...register('start')} />
            {errors.start && (
              <p role="alert" className="mt-1 text-[12px] text-danger">{errors.start.message}</p>
            )}
          </div>

          <div>
            <Label htmlFor="schedule-location">
              Location <span className="text-danger">*</span>
            </Label>
            <Controller
              control={control}
              name="location_id"
              render={({ field }) => (
                <Select
                  id="schedule-location"
                  value={field.value ? String(field.value) : ''}
                  onChange={(e) => field.onChange(Number(e.target.value) || 0)}
                  disabled={locations.isLoading}
                >
                  <option value="">Select location…</option>
                  {locations.data?.map((l) => (
                    <option key={l.id} value={l.id}>{l.name}</option>
                  ))}
                </Select>
              )}
            />
            {errors.location_id && (
              <p role="alert" className="mt-1 text-[12px] text-danger">{errors.location_id.message}</p>
            )}
          </div>

          <div>
            <Label htmlFor="schedule-doctor">
              Doctor <span className="text-danger">*</span>
            </Label>
            <Controller
              control={control}
              name="doctor_id"
              render={({ field }) => (
                <Select
                  id="schedule-doctor"
                  value={field.value ? String(field.value) : ''}
                  onChange={(e) => field.onChange(Number(e.target.value) || 0)}
                  disabled={!locationId || doctors.isLoading}
                >
                  <option value="">
                    {locationId ? 'Select doctor…' : 'Pick a location first'}
                  </option>
                  {doctors.data?.map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </Select>
              )}
            />
            {errors.doctor_id && (
              <p role="alert" className="mt-1 text-[12px] text-danger">{errors.doctor_id.message}</p>
            )}
          </div>

          <DialogFooter className="-mx-5 -mb-4 mt-4 border-t border-hairline bg-surface/30 px-5 py-3">
            <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={isSubmitting || mutation.isPending}>
              {(isSubmitting || mutation.isPending) && <Loader2 className="size-3.5 animate-spin" />}
              Schedule
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
