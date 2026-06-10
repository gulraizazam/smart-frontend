import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, Controller, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate } from 'react-router';
import { z } from 'zod';
import {
  CheckCircle2,
  Loader2,
  Phone,
  Stethoscope,
  UserPlus,
} from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { snapToInterval } from '@/lib/time';
import {
  treatmentsApi,
  type CreateTreatmentInput,
} from '@/lib/treatments-api';
import { useActiveChildServices, useDoctors, useLocations } from '@/lib/lookups';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { usePermissions } from '@/lib/permissions';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { DatePickerInput } from '@/components/ui/date-picker-input';
import { TimePickerInput } from '@/components/ui/time-picker-input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';

/**
 * Create / edit a treatment.
 *
 * Endpoints:
 *   POST /api/treatment             create
 *   GET  /api/treatment/{id}        fetch for edit prefill
 *   PUT  /api/treatment/{id}        update
 *
 * Patient policy: treatments may be booked ONLY for an already-
 * registered patient. The phone field hits
 * `/api/appointments/load/lead` to confirm the patient exists. If no
 * patient is found, the form blocks the submit and surfaces a CTA
 * routing the user to consultation booking — patient creation in this
 * system is reserved for the consultation flow
 * (AppointmentService::createAppointment on the backend).
 */

const schema = z.object({
  service_id: z.coerce.number().int().positive('Select a service category.'),
  phone: z.string().max(30).optional().or(z.literal('')),
  patient_name: z.string().max(255).optional().or(z.literal('')),

  /** Treatment-specific machine (Resources row). 0 = unset. */
  resource_id: z.coerce.number().int().nonnegative().optional().default(0),
  location_id: z.coerce.number().int().nonnegative(),
  doctor_id: z.coerce.number().int().nonnegative(),
  scheduled_date: z.string().optional().or(z.literal('')),
  scheduled_time: z.string().optional().or(z.literal('')),
  reason: z.string().max(5000).optional().or(z.literal('')),
}).superRefine((values, ctx) => {
  if (values.scheduled_date && !values.scheduled_time) {
    ctx.addIssue({ code: 'custom', path: ['scheduled_time'], message: 'Pick a time to schedule.' });
  }
  if (values.scheduled_time && !values.scheduled_date) {
    ctx.addIssue({ code: 'custom', path: ['scheduled_date'], message: 'Pick a date to schedule.' });
  }
});

type FormValues = z.infer<typeof schema>;

interface Props {
  mode: 'create' | 'edit';
  treatmentId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Optional partial seed applied on top of EMPTY when opening in create
   * mode. Used by the resource calendar's "click empty slot → create"
   * flow to prefill location + doctor + scheduled_date + scheduled_time.
   * Ignored in edit mode (the server payload is the source of truth).
   */
  prefill?: Partial<FormValues>;
}

const EMPTY: FormValues = {
  service_id: 0,
  phone: '',
  patient_name: '',
  resource_id: 0,
  location_id: 0,
  doctor_id: 0,
  scheduled_date: '',
  scheduled_time: '',
  reason: '',
};

type LookupResp = {
  status: number;
  patient_id?: number | string | null;
  name?: string | null;
  email?: string | null;
  gender?: string | null;
  phone?: string | null;
  lead_id?: number | string | null;
};

