import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, Info, UserRound } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFormDialogMutation } from '@/lib/use-form-dialog-mutation';
import {
  Dialog,
  DialogContent,
  DialogHero,
} from '@/components/ui/dialog';
import { FormDialogFooter } from '@/components/ui/form-dialog-footer';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import type { PatientDetail } from './types';

/**
 * Patient create + edit form. Mirrors the legacy admin's modal:
 *   resources/views/admin/patients/{create,edit}.blade.php
 *
 * Server contract — POST /api/patients or PUT /api/patients/{id}:
 *   { name*, phone*, gender*, email?, dob?, address?, cnic?, old_phone? }
 *
 * Behaviour quirks honoured:
 *   • Create with a duplicate phone silently UPSERTS the existing patient
 *     (PatientService::create line 282). We surface a hint so the user
 *     understands they're not adding a fresh row.
 *   • Edit cascades the new name/phone/gender to all related Appointments
 *     and Leads (PatientService::update line 323-330). Edit form shows a
 *     subtle warning so users know the change isn't local.
 */

const schema = z.object({
  name: z.string().min(1, 'Name is required').max(255),
  phone: z.string().min(10, 'Phone must be at least 10 digits').max(20),
  gender: z.enum(['1', '2'], { errorMap: () => ({ message: 'Pick a gender' }) }),
  email: z.string().email('Invalid email').or(z.literal('')).optional(),
  dob: z.string().optional(),
  cnic: z.string().max(20).optional(),
});

type FormValues = z.infer<typeof schema>;

type Mode = 'create' | 'edit';

interface PatientFormDialogProps {
  mode: Mode;
  /** Required when mode === 'edit' */
  patientId?: number | string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Optional callback after successful create/edit (for nav transitions) */
  onSaved?: (patientId: number) => void;
}

