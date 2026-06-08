import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, Controller, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  CheckCircle2,
  Loader2,
  Phone,
  Search,
  Stethoscope,
  UserPlus,
  X as XIcon,
} from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { snapToInterval } from '@/lib/time';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import {
  consultationsApi,
  type CreateConsultancyInput,
} from '@/lib/consultations-api';
import { searchPatients } from '@/lib/plan-api';
import { useDoctors, useLocations, useServiceCategories } from '@/lib/lookups';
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
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from '@/components/ui/popover';
import { Select } from '@/components/ui/select';

/**
 * Create / edit a consultation.
 *
 * Endpoints:
 *   POST /api/consultancy             create
 *   GET  /api/consultancy/{id}        fetch for edit prefill
 *   PUT  /api/consultancy/{id}        update
 *
 * The create form supports two patient flows:
 *   1. `Existing patient` (default) — user types a phone, we hit
 *      `/api/appointments/load/lead` to look up the patient. If found,
 *      the patient_id gets attached. If not, we stay in phone-only mode
 *      and the backend validates `new_patient` below.
 *   2. `New patient` toggle — reveals name/email/gender fields and
 *      submits `new_patient: true` so the backend creates the patient
 *      inline.
 */

const schema = z.object({
  service_id: z.coerce.number().int().positive('Select a service category.'),
  referred_by: z.coerce.number().int().nonnegative().optional(),
  phone: z.string().max(30).optional().or(z.literal('')),
  new_patient: z.boolean().default(false),
  patient_name: z.string().max(255).optional().or(z.literal('')),
  email: z.string().email('Enter a valid email.').optional().or(z.literal('')),
  gender: z.enum(['0', '1', '2', '']).optional(),

  consultancy_type: z.enum(['in_person', 'virtual', '']).optional(),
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
  consultancyId?: number;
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
  referred_by: 0,
  phone: '',
  new_patient: false,
  patient_name: '',
  email: '',
  gender: '',
  consultancy_type: '',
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

export function ConsultationFormDialog({ mode, consultancyId, open, onOpenChange, prefill }: Props) {
  const qc = useQueryClient();
  const { has } = usePermissions();

  // Per-field arrival-state gates. Before a consultation is marked
  // arrived/converted, anyone with `consultations.edit` can change any
  // field. Once it transitions into arrived/converted, each field
  // becomes individually gated — the user needs the matching
  // `consultations.edit.<field>.after_arrived` perm to be allowed to
  // change that specific field. Mirrors the backend rules in
  // `ConsultancyUpdateService::validateArrivedConsultationUpdate`.
  const canEditServiceAfterArrived = has('consultations.edit.service.after_arrived');
  const canEditDoctorAfterArrived = has('consultations.edit.doctor.after_arrived');
  const canEditScheduleAfterArrived = has('consultations.edit.schedule.after_arrived');

  const locations = useLocations({ enabled: open });
  const serviceCategories = useServiceCategories({ enabled: open });

  const editPayload = useQuery({
    queryKey: ['consultations', 'edit', consultancyId],
    queryFn: () => consultationsApi.show(consultancyId!),
    enabled: open && mode === 'edit' && !!consultancyId,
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

  // Consultations are created against the consultant list (the
  // calendar uses `load-consultant-doctors`), so the edit doctor
  // picker must read from the same source — otherwise the assigned
  // doctor isn't in the dropdown options and the Select renders
  // nothing as selected.
  const doctors = useDoctors(locationId || undefined, {
    enabled: open,
    consultant: true,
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
  // any holder of `consultations.edit` can edit; post-arrival they need
  // the matching `.after_arrived` perm. Used to drive the disabled
  // state + tooltips on the service / doctor / schedule controls.
  const serviceLocked = isArrivedOrConverted && !canEditServiceAfterArrived;
  const doctorLocked = isArrivedOrConverted && !canEditDoctorAfterArrived;
  const scheduleLocked = isArrivedOrConverted && !canEditScheduleAfterArrived;
  const lockReasonForArrived = (kind: 'service' | 'doctor' | 'schedule') =>
    `Consultation is already ${editStatusFlags?.is_converted ? 'converted' : 'arrived'} — you don't have permission to change the ${kind}.`;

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
      setResolvedIdentity(null);
      setLastAppliedPhone('');
      return;
    }
    const d = editPayload.data;
    if (!d) return;
    reset({
      service_id: d.service?.id ?? 0,
      referred_by: 0,
      phone: d.phone ?? '',
      new_patient: false,
      patient_name: d.patient?.name ?? d.name ?? '',
      email: '',
      gender: '',
      consultancy_type: (d.consultancy_type ?? '') as FormValues['consultancy_type'],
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
   *   • status === 0 + patient_id → existing patient found. Fill name /
   *     email / gender, force `new_patient = false`, lock the name.
   *   • status === 1 → not in the leads table. Flip `new_patient = true`
   *     so the Email / Gender fields appear and the user can create the
   *     patient inline.
   *
   * The query only runs in create mode with at least 5 phone digits —
   * short strings never hit the backend. Edit mode skips this entirely.
   */
  const watchedPhone = useWatch({ control, name: 'phone' });
  const debouncedPhone = useDebouncedValue((watchedPhone ?? '').trim(), 350);

  const phoneLookup = useQuery({
    queryKey: ['consultations', 'phone-lookup', debouncedPhone],
    queryFn: () => api.post<LookupResp>('/api/appointments/load/lead', { phone: debouncedPhone }),
    enabled: mode === 'create' && debouncedPhone.length >= 5,
    staleTime: 30_000,
  });

  // Identity resolved from the phone lookup. CRITICAL: the create payload
  // must carry this so the backend attaches the consultation to the existing
  // patient. Without it the server saw "phone but no patient_id/lead_id" and
  // minted a DUPLICATE patient — the new consultation then landed on the
  // duplicate while the patient's earlier (e.g. arrived) consultations stayed
  // on the original record. Lead_id is often empty from the lookup (it only
  // resolves when a lead matches the service), so patient_id is the load-
  // bearing field; the backend resolves/creates the lead from it.
  // patient_id is nullable: a phone can match an existing LEAD that has no
  // patient row yet. In that case we still carry the lead_id so the backend
  // links the consultation to that lead (and creates the patient from it).
  const [resolvedIdentity, setResolvedIdentity] = useState<{ patient_id: number | null; lead_id: number | null } | null>(null);

  // Apply the lookup result whenever it lands. We track the last applied
  // phone so a stale result doesn't stomp over a newer user edit.
  const [lastAppliedPhone, setLastAppliedPhone] = useState('');
  useEffect(() => {
    if (mode !== 'create') return;
    const resp = phoneLookup.data;
    if (!resp || !debouncedPhone || debouncedPhone === lastAppliedPhone) return;
    setLastAppliedPhone(debouncedPhone);

    // A match is either an existing patient OR an existing lead (which may not
    // have a patient row yet). Both prefill the form and suppress new_patient.
    if (resp.status === 0 && (resp.patient_id || resp.lead_id)) {
      setValue('patient_name', resp.name ?? '', { shouldDirty: true });
      setValue('email', resp.email ?? '', { shouldDirty: true });
      if (resp.gender != null && ['0', '1', '2'].includes(String(resp.gender))) {
        setValue('gender', String(resp.gender) as FormValues['gender'], { shouldDirty: true });
      }
      setValue('new_patient', false, { shouldDirty: true });
      setResolvedIdentity({
        patient_id: resp.patient_id ? Number(resp.patient_id) : null,
        lead_id: resp.lead_id ? Number(resp.lead_id) : null,
      });
    } else {
      // Clear any stale name from a previous match and open the new-patient fields.
      setValue('new_patient', true, { shouldDirty: true });
      setResolvedIdentity(null);
    }
  }, [phoneLookup.data, debouncedPhone, lastAppliedPhone, mode, setValue]);

  // Drop a resolved identity the moment the phone is shortened below the
  // lookup threshold — it no longer corresponds to anyone, so it must not
  // ride along on a subsequent submit.
  useEffect(() => {
    if (mode === 'create' && debouncedPhone.length < 5 && resolvedIdentity !== null) {
      setResolvedIdentity(null);
    }
  }, [debouncedPhone, mode, resolvedIdentity]);

  /** Derive the UI status chip that sits under the phone field. */
  const phoneStatus: 'idle' | 'searching' | 'found' | 'not-found' = (() => {
    if (mode !== 'create') return 'idle';
    if (debouncedPhone.length < 5) return 'idle';
    if (phoneLookup.isLoading || phoneLookup.isFetching) return 'searching';
    if (!phoneLookup.data) return 'idle';
    return phoneLookup.data.status === 0 && (phoneLookup.data.patient_id || phoneLookup.data.lead_id)
      ? 'found'
      : 'not-found';
  })();
  const foundName = phoneLookup.data?.name ?? '';

  /**
   * Lock name/gender only when the lookup actually populated them — a
   * patient may exist in `leads`/`users` with a null name or gender,
   * and in that case we still need the user to fill the value in.
   */
  const lockName = phoneStatus === 'found' && !!phoneLookup.data?.name;
  const lockGender =
    phoneStatus === 'found' &&
    phoneLookup.data?.gender != null &&
    ['0', '1', '2'].includes(String(phoneLookup.data.gender));

  const mutation = useMutation({
    mutationFn: (values: FormValues) => {
      const normalizedTime = values.scheduled_time
        ? (values.scheduled_time.length === 5
            ? `${values.scheduled_time}:00`
            : values.scheduled_time)
        : null;

      if (mode === 'edit') {
        // Edit is intentionally narrow: only service + doctor + the
        // schedule. Patient identity stays frozen; the Name / Gender /
        // Phone are captured on create and edited elsewhere (patient
        // card). Sending those here would re-run validation that the
        // edit form doesn't show UI for.
        const payload: CreateConsultancyInput = {
          service_id: values.service_id || null,
          doctor_id: values.doctor_id || null,
          scheduled_date: values.scheduled_date || null,
          scheduled_time: normalizedTime,
        };
        return consultationsApi.update(consultancyId!, payload);
      }

      // Create — full patient + consultation payload.
      const payload: CreateConsultancyInput = {
        phone: values.phone,
        service_id: values.service_id || null,
        // `referred_by` is intentionally NOT sent right now. Backend
        // `AppointmentHelper::prepareAppointmentData` merges the whole
        // request into the appointments insert, and `appointments` has
        // no `referred_by` column → SQLSTATE[42S22] on create. Unblock
        // this by omitting it until the backend filters to appointment
        // columns (or moves `referred_by` to the patient/lead step only).
        // TODO: restore once backend accepts it without blowing up.
        // referred_by: values.referred_by || null,
        consultancy_type: (values.consultancy_type || null) as CreateConsultancyInput['consultancy_type'],
        location_id: values.location_id || null,
        doctor_id: values.doctor_id || null,
        scheduled_date: values.scheduled_date || null,
        scheduled_time: normalizedTime,
        reason: values.reason || null,
        name: values.patient_name || null,
        // gender is always sent — the backend copies it into the leads
        // row, which has a NOT NULL constraint.
        gender: values.gender ? (Number(values.gender) as 0 | 1 | 2) : null,
      };
      if (values.new_patient) {
        payload.new_patient = true;
        payload.email = values.email || null;
      } else if (resolvedIdentity) {
        // Existing patient and/or lead matched by phone — carry the identity so
        // the backend attaches to it instead of creating a duplicate. A
        // lead-only match has no patient_id yet; send just the lead_id and let
        // the backend create + link the patient from that lead.
        if (resolvedIdentity.patient_id) payload.patient_id = resolvedIdentity.patient_id;
        if (resolvedIdentity.lead_id) payload.lead_id = resolvedIdentity.lead_id;
      }

      return consultationsApi.create(payload);
    },
    onSuccess: () => {
      toast.success(mode === 'create' ? 'Consultation created.' : 'Consultation updated.');
      qc.invalidateQueries({ queryKey: ['consultations'] });
      // Patient-card tabs read under `['patients', 'appointments',
      // <endpoint>, patientId, page]` (see patient-appointments-table.tsx).
      // `['consultations']` does NOT prefix-match that key (RHQ compares
      // element-wise, not string-prefix), so without this the new
      // consultation never appeared in the patient's Consultations tab
      // until a manual reload. `refetchType: 'all'` covers the inactive
      // (mounted-but-hidden) tab.
      qc.invalidateQueries({
        queryKey: ['patients', 'appointments'],
        refetchType: 'all',
      });
      // Resource calendar events are cached per-doctor under
      // `['calendar', 'scheduled-consultations', locationId, doctorId, date]`
      // (see consultation-resource-calendar.tsx). The previous shorter
      // prefix `['calendar', 'scheduled']` collided with stale entries
      // and didn't reliably trigger a refetch — the calendar showed
      // stale data until manual reload. `refetchType: 'all'` covers the
      // case where the calendar tab is mounted but inactive.
      qc.invalidateQueries({
        queryKey: ['calendar', 'scheduled-consultations'],
        refetchType: 'all',
      });
      onOpenChange(false);
    },
    onError: (err) => {
      if (!(err instanceof ApiError)) {
        toast.error((err as Error).message || 'Save failed.');
        return;
      }
      const entries = Object.entries(err.fieldErrors);
      for (const [field, messages] of entries) {
        const mapped = mapServerFieldToForm(field);
        if (mapped) setError(mapped, { message: (messages as string[])[0] });
      }
      // The doctor-shift time check (and other scheduling rules) come back as
      // a top-level message with NO field errors. Pin it inline on the time
      // field so the reason is visible on the form, not just a toast that can
      // be missed — which read as "submit does nothing, no error".
      if (entries.length === 0 && err.message) {
        setError('scheduled_time', { message: err.message });
      }
      toast.error(err.message || 'Save failed.');
    },
  });

  const onSubmit = handleSubmit((values) => {
    // Patient-side requirements only apply in create mode — edit mode
    // doesn't render those fields, so don't block submit on them.
    if (mode === 'create') {
      if (!values.phone || values.phone.trim().length < 3) {
        setError('phone', { message: 'Phone is required.' });
        return;
      }
      if (!values.gender || !['0', '1', '2'].includes(values.gender)) {
        setError('gender', { message: 'Select a gender.' });
        return;
      }
      if (values.new_patient && !values.patient_name) {
        setError('patient_name', { message: 'Name is required for a new patient.' });
        return;
      }
    }
    mutation.mutate(values);
  });

  // When opened from the calendar's empty-slot click, surface the target
  // doctor and day/date in the title so the user sees exactly what they're
  // about to book. Falls back to the plain title while the doctor list is
  // still loading or in the plain "Add consultation" flow.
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
    return `New consultation with ${doctorName} — ${formatted}`;
  }, [mode, prefill?.doctor_id, prefill?.scheduled_date, doctors.data]);

  const editPatientName =
    editPayload.data?.patient?.name ?? editPayload.data?.name ?? '';
  const title = (() => {
    if (mode === 'edit') {
      return editPatientName
        ? `Edit ${editPatientName} Consultation`
        : 'Edit consultation';
    }
    return calendarContextTitle ?? 'New consultation';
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
            to the nearest 15-min slot ourselves on blur. */}
        <form onSubmit={onSubmit} noValidate className="max-h-[70vh] overflow-y-auto px-5 py-4 space-y-4">
          {/* Service category — first field, every consultation belongs to one */}
          <section className="rounded-lg bg-elevated p-3 ring-1 ring-inset ring-hairline">
            <Label htmlFor="c-service">
              Service category <span className="text-danger">*</span>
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
                    {serviceCategories.isLoading ? 'Loading…' : 'Select service category…'}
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
                        {locationId ? 'Select doctor…' : 'No location on this consultation'}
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
                {phoneStatus !== 'idle' && !errors.phone && (
                  <p
                    className={cn(
                      'mt-1 text-11p5',
                      phoneStatus === 'searching' && 'text-fg-muted',
                      phoneStatus === 'found' && 'text-success',
                      phoneStatus === 'not-found' && 'text-accent-cyan-hover',
                    )}
                  >
                    {phoneStatus === 'searching' && 'Searching patient records…'}
                    {phoneStatus === 'found' && <>Found <span className="font-medium">{foundName || 'patient'}</span> — name &amp; gender filled in below.</>}
                    {phoneStatus === 'not-found' && 'No patient on this number — fill in the new-patient details below.'}
                  </p>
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

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="c-gender">
                  Gender <span className="text-danger">*</span>
                </Label>
                <Select
                  id="c-gender"
                  disabled={lockGender}
                  className={lockGender ? 'bg-surface cursor-not-allowed' : undefined}
                  {...register('gender')}
                >
                  <option value="">Select…</option>
                  <option value="1">Male</option>
                  <option value="0">Female</option>
                  <option value="2">Other</option>
                </Select>
                {errors.gender && (
                  <p className="mt-1 text-12 text-danger">{errors.gender.message}</p>
                )}
              </div>
              {phoneStatus === 'not-found' && (
                <div>
                  <Label htmlFor="c-email">Email</Label>
                  <Input id="c-email" type="email" {...register('email')} />
                  {errors.email && <p className="mt-1 text-12 text-danger">{errors.email.message}</p>}
                </div>
              )}
            </div>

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
              <div>
                <Label htmlFor="c-referred-by">Referred by</Label>
                <Controller
                  control={control}
                  name="referred_by"
                  render={({ field }) => (
                    <PatientPhoneSearchField
                      id="c-referred-by"
                      value={Number(field.value) || 0}
                      onChange={(id) => field.onChange(id)}
                    />
                  )}
                />
              </div>
            </div>
          </section>
          )}

          <DialogFooter className="-mx-5 -mb-4 mt-4 border-t border-hairline bg-surface/30 px-5 py-3">
            <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={isSubmitting || mutation.isPending || loading || !isDirty}>
              {(isSubmitting || mutation.isPending) && <Loader2 className="size-3.5 animate-spin" />}
              {mode === 'create' ? 'Create' : 'Save changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function mapServerFieldToForm(serverField: string): keyof FormValues | null {
  const flat = serverField.split('.')[0];
  const known: Record<string, keyof FormValues> = {
    service_id: 'service_id',
    referred_by: 'referred_by',
    phone: 'phone',
    name: 'patient_name',
    email: 'email',
    gender: 'gender',
    consultancy_type: 'consultancy_type',
    location_id: 'location_id',
    doctor_id: 'doctor_id',
    scheduled_date: 'scheduled_date',
    scheduled_time: 'scheduled_time',
    reason: 'reason',
  };
  return known[flat] ?? null;
}

/* ───────── PatientPhoneSearchField ─────────
 *
 * A combobox for picking an existing patient. Types → debounced unified
 * patient search (same engine the picker / Plans / Patients / invoices
 * datatables use — see PatientSearchService::classifySearchInput on the
 * backend). Pick one → stores the patient id via `onChange` and locks
 * the input to the patient's phone + name. Clear button resets.
 *
 * Used in the consultation form's "Referred by" field.
 */
type PatientSearchRow = { id: number; name: string; phone: string };

function PatientPhoneSearchField({
  id,
  value,
  onChange,
}: {
  id?: string;
  value: number;
  onChange: (id: number) => void;
}) {
  const [query, setQuery] = useState('');
  const debounced = useDebouncedValue(query.trim(), 300);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<PatientSearchRow | null>(null);

  const search = useQuery({
    queryKey: ['patient-search', debounced],
    queryFn: async () => {
      const rows = await searchPatients(debounced);
      // searchPatients returns `phone?: string | null`; the dropdown
      // wants a string, so coerce nulls to empty for display.
      return rows.map((r): PatientSearchRow => ({
        id: r.id,
        name: r.name,
        phone: r.phone ?? '',
      }));
    },
    enabled: open && debounced.length >= 2,
    staleTime: 30_000,
  });

  // Keep local `selected` in sync if the form resets the field externally.
  useEffect(() => {
    if (!value) {
      setSelected(null);
      setQuery('');
    }
  }, [value]);

  const pick = (row: PatientSearchRow) => {
    setSelected(row);
    onChange(row.id);
    setOpen(false);
    setQuery(`${row.name} · ${row.phone}`);
  };

  const clear = () => {
    setSelected(null);
    onChange(0);
    setQuery('');
  };

  const displayValue = selected ? `${selected.name} · ${selected.phone}` : query;

  return (
    <Popover open={open && !selected} onOpenChange={setOpen}>
      <PopoverAnchor>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
          <Input
            id={id}
            type="text"
            value={displayValue}
            readOnly={!!selected}
            placeholder="Search patient by phone…"
            className={cn('pl-9 pr-8', selected && 'bg-surface')}
            onChange={(e) => {
              setQuery(e.target.value);
              if (selected) setSelected(null);
              setOpen(true);
            }}
            onFocus={() => !selected && setOpen(true)}
          />
          {(selected || query) && (
            <button
              type="button"
              aria-label="Clear referred by"
              onClick={clear}
              className="absolute right-2 top-1/2 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded text-fg-subtle hover:bg-surface hover:text-fg"
            >
              <XIcon className="size-3" />
            </button>
          )}
        </div>
      </PopoverAnchor>
      <PopoverContent
        align="start"
        sideOffset={4}
        className="w-[var(--radix-popover-trigger-width)] max-w-none p-0"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        {debounced.length < 2 ? (
          <div className="px-3 py-6 text-center text-12 text-fg-subtle">
            Type at least 2 characters to search.
          </div>
        ) : search.isLoading ? (
          <div className="flex items-center gap-2 px-3 py-3 text-12p5 text-fg-muted">
            <Loader2 className="size-3.5 animate-spin" /> Searching…
          </div>
        ) : !search.data || search.data.length === 0 ? (
          <div className="px-3 py-6 text-center text-12 text-fg-subtle">
            No patient found.
          </div>
        ) : (
          <ul role="listbox" className="max-h-[240px] overflow-y-auto overscroll-contain py-1">
            {search.data.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(p);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-md px-3 py-1.5 text-left text-13 text-fg-muted transition-colors hover:bg-surface hover:text-fg"
                >
                  <span className="truncate">{p.name}</span>
                  <span className="shrink-0 text-11p5 nums-tabular text-fg-subtle">{p.phone}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