export function TreatmentFormDialog({ mode, treatmentId, open, onOpenChange, prefill }: Props) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { has } = usePermissions();

  // Per-field arrival-state gates. Before a treatment is marked
  // arrived/converted, anyone with `treatments.edit` can change any
  // field. Once it transitions into arrived/converted, each field
  // becomes individually gated — the user needs the matching
  // `treatments.edit.<field>.after_arrived` perm to be allowed to
  // change that specific field. Mirrors the backend rules in
  // `TreatmentUpdateService::validateArrivedTreatmentUpdate`.
  const canEditServiceAfterArrived = has('treatments.edit.service.after_arrived');
  const canEditDoctorAfterArrived = has('treatments.edit.doctor.after_arrived');
  const canEditScheduleAfterArrived = has('treatments.edit.schedule.after_arrived');

  const locations = useLocations({ enabled: open });
  // Treatments book against a *leaf* service (not a category). The
  // Laravel page hides parents from this dropdown for the same reason.
  const serviceCategories = useActiveChildServices({ enabled: open });

  const editPayload = useQuery({
    queryKey: ['treatments', 'edit', treatmentId],
    queryFn: () => treatmentsApi.show(treatmentId!),
    enabled: open && mode === 'edit' && !!treatmentId,
  });

  const {
    register,
    handleSubmit,
    reset,
    control,
    setError,
    setValue,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: EMPTY,
  });

  const locationId = useWatch({ control, name: 'location_id' });

  // Tracks the phone whose lookup result we last applied, so a stale
  // result can't stomp a newer user edit. Declared here (not next to the
  // apply effect) so the open-reset effect can clear it — otherwise a
  // second create with the SAME phone short-circuits and never fills the
  // name. See the apply effect below.
  const [lastAppliedPhone, setLastAppliedPhone] = useState('');

  // Treatment doctor list: Consultants, Lifestyle Consultants AND all
  // Aesthetic Doctors. (The consultant list — used by consultations — also
  // requires `can_perform_consultation` for Aesthetic Doctors, which wrongly
  // dropped treatment-performing aesthetic doctors like Dr Mehak Fatima.)
  const doctors = useDoctors(locationId || undefined, {
    enabled: open,
    treatment: true,
  });

  // Edit-mode arrival flag — drives the per-field after-arrived locks
  // below. `appointment_status` is the row's current status with its
  // `is_arrived` / `is_converted` boolean flags (converted is treated
  // as implicitly arrived, mirroring the backend rule). Create mode
  // never has a loaded row, so the flag is always false there.
  const editStatusFlags = editPayload.data?.appointment_status;
  const isArrivedOrConverted =
    mode === 'edit' &&
    !!(editStatusFlags?.is_arrived || editStatusFlags?.is_converted);

  // Resolved per-field "can change this on this row" flags. Pre-arrival
  // any holder of `treatments.edit` can edit; post-arrival they need
  // the matching `.after_arrived` perm. Used to drive the disabled
  // state + tooltips on the service / doctor / schedule controls.
  const serviceLocked = isArrivedOrConverted && !canEditServiceAfterArrived;
  const doctorLocked = isArrivedOrConverted && !canEditDoctorAfterArrived;
  const scheduleLocked = isArrivedOrConverted && !canEditScheduleAfterArrived;
  const lockReasonForArrived = (kind: 'service' | 'doctor' | 'schedule') =>
    `Treatment is already ${editStatusFlags?.is_converted ? 'converted' : 'arrived'} — you don't have permission to change the ${kind}.`;

  /**
   * Union the fetched consultant-doctor list with the currently-loaded
   * appointment's doctor. The backend list can legitimately omit the
   * assigned doctor (deallocated, reassigned, or never a consultant to
   * begin with) — without this merge the Select would render the
   * stored value as "unselected" and a naive save would wipe doctor_id
   * to 0. Injecting the loaded doctor keeps the dropdown honest.
   */
  const loadedDoctor = editPayload.data?.doctor;
  const doctorOptions = useMemo(() => {
    const base = doctors.data ?? [];
    if (!loadedDoctor?.id) return base;
    if (base.some((d) => d.id === Number(loadedDoctor.id))) return base;
    return [...base, { id: Number(loadedDoctor.id), name: loadedDoctor.name ?? `Doctor #${loadedDoctor.id}` }];
  }, [doctors.data, loadedDoctor?.id, loadedDoctor?.name]);

  // NOTE: We deliberately do NOT auto-clear `doctor_id` when the
  // doctors list for a changed location doesn't contain it. That
  // cleanup used to race against the edit prefill — reset would set
  // doctor_id = Y, the doctors query would still be in-flight for the
  // new location, and the effect would fire with a stale or empty
  // list and wipe the value the user just had.
  //
  // If the user manually switches location the Select's stored value
  // simply won't match any option, so the visible trigger falls back
  // to the placeholder and the user has to pick a new doctor. The
  // server validates the pair on save, so a stale mismatch can't
  // silently persist.

  // Prefill for edit mode once data lands.
  useEffect(() => {
    if (!open) return;
    if (mode === 'create') {
      reset({ ...EMPTY, ...(prefill ?? {}) });
      // Clear the applied-phone marker so reopening the dialog and
      // re-entering the SAME phone re-applies the (cached) lookup result
      // instead of short-circuiting on `debouncedPhone === lastAppliedPhone`.
      setLastAppliedPhone('');
      return;
    }
    const d = editPayload.data;
    if (!d) return;
    reset({
      service_id: d.service?.id ?? 0,
      phone: d.phone ?? '',
      patient_name: d.patient?.name ?? d.name ?? '',
      resource_id: d.resource?.id ?? d.resource_id ?? 0,
      location_id: d.location?.id ?? 0,
      doctor_id: d.doctor?.id ?? 0,
      scheduled_date: d.scheduled_date ?? '',
      scheduled_time: d.scheduled_time ? d.scheduled_time.slice(0, 5) : '',
      reason: '',
    });
    // `prefill` is a prop from the parent; include in deps so a new
    // seed on open (e.g. from a different calendar slot) takes effect.
  }, [open, mode, editPayload.data, prefill, reset]);

  /* ───────── Phone search ─────────
   *
   * The phone field doubles as a patient lookup. We debounce keystrokes
   * into `debouncedPhone`, feed that into a react-query that hits
   * `/api/appointments/load/lead`, and use the response to decide:
   *   • status === 0 + patient_id → existing patient found. Fill name,
   *     lock it, allow the booking to proceed.
   *   • otherwise → patient is not registered. The submit button is
   *     disabled and the not-found banner offers a CTA to open the
   *     consultation form (the only path that may register a patient).
   *
   * The query only runs in create mode with at least 5 phone digits —
   * short strings never hit the backend. Edit mode skips this entirely.
   */
  const watchedPhone = useWatch({ control, name: 'phone' });
  const debouncedPhone = useDebouncedValue((watchedPhone ?? '').trim(), 350);

  const phoneLookup = useQuery({
    queryKey: ['treatments', 'phone-lookup', debouncedPhone],
    queryFn: () => api.post<LookupResp>('/api/appointments/load/lead', { phone: debouncedPhone }),
    enabled: mode === 'create' && debouncedPhone.length >= 5,
    staleTime: 30_000,
  });

  // Apply the lookup result whenever it lands.
  useEffect(() => {
    if (mode !== 'create') return;
    const resp = phoneLookup.data;
    // Only act on a result that matches what's CURRENTLY in the phone box.
    // Right after the form resets (e.g. reopening to book again) the field
    // is empty but `debouncedPhone` still lags on the previous number — its
    // cached result would otherwise prefill the last patient's name.
    if (debouncedPhone !== (watchedPhone ?? '').trim()) return;
    if (!resp || !debouncedPhone || debouncedPhone === lastAppliedPhone) return;
    setLastAppliedPhone(debouncedPhone);

    if (resp.status === 0 && resp.patient_id) {
      setValue('patient_name', resp.name ?? '', { shouldDirty: true });
    } else {
      // Patient unknown — clear any stale name from a previous match.
      // The not-found banner will surface the consultation CTA; no
      // form state changes are needed beyond clearing the name.
      setValue('patient_name', '', { shouldDirty: true });
    }
  }, [phoneLookup.data, debouncedPhone, watchedPhone, lastAppliedPhone, mode, setValue]);

  /** Derive the UI status chip that sits under the phone field. */
  const phoneStatus: 'idle' | 'searching' | 'found' | 'not-found' = (() => {
    if (mode !== 'create') return 'idle';
    if (debouncedPhone.length < 5) return 'idle';
    if (phoneLookup.isLoading || phoneLookup.isFetching) return 'searching';
    if (!phoneLookup.data) return 'idle';
    return phoneLookup.data.status === 0 && phoneLookup.data.patient_id ? 'found' : 'not-found';
  })();
  const foundName = phoneLookup.data?.name ?? '';

  /**
   * Lock name/gender only when the lookup actually populated them — a
   * patient may exist in `leads`/`users` with a null name or gender,
   * and in that case we still need the user to fill the value in.
   */
  const lockName = phoneStatus === 'found' && !!phoneLookup.data?.name;

  /* ───────── Patient-last-treatment guard ─────────
   *
   * Mirrors the legacy Bootstrap behaviour: when an existing patient is
   * about to book the same service they previously had ARRIVED with a
   * different doctor, we surface a warning and force the operator to
   * either route the booking back to the previous doctor or
   * (with permission) explicitly proceed with the new one.
   *
   * Inputs the check needs:
   *   - patient_id   (resolved from the phone lookup; new patients have none)
   *   - service_id   (form field)
   *   - location_id  (always silently prefilled by the calendar slot)
   *   - start        (`YYYY-MM-DDTHH:mm:ss` from prefilled date + form time)
   *
   * On edit the patient_id comes from the loaded appointment; the
   * `exclude_appointment_id` keeps the row itself out of the search.
   */
  const watchedServiceId = useWatch({ control, name: 'service_id' });
  const watchedDoctorId = useWatch({ control, name: 'doctor_id' });
  const watchedScheduledTime = useWatch({ control, name: 'scheduled_time' });
  const watchedScheduledDate = useWatch({ control, name: 'scheduled_date' });

  // patient_id is form-derived: phone lookup result on create, the
  // loaded appointment's patient on edit.
  const resolvedPatientId: number | null =
    mode === 'create'
      ? (phoneLookup.data?.status === 0 && phoneLookup.data?.patient_id
          ? Number(phoneLookup.data.patient_id) || null
          : null)
      : (editPayload.data?.patient?.id ?? null);

  // Compose start ISO when both date + time are present, else null
  // (backend treats null as "skip rota check" — we still get the doctor
  // mismatch warning).
  const checkStart = useMemo(() => {
    if (!watchedScheduledDate || !watchedScheduledTime) return null;
    const t = String(watchedScheduledTime).length === 5
      ? `${watchedScheduledTime}:00`
      : String(watchedScheduledTime);
    return `${watchedScheduledDate}T${t}`;
  }, [watchedScheduledDate, watchedScheduledTime]);

  const lastTreatmentCheck = useQuery({
    queryKey: [
      'treatments', 'last-treatment-check',
      resolvedPatientId, Number(watchedServiceId) || 0, prefill?.location_id ?? null,
      checkStart, mode === 'edit' ? treatmentId ?? null : null,
    ],
    queryFn: () =>
      treatmentsApi.checkPatientLastTreatment({
        patient_id: resolvedPatientId!,
        service_id: Number(watchedServiceId),
        location_id: Number(prefill?.location_id ?? editPayload.data?.location?.id ?? 0),
        start: checkStart,
        exclude_appointment_id: mode === 'edit' ? treatmentId ?? null : null,
      }),
    enabled:
      open
      && resolvedPatientId !== null
      && !!Number(watchedServiceId)
      && !!Number(prefill?.location_id ?? editPayload.data?.location?.id ?? 0),
    staleTime: 30_000,
  });

  /** Has the operator made an explicit choice on the warning panel? */
  const [lastTreatmentChoice, setLastTreatmentChoice] = useState<'previous' | 'selected' | null>(null);

  // Reset the choice whenever the inputs that drive the check change so
  // the operator has to acknowledge each fresh conflict.
  useEffect(() => {
    setLastTreatmentChoice(null);
  }, [resolvedPatientId, watchedServiceId, checkStart, mode === 'edit' ? treatmentId : null]);

  const lastTreatment = lastTreatmentCheck.data?.last_treatment ?? null;
  const canEditDoctor = lastTreatmentCheck.data?.can_edit_doctor ?? false;

  /**
   * Permission-aware choice setter — defence-in-depth.
   *
   * The "Proceed with selected doctor" radio is already conditionally
   * rendered based on `can_edit_doctor`, but if the conditional ever
   * leaks (UI regression, mid-session permission flip, devtools
   * tampering) the setter would still accept `'selected'` and the
   * submit could silently route against the operator's choice.
   *
   * Routing every set through this guard makes the component a single
   * source of truth: both the radio's `onChange` and any future
   * programmatic caller share the same rule. The submit-time gate
   * (`lastTreatmentBlock`) then re-checks for belt-and-braces.
   */
  const handleLastTreatmentChoice = (next: 'previous' | 'selected' | null) => {
    if (next === 'selected' && !canEditDoctor) return;
    setLastTreatmentChoice(next);
  };

  // Conflict surfaces only when the previous doctor is different from
  // the doctor currently selected on the form (silently prefilled in
  // create mode, picked in edit mode).
  const hasConflict =
    !!lastTreatment
    && Number(watchedDoctorId) !== Number(lastTreatment.doctor_id);

  // Submit gate (returns the human reason when blocked):
  //   - With the previous doctor's rota at this slot → either choice OK.
  //   - Without rota: only the "proceed with selected" path is allowed,
  //     and only if the operator has `can_edit_doctor`.
  const lastTreatmentBlock: string | null = useMemo(() => {
    if (!hasConflict || !lastTreatment) return null;
    if (lastTreatmentChoice === null) {
      return 'Pick how to handle the previous-doctor conflict below.';
    }
    if (lastTreatmentChoice === 'selected' && !canEditDoctor) {
      return 'You do not have permission to override the previous doctor.';
    }
    if (lastTreatmentChoice === 'previous' && !lastTreatment.has_doctor_rota) {
      return `${lastTreatment.doctor_name} has no rota at this slot — pick a different time or proceed with the selected doctor.`;
    }
    return null;
  }, [hasConflict, lastTreatment, lastTreatmentChoice, canEditDoctor]);

  const mutation = useMutation({
    mutationFn: (values: FormValues) => {
      const normalizedTime = values.scheduled_time
        ? (values.scheduled_time.length === 5
            ? `${values.scheduled_time}:00`
            : values.scheduled_time)
        : null;

      // Apply the conflict-panel choice: if "previous" is picked, route
      // the booking back to the previous doctor regardless of what the
      // form / prefill had set.
      const effectiveDoctorId =
        hasConflict && lastTreatmentChoice === 'previous' && lastTreatment?.doctor_id
          ? lastTreatment.doctor_id
          : values.doctor_id || null;

      if (mode === 'edit') {
        // Edit is intentionally narrow: only service + doctor + the
        // schedule. Patient identity stays frozen; the Name / Gender /
        // Phone are captured on create and edited elsewhere (patient
        // card). Sending those here would re-run validation that the
        // edit form doesn't show UI for.
        const payload: CreateTreatmentInput = {
          service_id: values.service_id || null,
          doctor_id: effectiveDoctorId,
          // Treatment-specific: include the chosen machine when the
          // operator picks one. Null clears the assignment (the backend
          // accepts null and drops the resource binding).
          resource_id: values.resource_id || null,
          scheduled_date: values.scheduled_date || null,
          scheduled_time: normalizedTime,
        };
        return treatmentsApi.update(treatmentId!, payload);
      }

      // Create — patient must already exist (the phone lookup
      // resolved to one). The backend rejects unknown phones with
      // PATIENT_NOT_REGISTERED; the submit gate above prevents us
      // from getting here in that state.
      const payload: CreateTreatmentInput = {
        phone: values.phone,
        service_id: values.service_id || null,
        resource_id: values.resource_id || null,
        location_id: values.location_id || null,
        doctor_id: effectiveDoctorId,
        scheduled_date: values.scheduled_date || null,
        scheduled_time: normalizedTime,
        reason: values.reason || null,
        name: values.patient_name || null,
      };

      return treatmentsApi.create(payload);
    },
    onSuccess: () => {
      toast.success(mode === 'create' ? 'Treatment created.' : 'Treatment updated.');
      qc.invalidateQueries({ queryKey: ['treatments'] });
      // Patient-card tabs read under `['patients', 'appointments',
      // <endpoint>, patientId, page]` (see patient-appointments-table.tsx).
      // `['treatments']` does NOT prefix-match that key (RHQ compares
      // element-wise, not string-prefix), so without this the new
      // treatment never appeared in the patient's Treatments tab until a
      // manual reload. `refetchType: 'all'` covers the inactive
      // (mounted-but-hidden) tab.
      qc.invalidateQueries({
        queryKey: ['patients', 'appointments'],
        refetchType: 'all',
      });
      // Resource calendar events are cached under a per-doctor key
      // `['calendar', 'scheduled-treatments', locationId, doctorId, date]`
      // (see treatment-resource-calendar.tsx). Prior code invalidated
      // `['calendar', 'scheduled']` which is a prefix mismatch (RHQ does
      // element-wise compare, not string-prefix), so the calendar showed
      // stale data until manual reload. `refetchType: 'all'` covers the
      // case where the calendar tab is mounted but inactive.
      qc.invalidateQueries({
        queryKey: ['calendar', 'scheduled-treatments'],
        refetchType: 'all',
      });
      onOpenChange(false);
    },
    onError: (err) => {
      if (!(err instanceof ApiError)) {
        toast.error((err as Error).message || 'Save failed.');
        return;
      }
      for (const [field, messages] of Object.entries(err.fieldErrors)) {
        const mapped = mapServerFieldToForm(field);
        if (mapped) setError(mapped, { message: (messages as string[])[0] });
      }
      toast.error(err.message || 'Save failed.');
    },
  });

  const onSubmit = handleSubmit((values) => {
    // Treatment create only requires Phone + Name client-side; Service +
    // Scheduled time are already validated by the Zod schema on the
    // form, and gender / referred-by are not surfaced for treatments.
    if (mode === 'create') {
      if (!values.phone || values.phone.trim().length < 3) {
        setError('phone', { message: 'Phone is required.' });
        return;
      }
      if (!values.patient_name || values.patient_name.trim().length === 0) {
        setError('patient_name', { message: 'Name is required.' });
        return;
      }
      // Hard-stop: patient creation is consultancy-only. The backend
      // rejects unknown phones with PATIENT_NOT_REGISTERED; we mirror
      // that here so the user gets a clearer message + the right CTA.
      if (phoneStatus === 'not-found') {
        toast.error('No registered patient with this phone. Book a consultation first.');
        return;
      }
    }
    // Hard-stop when the previous-doctor guard is unresolved.
    if (lastTreatmentBlock) {
      toast.error(lastTreatmentBlock);
      return;
    }
    mutation.mutate(values);
  });

  // When opened from the calendar's empty-slot click, surface the target
  // doctor and day/date in the title so the user sees exactly what they're
  // about to book. Falls back to the plain title while the doctor list is
  // still loading or in the plain "Add treatment" flow.
  const calendarContextTitle = useMemo(() => {
    if (mode !== 'create') return null;
    const doctorIdNum = Number(prefill?.doctor_id ?? 0);
    const dateStr = prefill?.scheduled_date ?? '';
    if (!doctorIdNum || !dateStr) return null;
    const doctorName = doctors.data?.find((d) => d.id === doctorIdNum)?.name;
    if (!doctorName) return null;
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return null;
    const formatted = d.toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
    return `New treatment with ${doctorName} — ${formatted}`;
  }, [mode, prefill?.doctor_id, prefill?.scheduled_date, doctors.data]);

  const editPatientName =
    editPayload.data?.patient?.name ?? editPayload.data?.name ?? '';
  const title = (() => {
    if (mode === 'edit') {
      return editPatientName
        ? `Edit ${editPatientName} Treatment`
        : 'Edit treatment';
    }
    return calendarContextTitle ?? 'New treatment';
  })();
  const loading = (mode === 'edit' && editPayload.isLoading) || locations.isLoading;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !mutation.isPending && onOpenChange(false)}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHero
          icon={Stethoscope}
          title={title}
          description="Patient details, who's seeing them, and when."
        />

        {/* `noValidate` suppresses the browser's native step-mismatch
            popup on the time inputs — we snap typed-in off-grid values
            to the nearest 15-min slot ourselves on blur (see the
            `register('scheduled_time', { onBlur: ... })` calls below). */}
        <form onSubmit={onSubmit} noValidate className="max-h-[70vh] overflow-y-auto px-5 py-4 space-y-4">
          {/* Service category — first field, every treatment belongs to one */}
          <section className="rounded-lg bg-elevated p-3 ring-1 ring-inset ring-hairline">
            <Label htmlFor="c-service">
              Service <span className="text-danger">*</span>
            </Label>
            <Controller
              control={control}
              name="service_id"
              render={({ field }) => (
                <Select
                  id="c-service"
                  value={field.value ? String(field.value) : ''}
                  onChange={(e) => field.onChange(Number(e.target.value) || 0)}
                  disabled={serviceCategories.isLoading || serviceLocked}
                  title={serviceLocked ? lockReasonForArrived('service') : undefined}
                >
                  <option value="">
                    {serviceCategories.isLoading ? 'Loading…' : 'Select service…'}
                  </option>
                  {serviceCategories.data?.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </Select>
              )}
            />
            {serviceLocked && (
              <p className="mt-1 text-11p5 text-fg-muted">
                {lockReasonForArrived('service')}
              </p>
            )}
            {errors.service_id && (
              <p className="mt-1 text-12 text-danger">{errors.service_id.message}</p>
            )}
          </section>

          {/* Edit-mode panel: doctor + schedule only. Patient identity
              stays frozen — use the patient card to edit that. */}
          {mode === 'edit' && (
            <section className="rounded-lg bg-elevated p-3 ring-1 ring-inset ring-hairline space-y-3">
              <div>
                <Label htmlFor="c-doctor-edit">
                  Doctor <span className="text-danger">*</span>
                </Label>
                <Controller
                  control={control}
                  name="doctor_id"
                  render={({ field }) => (
                    <Select
                      id="c-doctor-edit"
                      value={field.value ? String(field.value) : ''}
                      onChange={(e) => field.onChange(Number(e.target.value) || 0)}
                      disabled={!locationId || doctors.isLoading || doctorLocked}
                      title={doctorLocked ? lockReasonForArrived('doctor') : undefined}
                    >
                      <option value="">
                        {locationId ? 'Select doctor…' : 'No location on this treatment'}
                      </option>
                      {doctorOptions.map((d) => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </Select>
                  )}
                />
                {doctorLocked && (
                  <p className="mt-1 text-11p5 text-fg-muted">
                    {lockReasonForArrived('doctor')}
                  </p>
                )}
                {errors.doctor_id && (
                  <p className="mt-1 text-12 text-danger">{errors.doctor_id.message}</p>
                )}
              </div>
              {/* Machine picker removed — `resource_id` stays in the
                  form schema and the loaded row's value is preserved
                  silently in the update payload. */}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="c-sched-date-edit">Scheduled date</Label>
                  <DatePickerInput
                    id="c-sched-date-edit"
                    disabled={scheduleLocked}
                    title={scheduleLocked ? lockReasonForArrived('schedule') : undefined}
                    {...register('scheduled_date')}
                  />
                  {errors.scheduled_date && (
                    <p className="mt-1 text-12 text-danger">{errors.scheduled_date.message}</p>
                  )}
                </div>
                <div>
                  <Label htmlFor="c-sched-time-edit">Scheduled time</Label>
                  <TimePickerInput
                    id="c-sched-time-edit"
                    step={60 * 15}
                    disabled={scheduleLocked}
                    title={scheduleLocked ? lockReasonForArrived('schedule') : undefined}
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
                    <p className="mt-1 text-12 text-danger">{errors.scheduled_time.message}</p>
                  )}
                </div>
              </div>
              {scheduleLocked && (
                <p className="text-11p5 text-fg-muted">
                  {lockReasonForArrived('schedule')}
                </p>
              )}
            </section>
          )}

          {/* Patient block — create mode only */}
          {mode === 'create' && (
          <section className="rounded-lg bg-elevated p-3 ring-1 ring-inset ring-hairline space-y-3">
            <div className="text-13 font-medium text-fg">Patient</div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="c-phone">
                  Phone <span className="text-danger">*</span>
                </Label>
                <div className="relative">
                  <Phone className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
                  <Input
                    id="c-phone"
                    type="tel"
                    placeholder="Search patient by phone…"
                    className="pl-9 pr-9"
                    {...register('phone')}
                  />
                  <div className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">
                    {phoneStatus === 'searching' && <Loader2 className="size-3.5 animate-spin text-fg-subtle" />}
                    {phoneStatus === 'found' && <CheckCircle2 className="size-3.5 text-success" />}
                    {phoneStatus === 'not-found' && <UserPlus className="size-3.5 text-accent-cyan-hover" />}
                  </div>
                </div>
                {errors.phone && <p className="mt-1 text-12 text-danger">{errors.phone.message}</p>}
                {phoneStatus === 'searching' && !errors.phone && (
                  <p className="mt-1 text-11p5 text-fg-muted">Searching patient records…</p>
                )}
                {phoneStatus === 'found' && !errors.phone && (
                  <p className="mt-1 text-11p5 text-success">
                    Found <span className="font-medium">{foundName || 'patient'}</span> — name filled in below.
                  </p>
                )}
                {phoneStatus === 'not-found' && !errors.phone && (
                  <div className="mt-1.5 rounded-md bg-warning-soft px-2 py-1.5 ring-1 ring-inset ring-warning/40">
                    <p className="text-11p5 text-warning">
                      No registered patient with this phone. Patients can only be added through a consultation booking.
                    </p>
                    <button
                      type="button"
                      className="mt-1 text-11p5 font-medium text-accent-cyan-hover underline-offset-2 hover:underline"
                      onClick={() => {
                        onOpenChange(false);
                        navigate('/consultations');
                      }}
                    >
                      Book a consultation instead →
                    </button>
                  </div>
                )}
              </div>

              <div>
                <Label htmlFor="c-name">Name <span className="text-danger">*</span></Label>
                <Input
                  id="c-name"
                  readOnly={lockName}
                  className={lockName ? 'bg-surface cursor-not-allowed' : undefined}
                  {...register('patient_name')}
                />
                {errors.patient_name && <p className="mt-1 text-12 text-danger">{errors.patient_name.message}</p>}
              </div>
            </div>

            {/* Treatment create is intentionally lean: Service / Phone /
                Name / Scheduled time only. Gender, email, referred-by
                and the machine picker are deliberately not surfaced
                here — gender is nullable on the backend
                (StoreTreatmentRequest), and the calendar's create-
                from-slot flow already supplies `location_id`,
                `doctor_id`, `scheduled_date` and `resource_id` via the
                `prefill` prop, so the only fields the operator needs
                to fill are the patient + the service + the time. */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="c-sched-time">
                  Scheduled time <span className="text-danger">*</span>
                </Label>
                <TimePickerInput
                  id="c-sched-time"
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
                  <p className="mt-1 text-12 text-danger">{errors.scheduled_time.message}</p>
                )}
              </div>
            </div>
          </section>
          )}

          {hasConflict && lastTreatment && (
            <LastTreatmentWarning
              lastTreatment={lastTreatment}
              canEditDoctor={canEditDoctor}
              choice={lastTreatmentChoice}
              onChange={handleLastTreatmentChoice}
            />
          )}

          <DialogFooter className="-mx-5 -mb-4 mt-4 border-t border-hairline bg-surface/30 px-5 py-3">
            <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={
                isSubmitting
                || mutation.isPending
                || loading
                || !!lastTreatmentBlock
                || !isDirty
                || (mode === 'create' && (phoneStatus === 'not-found' || phoneStatus === 'searching'))
              }
              title={
                mode === 'create' && phoneStatus === 'not-found'
                  ? 'No registered patient with this phone — book a consultation first.'
                  : mode === 'create' && phoneStatus === 'searching'
                    ? 'Looking up the patient — wait for the search to finish.'
                    : lastTreatmentBlock ?? undefined
              }
            >
              {(isSubmitting || mutation.isPending) && <Loader2 className="size-3.5 animate-spin" />}
              {mode === 'create' ? 'Create' : 'Save changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ───────── LastTreatmentWarning ─────────
 *
 * Inline warning panel for the previous-doctor conflict. Two radio
 * options:
 *   • Schedule with the previous doctor — disabled when that doctor
 *     has no rota at the new slot.
 *   • Proceed with the doctor currently selected on the form — only
 *     surfaced for operators with `can_edit_doctor`.
 *
 * Doesn't mutate doctor_id directly; the parent form reads `choice`
 * and overrides the submitted doctor_id when it equals 'previous'.
 */
function LastTreatmentWarning({
  lastTreatment,
  canEditDoctor,
  choice,
  onChange,
}: {
  lastTreatment: NonNullable<import('@/lib/treatments-api').CheckPatientLastTreatmentResp['last_treatment']>;
  canEditDoctor: boolean;
  choice: 'previous' | 'selected' | null;
  onChange: (next: 'previous' | 'selected' | null) => void;
}) {
  const previousDisabled = !lastTreatment.has_doctor_rota;
  return (
    <section
      role="alert"
      className="rounded-lg bg-warning-soft p-3 ring-1 ring-inset ring-warning/40"
    >
      <div className="text-13 font-medium text-warning">
        The last session for this treatment was performed by{' '}
        <span className="font-semibold">{lastTreatment.doctor_name}</span>.
      </div>
      <div className="mt-2 space-y-1.5 text-12p5 text-fg">
        <label className="flex items-start gap-2">
          <input
            type="radio"
            name="last-treatment-choice"
            className="mt-0.5"
            checked={choice === 'previous'}
            disabled={previousDisabled}
            onChange={() => onChange('previous')}
          />
          <span className={previousDisabled ? 'opacity-60' : ''}>
            Schedule the treatment with{' '}
            <span className="font-semibold">{lastTreatment.doctor_name}</span>
            {previousDisabled && (
              <span className="ml-1 text-danger">
                — not available in this time slot.
              </span>
            )}
          </span>
        </label>
        {canEditDoctor && (
          <label className="flex items-start gap-2">
            <input
              type="radio"
              name="last-treatment-choice"
              className="mt-0.5"
              checked={choice === 'selected'}
              onChange={() => onChange('selected')}
            />
            <span>Proceed with the selected doctor</span>
          </label>
        )}
        {!canEditDoctor && previousDisabled && (
          <p className="text-12 text-danger">
            You don't have permission to override the previous doctor — pick a different time slot when {lastTreatment.doctor_name} is available.
          </p>
        )}
      </div>
    </section>
  );
}

function mapServerFieldToForm(serverField: string): keyof FormValues | null {
  const flat = serverField.split('.')[0];
  const known: Record<string, keyof FormValues> = {
    service_id: 'service_id',
    phone: 'phone',
    name: 'patient_name',
    resource_id: 'resource_id',
    location_id: 'location_id',
    doctor_id: 'doctor_id',
    scheduled_date: 'scheduled_date',
    scheduled_time: 'scheduled_time',
    reason: 'reason',
  };
  return known[flat] ?? null;
}

/* PatientPhoneSearchField removed — its only consumer was the
 * "Referred by" field which we don't surface on the treatment create
 * form. Restore from the consultation form's git history if a future
 * dialog needs the same combobox. */
