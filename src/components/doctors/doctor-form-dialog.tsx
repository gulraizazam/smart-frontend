import { useEffect, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, Stethoscope } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/cn';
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
import type {
  DoctorCreateLookup,
  DoctorEditLookup,
  DoctorFormPayload,
} from './types';

/**
 * Create / edit a doctor — mirrors DoctorRequest validation rules.
 *
 *   POST /api/doctors   { name, email, phone, gender, password, roles?, user_type_id?, can_perform_consultation? }
 *   PUT  /api/doctors/{id}   (same, minus password)
 *
 * `roles` is optional server-side, so this form also accepts zero roles.
 * Password is create-only. The `can_perform_consultation` checkbox is the
 * only doctor-specific affordance vs the users module.
 */

const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&#])[A-Za-z\d@$!%*?&#]{8,}$/;

const buildSchema = (mode: 'create' | 'edit') =>
  z
    .object({
      name: z.string().min(1, 'Name is required').max(255),
      email: z.string().email('Invalid email'),
      phone: z.string().min(1, 'Phone is required').max(20),
      gender: z.union([z.literal('1'), z.literal('2')], {
        errorMap: () => ({ message: 'Gender is required' }),
      }),
      user_type_id: z.string().default(''),
      password: z.string().optional().default(''),
      roles: z.array(z.number().int().positive()).default([]),
      can_perform_consultation: z.union([z.literal('0'), z.literal('1')]).default('0'),
    })
    .superRefine((v, ctx) => {
      if (mode === 'create') {
        if (!v.password || v.password.length < 8) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['password'],
            message: 'Password must be at least 8 characters',
          });
        } else if (!PASSWORD_REGEX.test(v.password)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['password'],
            message: 'Needs upper, lower, digit, and one of @$!%*?&#',
          });
        }
      }
    });

type FormValues = {
  name: string;
  email: string;
  phone: string;
  gender: '1' | '2';
  user_type_id: string;
  password: string;
  roles: number[];
  can_perform_consultation: '0' | '1';
};

interface DoctorFormDialogProps {
  mode: 'create' | 'edit';
  doctorId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function DoctorFormDialog({ mode, doctorId, open, onOpenChange }: DoctorFormDialogProps) {
  const qc = useQueryClient();

  const createLookup = useQuery({
    queryKey: ['doctors', 'create-lookup'],
    queryFn: () => api.get<DoctorCreateLookup>('/api/doctors/create'),
    enabled: open && mode === 'create',
    staleTime: 60_000,
  });

  const editLookup = useQuery({
    queryKey: ['doctors', 'edit-lookup', doctorId],
    queryFn: () => api.get<DoctorEditLookup>(`/api/doctors/${doctorId}/edit`),
    enabled: open && mode === 'edit' && doctorId != null,
  });

  const schema = useMemo(() => buildSchema(mode), [mode]);

  const {
    register,
    handleSubmit,
    control,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    // zod's default() on optional/union gives cross-generic noise in RHF;
    // casting here keeps the resolver happy without changing runtime.
    resolver: zodResolver(schema) as unknown as import('react-hook-form').Resolver<FormValues>,
    defaultValues: {
      name: '',
      email: '',
      phone: '',
      gender: '1',
      user_type_id: '',
      password: '',
      roles: [],
      can_perform_consultation: '0',
    },
  });

  useEffect(() => {
    if (!open) return;
    if (mode === 'create') {
      reset({
        name: '',
        email: '',
        phone: '',
        gender: '1',
        user_type_id: '',
        password: '',
        roles: [],
        can_perform_consultation: '0',
      });
      return;
    }
    if (!editLookup.data) return;
    const { user, user_roles } = editLookup.data;
    reset({
      name: user.name ?? '',
      email: user.email ?? '',
      phone: user.phone ?? '',
      // Server stores gender as tinyint; normalise either the numeric or
      // stringified form (defensive) to the form's '1'|'2' union.
      gender: String(user.gender ?? '1') === '2' ? '2' : '1',
      user_type_id: user.user_type_id != null ? String(user.user_type_id) : '',
      password: '',
      roles: user_roles ?? [],
      can_perform_consultation: user.can_perform_consultation === 1 ? '1' : '0',
    });
  }, [open, mode, editLookup.data, reset]);