export function PatientFormDialog({ mode, patientId, open, onOpenChange, onSaved }: PatientFormDialogProps) {
  const { user } = useAuth();
  // Mirrors legacy `@can('contact')` gating around the phone field in
  // resources/views/admin/patients/edit.blade.php. Users without the
  // `contact` permission can't read or modify a patient's phone number.
  // Create stays editable so a new patient can be added at all (the field
  // is required server-side); edit hides the input but keeps the existing
  // value in the submit body so the row's phone isn't wiped on save.
  const canSeePhone = !!user?.permissions?.includes('contact');
  const phoneEditable = mode === 'create' || canSeePhone;

  const detail = useQuery({
    queryKey: ['patients', 'detail', patientId],
    queryFn: () => api.get<{ patient: PatientDetail }>(`/api/patients/${patientId}`),
    enabled: open && mode === 'edit' && patientId != null,
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, dirtyFields },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { gender: '1' as const },
  });

  useEffect(() => {
    if (!open) return;
    if (mode === 'create') {
      reset({ gender: '1' as const });
    } else if (detail.data?.patient) {
      const p = detail.data.patient;
      reset({
        name: p.name ?? '',
        phone: p.phone ?? '',
        email: p.email ?? '',
        gender: (p.gender === 2 ? '2' : '1') as '1' | '2',
        dob: p.dob ?? '',
        cnic: p.cnic ?? '',
      });
    }
  }, [open, mode, detail.data, reset]);

  const submit = useFormDialogMutation<{ id?: number } | unknown, FormValues, FormValues>({
    mutationFn: (values) => {
      const body: Record<string, unknown> = {
        name: values.name,
        phone: values.phone,
        // PatientRequest expects `required|string|in:1,2` — send the zod
        // value verbatim ('1' or '2'). Casting to Number here was the
        // "gender must be a string" 422 bug.
        gender: values.gender,
        email: values.email || undefined,
        dob: values.dob || undefined,
        cnic: values.cnic || undefined,
      };
      // Preserve the old phone so the server can run its dedupe / cascade
      // logic correctly (PatientService line 302-307, 326-330).
      if (mode === 'edit' && detail.data?.patient.phone) {
        body.old_phone = detail.data.patient.phone;
      }
      return mode === 'create'
        ? api.post<{ id?: number }>('/api/patients', body)
        : api.put(`/api/patients/${patientId}`, body);
    },
    invalidateKeys: [
      ['patients', 'datatable'],
      ...(mode === 'edit' && patientId != null ? [['patients', 'detail', patientId]] : []),
    ],
    successMessage: mode === 'create' ? 'Patient created.' : 'Patient updated.',
    errorFallback: mode === 'create' ? 'Could not create patient' : 'Could not update patient',
    setError,
    onClose: () => onOpenChange(false),
    onSuccessExtra: (data) => {
      const newId = (data as { id?: number } | null)?.id;
      if (newId && onSaved) onSaved(newId);
    },
  });

  const isLoading = mode === 'edit' && detail.isLoading;
  const title = mode === 'create' ? 'Add a new patient' : 'Edit patient';

  // Surface the cascading-update warning only when the user actually
  // changed name / phone / gender on edit — those are the fields that
  // cascade to appointments + leads server-side.
  const cascadeWarn =
    mode === 'edit' && (dirtyFields.name || dirtyFields.phone || dirtyFields.gender);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl p-0 overflow-hidden">
        <DialogHero
          icon={UserRound}
          title={title}
          description={mode === 'create' ? 'Capture a new patient record.' : 'Update patient details.'}
        />

        {isLoading ? (
          <div className="flex items-center justify-center px-5 py-10 text-fg-muted text-[13px]">
            <Loader2 className="size-4 animate-spin mr-2" /> Loading patient…
          </div>
        ) : (
          <>
            <form onSubmit={handleSubmit((v) => submit.mutate(v))} className="max-h-[70vh] overflow-y-auto px-5 py-4 space-y-3" noValidate>
              {mode === 'create' && (
                <div className="flex gap-2 rounded-lg bg-info-soft px-3 py-2 text-[11.5px] text-info ring-1 ring-inset ring-info/20">
                  <Info className="size-3.5 shrink-0 mt-0.5" />
                  <span>If a patient with this phone already exists, the form will <strong>update that record</strong> instead of creating a duplicate.</span>
                </div>
              )}

              {cascadeWarn && (
                <div className="flex gap-2 rounded-lg bg-warning-soft px-3 py-2 text-[11.5px] text-warning ring-1 ring-inset ring-warning/20">
                  <Info className="size-3.5 shrink-0 mt-0.5" />
                  <span>Changing name / phone / gender will sync to <strong>all this patient's appointments and leads</strong>.</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-x-3 gap-y-2 sm:grid-cols-2">
                <FormField label="Full name" required error={errors.name?.message}>
                  <Input {...register('name')} placeholder="e.g. Sara Khan" autoComplete="name" className="h-9" />
                </FormField>
                {phoneEditable ? (
                  <FormField label="Phone" required error={errors.phone?.message}>
                    <Input {...register('phone')} placeholder="0314 115 0209" inputMode="tel" autoComplete="tel" className="h-9" />
                  </FormField>
                ) : (
                  <FormField label="Phone">
                    {/* Hidden input keeps the existing value in the submit
                        body so the save doesn't wipe the row's phone. */}
                    <input type="hidden" {...register('phone')} />
                    <div className="flex h-9 items-center rounded-md border border-hairline bg-elevated px-3 text-[12.5px] italic text-fg-subtle">
                      Hidden — requires the <code className="px-1">contact</code> permission to view or edit.
                    </div>
                  </FormField>
                )}
                <FormField label="Gender" required error={errors.gender?.message}>
                  <Select {...register('gender')} className="h-9">
                    <option value="1">Male</option>
                    <option value="2">Female</option>
                  </Select>
                </FormField>
                <FormField label="Email" error={errors.email?.message}>
                  <Input {...register('email')} type="email" placeholder="optional" autoComplete="email" className="h-9" />
                </FormField>
                <FormField label="Date of birth" error={errors.dob?.message}>
                  <Input {...register('dob')} type="date" className="h-9" />
                </FormField>
                <FormField label="CNIC" error={errors.cnic?.message}>
                  <Input {...register('cnic')} placeholder="xxxxx-xxxxxxx-x" className="h-9" />
                </FormField>
              </div>
            </form>

            <FormDialogFooter
              mode={mode}
              isSubmitting={submit.isPending}
              submitLabel={mode === 'create' ? 'Create patient' : 'Save changes'}
              onCancel={() => onOpenChange(false)}
              onSubmit={handleSubmit((v) => submit.mutate(v))}
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
