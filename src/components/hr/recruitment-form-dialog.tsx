import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Calendar, Clock, Paperclip, UserPlus, X } from 'lucide-react';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { maybeCompressImage } from '@/lib/image-compress';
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
import type { RecruitmentCandidate } from './recruitment-types';

/**
 * Create / edit a recruitment candidate.
 *
 *   POST   /api/hr/recruitment           (multipart — includes first interview fields)
 *   PATCH  /api/hr/recruitment/{id}      (multipart — sent as POST with _method=PATCH
 *                                         when a file is attached; otherwise JSON PATCH)
 *
 * Lookups:
 *   - designations: /api/hr/designations
 *   - locations:    piggy-back /api/users/datatable filter_values.locations
 *   - cities:       piggy-back /api/leads/datatable filter_values.cities
 *   - interviewers: /api/users/datatable search
 */

interface Props {
  mode: 'create' | 'edit';
  candidateId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const baseSchema = {
  name: z.string().trim().min(1, 'Name is required').max(255),
  email: z.string().trim().email('Invalid email').max(255).optional().or(z.literal('')),
  phone: z.string().trim().max(50).optional().or(z.literal('')),
  designation_id: z.string().min(1, 'Designation is required'),
  city_id: z.string().min(1, 'City is required'),
  location_id: z.string().min(1, 'Location is required'),
  notes: z.string().max(2000).optional().or(z.literal('')),
};

const createSchema = z.object({
  ...baseSchema,
  interview_type: z.enum(['ceo', 'director', 'hr']),
  interviewer_id: z.string().min(1, 'Interviewer is required'),
  interview_date: z.string().min(1, 'Interview date is required'),
  interview_time: z.string().min(1, 'Interview time is required'),
});

const updateSchema = z.object(baseSchema);

type CreateValues = z.infer<typeof createSchema>;
type UpdateValues = z.infer<typeof updateSchema>;

export function RecruitmentFormDialog({ mode, candidateId, open, onOpenChange }: Props) {
  const [cvFile, setCvFile] = useState<File | null>(null);

  // Lookups
  const designations = useQuery({
    queryKey: ['hr-designations', 'lookup'],
    queryFn: () =>
      api.get<Array<{ id: number; name: string; active?: boolean }>>('/api/hr/designations'),
    enabled: open,
    staleTime: 5 * 60 * 1000,
  });

  const usersPull = useQuery({
    queryKey: ['hr-recruitment', 'users-locations-lookup'],
    queryFn: () =>
      api.post<{ filter_values?: { locations?: Record<string, string> } }>(
        '/api/users/datatable',
        { pagination: { page: 1, perpage: 1 } },
        { raw: true },
      ),
    enabled: open,
    staleTime: 10 * 60 * 1000,
  });

  const leadsPull = useQuery({
    queryKey: ['hr-recruitment', 'leads-cities-lookup'],
    queryFn: () =>
      api.post<{ filter_values?: { cities?: Record<string, string> } }>(
        '/api/leads/datatable',
        { pagination: { page: 1, perpage: 1 } },
        { raw: true },
      ),
    enabled: open,
    staleTime: 10 * 60 * 1000,
  });

  // Interviewers — same endpoint as locations but fetch enough rows to cover
  // the typical hiring-panel list. Small perpage since UI is a dropdown.
  const interviewers = useQuery({
    queryKey: ['hr-recruitment', 'interviewers'],
    queryFn: () =>
      api.post<{ data: Array<{ id: number; name: string }> }>(
        '/api/users/datatable',
        { pagination: { page: 1, perpage: 200 } },
        { raw: true },
      ),
    enabled: open && mode === 'create',
    staleTime: 10 * 60 * 1000,
  });

  const existing = useQuery({
    queryKey: ['hr-recruitment', 'detail', candidateId],
    queryFn: () => api.get<RecruitmentCandidate>(`/api/hr/recruitment/${candidateId}`),
    enabled: open && mode === 'edit' && !!candidateId,
  });

  const schema = mode === 'create' ? createSchema : updateSchema;
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm<CreateValues | UpdateValues>({
    resolver: zodResolver(schema) as never,
    defaultValues: {
      name: '',
      email: '',
      phone: '',
      designation_id: '',
      city_id: '',
      location_id: '',
      notes: '',
      ...(mode === 'create'
        ? { interview_type: 'hr', interviewer_id: '', interview_date: '', interview_time: '' }
        : {}),
    } as never,
  });

  // Seed edit form when data arrives
  useEffect(() => {
    if (mode !== 'edit' || !existing.data) return;
    const c = existing.data;
    reset({
      name: c.name ?? '',
      email: c.email ?? '',
      phone: c.phone ?? '',
      designation_id: c.designation ? String(c.designation.id) : '',
      city_id: c.city ? String(c.city.id) : '',
      location_id: c.location ? String(c.location.id) : '',
      notes: c.notes ?? '',
    });
  }, [mode, existing.data, reset]);

  useEffect(() => {
    if (!open) {
      setCvFile(null);
      reset();
    }
  }, [open, reset]);

  const locationOptions = useMemo(() => {
    const raw = usersPull.data?.filter_values?.locations ?? {};
    return Object.entries(raw).map(([id, name]) => ({ id: String(id), name: String(name) }));
  }, [usersPull.data]);
  const cityOptions = useMemo(() => {
    const raw = leadsPull.data?.filter_values?.cities ?? {};
    return Object.entries(raw).map(([id, name]) => ({ id: String(id), name: String(name) }));
  }, [leadsPull.data]);
  const interviewerOptions = (interviewers.data?.data ?? []).map((u) => ({
    id: String(u.id),
    name: u.name,
  }));

  const mutation = useFormDialogMutation<RecruitmentCandidate, CreateValues | UpdateValues, CreateValues | UpdateValues>({
    mutationFn: async (v) => {
      const fd = new FormData();
      fd.append('name', v.name);
      if (v.email) fd.append('email', v.email);
      if (v.phone) fd.append('phone', v.phone);
      fd.append('designation_id', v.designation_id);
      fd.append('city_id', v.city_id);
      fd.append('location_id', v.location_id);
      if (v.notes) fd.append('notes', v.notes);
      // Most CVs are PDFs (helper passes through), but scanned CVs do
      // come in as JPEGs and benefit from compression. Safe to wrap
      // regardless of input format.
      if (cvFile) fd.append('cv', await maybeCompressImage(cvFile));

      if (mode === 'create') {
        const cv = v as CreateValues;
        fd.append('interview_type', cv.interview_type);
        fd.append('interviewer_id', cv.interviewer_id);
        fd.append('interview_date', `${cv.interview_date} ${cv.interview_time}`);
        return api.post<RecruitmentCandidate>('/api/hr/recruitment', fd);
      }
      // PATCH with multipart — Laravel needs _method override.
      fd.append('_method', 'PATCH');
      return api.post<RecruitmentCandidate>(`/api/hr/recruitment/${candidateId}`, fd);
    },
    invalidateKeys: [['hr-recruitment']],
    successMessage: mode === 'create' ? 'Candidate added.' : 'Candidate updated.',
    errorFallback: 'Could not save candidate',
    setError,
    onClose: () => onOpenChange(false),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHero
          icon={UserPlus}
          title={mode === 'create' ? 'Add candidate' : 'Edit candidate'}
          description={mode === 'create'
            ? 'New candidates are created with a first interview already scheduled.'
            : 'Update candidate details. Leave CV empty to keep the existing file.'}
        />

        <form
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
          className="max-h-[70vh] overflow-y-auto px-5 py-4 space-y-3"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label="Name" error={errors.name?.message} required>
              <Input {...register('name')} />
            </FormField>
            <FormField label="Email" error={errors.email?.message}>
              <Input type="email" {...register('email')} />
            </FormField>
            <FormField label="Phone" error={errors.phone?.message}>
              <Input {...register('phone')} />
            </FormField>
            <FormField label="Designation" error={errors.designation_id?.message} required>
              <Select {...register('designation_id')} placeholder="Select designation…">
                <option value="">Select designation…</option>
                {(designations.data ?? []).map((d) => (
                  <option key={d.id} value={String(d.id)}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="City" error={errors.city_id?.message} required>
              <Select {...register('city_id')} placeholder="Select city…">
                <option value="">Select city…</option>
                {cityOptions.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Location" error={errors.location_id?.message} required>
              <Select {...register('location_id')} placeholder="Select location…">
                <option value="">Select location…</option>
                {locationOptions.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          <FormField label="Notes" error={errors.notes?.message}>
            <textarea
              {...register('notes')}
              rows={3}
              className="w-full resize-none rounded-lg bg-elevated px-3 py-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            />
          </FormField>

          <FormField
            label="CV (pdf / doc / docx, max 5MB)"
            description={
              mode === 'edit' && existing.data?.has_cv && !cvFile
                ? 'CV on file — upload a new one to replace it.'
                : undefined
            }
          >
            <CvFileInput file={cvFile} onChange={setCvFile} />
          </FormField>

          {mode === 'create' && (
            <div className="rounded-lg bg-surface/50 p-3 ring-1 ring-inset ring-hairline">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                First interview
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FormField
                  label="Type"
                  error={(errors as Partial<Record<keyof CreateValues, { message?: string }>>).interview_type?.message}
                  required
                >
                  <Select {...register('interview_type' as never)}>
                    <option value="ceo">CEO</option>
                    <option value="director">Director</option>
                    <option value="hr">HR</option>
                  </Select>
                </FormField>
                <FormField
                  label="Interviewer"
                  error={(errors as Partial<Record<keyof CreateValues, { message?: string }>>).interviewer_id?.message}
                  required
                >
                  <Select {...register('interviewer_id' as never)} placeholder="Select interviewer…">
                    <option value="">Select interviewer…</option>
                    {interviewerOptions.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField
                  label="Date & time"
                  error={
                    (errors as Partial<Record<keyof CreateValues, { message?: string }>>).interview_date?.message ||
                    (errors as Partial<Record<keyof CreateValues, { message?: string }>>).interview_time?.message
                  }
                  required
                  className="sm:col-span-2"
                >
                  <div className="flex min-w-0 gap-2">
                    <IconInput icon={Calendar} type="date" {...register('interview_date' as never)} />
                    <IconInput icon={Clock} type="time" {...register('interview_time' as never)} />
                  </div>
                </FormField>
              </div>
            </div>
          )}
        </form>

        <FormDialogFooter
          isSubmitting={mutation.isPending}
          isDirty={isDirty}
          onCancel={() => onOpenChange(false)}
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
          submitLabel={mode === 'create' ? 'Add candidate' : 'Save changes'}
        />
      </DialogContent>
    </Dialog>
  );
}

const IconInput = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement> & { icon: typeof Calendar }
>(({ icon: Icon, className, ...props }, ref) => (
  <div className="relative min-w-0 flex-1">
    <input
      ref={ref}
      {...props}
      className={cn(
        'no-native-picker-icon flex h-10 w-full rounded-lg bg-elevated pl-3 pr-8 py-2 text-sm text-fg ring-1 ring-inset ring-hairline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue',
        className,
      )}
    />
    <Icon className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
  </div>
));
IconInput.displayName = 'IconInput';

function CvFileInput({
  file,
  onChange,
}: {
  file: File | null;
  onChange: (f: File | null) => void;
}) {
  return (
    <div
      className={cn(
        'flex items-center gap-2 rounded-lg border border-dashed border-hairline bg-elevated px-3 py-2 text-[12.5px]',
      )}
    >
      <Paperclip className="size-3.5 text-fg-subtle" />
      {file ? (
        <>
          <span className="truncate text-fg">{file.name}</span>
          <button
            type="button"
            onClick={() => onChange(null)}
            className="ml-auto inline-flex size-5 items-center justify-center rounded text-fg-subtle hover:bg-surface hover:text-fg"
            aria-label="Remove file"
          >
            <X className="size-3" />
          </button>
        </>
      ) : (
        <label className="inline-flex w-full cursor-pointer items-center gap-2 text-fg-muted">
          <span>Click to attach CV…</span>
          <input
            type="file"
            accept=".pdf,.doc,.docx"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              onChange(f);
            }}
          />
        </label>
      )}
    </div>
  );
}