  // Filter roles to the clinical set. The backend returns every role in the
  // account because the roles table has no scope/type column — that's the
  // real fix, but until a `role.scope` (or similar) lands we keep the dropdown
  // useful by pattern-matching names. On edit we also keep any role id that's
  // *already assigned* to the doctor so editing never silently drops a role
  // the operator intentionally granted in the legacy admin.
  //
  // TODO(backend): scope `/api/doctors/create` + `/edit` to clinical roles
  // via a dedicated column or a config-driven allowlist.
  const roleOptions = useMemo(() => {
    const raw =
      mode === 'create' ? createLookup.data?.roles : editLookup.data?.roles;
    if (!raw) return [] as Array<{ id: number; name: string }>;

    const assignedIds = new Set(editLookup.data?.user_roles ?? []);
    const keepAssigned = mode === 'edit';

    return Object.entries(raw)
      .map(([id, name]) => ({ id: Number(id), name: String(name) }))
      .filter(
        (r) => isClinicalRole(r.name) || (keepAssigned && assignedIds.has(r.id)),
      );
  }, [mode, createLookup.data, editLookup.data]);

  const userTypeOptions = useMemo(() => {
    const raw =
      mode === 'create' ? createLookup.data?.userstype : editLookup.data?.userstype;
    if (!raw) return [] as Array<{ id: string; name: string }>;
    return Object.entries(raw)
      .filter(([id]) => id !== '')
      .map(([id, name]) => ({ id, name: String(name) }));
  }, [mode, createLookup.data, editLookup.data]);

  const submit = useMutation({
    mutationFn: (values: FormValues) => {
      const body: DoctorFormPayload = {
        name: values.name,
        email: values.email,
        phone: values.phone,
        gender: values.gender,
        user_type_id: values.user_type_id ? Number(values.user_type_id) : undefined,
        roles: values.roles,
        can_perform_consultation: values.can_perform_consultation === '1' ? 1 : 0,
      };
      if (mode === 'create') {
        body.password = values.password;
        return api.post('/api/doctors', body);
      }
      return api.put(`/api/doctors/${doctorId}`, body);
    },
    onSuccess: () => {
      toast.success(mode === 'create' ? 'Doctor created' : 'Doctor updated');
      qc.invalidateQueries({ queryKey: ['doctors', 'datatable'] });
      if (mode === 'edit' && doctorId != null) {
        qc.invalidateQueries({ queryKey: ['doctors', 'edit-lookup', doctorId] });
      }
      onOpenChange(false);
    },
    onError: (err) => {
      toast.error(
        (err as Error).message ||
          (mode === 'create' ? 'Could not create doctor' : 'Could not update doctor'),
      );
    },
  });

  const onSubmit = async (values: FormValues) => {
    try {
      await submit.mutateAsync(values);
    } catch (err) {
      if (err instanceof ApiError) {
        for (const [field, messages] of Object.entries(err.fieldErrors)) {
          const key = field.split('.')[0] as keyof FormValues;
          if (key in values) {
            setError(key, { message: messages[0] });
          }
        }
      }
    }
  };

  const isLookupLoading =
    (mode === 'create' && createLookup.isLoading) ||
    (mode === 'edit' && editLookup.isLoading);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHero
          icon={Stethoscope}
          title={mode === 'create' ? 'Add a doctor' : 'Edit doctor'}
          description="Clinical users who can perform consultations and treatments."
        />

        {isLookupLoading ? (
          <div className="flex items-center justify-center py-10 text-fg-muted text-[13px]">
            <Loader2 className="size-4 animate-spin mr-2" /> Loading…
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="max-h-[70vh] overflow-y-auto px-5 py-4 space-y-3" noValidate>
            <div className="grid grid-cols-1 gap-x-3 gap-y-2 sm:grid-cols-2">
              <Field label="Full name" required error={errors.name?.message}>
                <Input {...register('name')} autoComplete="name" className="h-9" />
              </Field>
              <Field label="Email" required error={errors.email?.message}>
                <Input
                  {...register('email')}
                  type="email"
                  autoComplete="email"
                  className="h-9"
                  disabled={mode === 'edit'}
                />
              </Field>
              <Field label="Phone" required error={errors.phone?.message}>
                <Input {...register('phone')} inputMode="tel" autoComplete="tel" className="h-9" />
              </Field>
              <Field label="Gender" required error={errors.gender?.message}>
                <Select {...register('gender')} className="h-9">
                  <option value="1">Male</option>
                  <option value="2">Female</option>
                </Select>
              </Field>
              {userTypeOptions.length > 0 && (
                <Field label="User type" error={errors.user_type_id?.message}>
                  <Select {...register('user_type_id')} className="h-9">
                    <option value="">—</option>
                    {userTypeOptions.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              <Field label="Can perform consultation">
                <Select {...register('can_perform_consultation')} className="h-9">
                  <option value="0">No</option>
                  <option value="1">Yes</option>
                </Select>
              </Field>
              {mode === 'create' && (
                <Field
                  label="Password"
                  required
                  error={errors.password?.message}
                  className="sm:col-span-2"
                  hint="At least 8 characters with upper, lower, digit, and one of @$!%*?&#"
                >
                  <Input
                    {...register('password')}
                    type="password"
                    autoComplete="new-password"
                    className="h-9"
                  />
                </Field>
              )}
              <Field
                label="Roles"
                error={errors.roles?.message as string | undefined}
                className="sm:col-span-2"
                hint="Optional — assign one or more roles."
              >
                <Controller
                  control={control}
                  name="roles"
                  render={({ field }) => (
                    <MultiCheckbox
                      options={roleOptions}
                      value={field.value}
                      onChange={(ids) => field.onChange(ids)}
                    />
                  )}
                />
              </Field>
            </div>

            <DialogFooter className="-mx-5 -mb-4 mt-4 border-t border-hairline bg-surface/30 px-5 py-3">
              <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isSubmitting}>
                {isSubmitting && <Loader2 className="size-4 animate-spin" />}
                {mode === 'create' ? 'Create doctor' : 'Save changes'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  required,
  error,
  hint,
  children,
  className,
}: {
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('space-y-1', className)}>
      <Label className="flex items-center gap-1 text-[11.5px]">
        {label}
        {required && (
          <span className="text-danger" aria-hidden>
            *
          </span>
        )}
      </Label>
      {children}
      {error ? (
        <p role="alert" className="text-[11px] text-danger">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[11px] text-fg-subtle">{hint}</p>
      ) : null}
    </div>
  );
}

/**
 * Heuristic role filter — keep roles whose name hints at a clinical function.
 * Extend this regex when new clinical roles show up; the source of truth is
 * really the backend, so don't let this drift for too long. Case-insensitive.
 */
function isClinicalRole(name: string): boolean {
  return /\b(doctor|doctors|consultant|consultants|physician|physicians|practitioner|practitioners|medical|clinician|clinicians|nurse|nurses|therapist|therapists|dermatologist|surgeon|surgeons)\b/i.test(
    name,
  );
}

function MultiCheckbox({
  options,
  value,
  onChange,
}: {
  options: Array<{ id: number; name: string }>;
  value: number[];
  onChange: (next: number[]) => void;
}) {
  const selected = new Set(value);
  return (
    <div className="flex flex-wrap gap-1.5 rounded-lg bg-elevated p-2 ring-1 ring-inset ring-hairline">
      {options.length === 0 ? (
        <span className="text-[11.5px] text-fg-subtle italic">No roles available.</span>
      ) : (
        options.map((opt) => {
          const active = selected.has(opt.id);
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                const next = new Set(selected);
                if (active) next.delete(opt.id);
                else next.add(opt.id);
                onChange(Array.from(next));
              }}
              className={cn(
                'inline-flex items-center rounded-full px-3 py-1 text-[12px] font-medium ring-1 ring-inset transition-colors',
                active
                  ? 'bg-accent-cyan/10 text-accent-cyan ring-accent-cyan/40'
                  : 'bg-surface text-fg-muted ring-hairline hover:text-fg hover:ring-fg-subtle',
              )}
            >
              {opt.name}
            </button>
          );
        })
      )}
    </div>
  );
}
