import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import type { EmployeeDetail, EmployeeFormPayload } from './employee-types';

/**
 * HR employee form — big enough (20+ fields) that a modal would feel
 * cramped. Dedicated page with sticky header/footer, same pattern as
 * role edit.
 *
 * Wire:
 *   POST  /api/hr/employees          — password required
 *   GET   /api/hr/employees/{id}     — hydrates edit
 *   PATCH /api/hr/employees/{id}     — password is nullable
 *
 * NB: department_id / designation_id / reporting_manager_id / location_ids
 * are fk references. The API surface doesn't expose list endpoints yet, so
 * they're rendered as numeric inputs with helper copy. When lookups ship,
 * swap the `IdField`s for ComboPicker wrappers.
 */

const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&#])[A-Za-z\d@$!%*?&#]{8,}$/;

const buildSchema = (mode: 'create' | 'edit') =>
  z
    .object({
      // users table
      name: z.string().min(1, 'Name is required').max(255),
      email: z.string().email('Invalid email').max(255),
      password: z.string().optional().default(''),
      phone: z.string().max(50).optional().default(''),
      cnic: z.string().max(50).optional().default(''),
      dob: z.string().optional().default(''),
      gender: z.union([z.literal('1'), z.literal('2')], {
        errorMap: () => ({ message: 'Gender is required' }),
      }),
      address: z.string().max(500).optional().default(''),
      user_type_id: z.string().optional().default(''),

      // employee details
      department_id: z.string().optional().default(''),
      designation_id: z.string().optional().default(''),
      reporting_manager_id: z.string().optional().default(''),
      hire_date: z.string().default(''),
      employment_type: z.enum(['full_time', 'part_time', 'contract']).default('full_time'),
      shift_hours: z.string().default(''),
      salary: z.string().optional().default(''),
      bank_name: z.string().max(255).optional().default(''),
      bank_account_number: z.string().max(255).optional().default(''),
      tax_id: z.string().max(255).optional().default(''),
      emergency_contact_name: z.string().max(255).optional().default(''),
      emergency_contact_phone: z.string().max(50).optional().default(''),
      emergency_contact_relation: z.string().max(100).optional().default(''),

      // locations — CSV of ids so it fits a single text input
      location_ids: z.string().optional().default(''),
    })
    .superRefine((v, ctx) => {
      if (mode === 'create') {
        if (!v.password || v.password.length < 8) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['password'], message: 'Password must be at least 8 characters' });
        } else if (!PASSWORD_REGEX.test(v.password)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['password'], message: 'Needs upper, lower, digit, and one of @$!%*?&#' });
        }
        if (!v.phone || v.phone.trim().length === 0) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['phone'], message: 'Phone is required' });
        }
        if (!v.hire_date) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['hire_date'], message: 'Hire date is required' });
        }
        if (!v.shift_hours) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['shift_hours'], message: 'Shift hours are required' });
        }
      }
      if (v.shift_hours) {
        const n = Number(v.shift_hours);
        if (!Number.isFinite(n) || n <= 0 || n > 24) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['shift_hours'], message: 'Must be between 0 and 24' });
        }
      }
      if (v.salary) {
        const n = Number(v.salary);
        if (!Number.isFinite(n) || n < 0 || n > 10_000_000) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['salary'], message: 'Must be between 0 and 10,000,000' });
        }
      }
    });

type Values = z.infer<ReturnType<typeof buildSchema>>;

interface EmployeeFormProps {
  mode: 'create' | 'edit';
  userId?: number;
}

export function EmployeeForm({ mode, userId }: EmployeeFormProps) {
  const navigate = useNavigate();
  const qc = useQueryClient();

  const detail = useQuery({
    queryKey: ['hr-employees', 'detail', userId],
    queryFn: () => api.get<EmployeeDetail>(`/api/hr/employees/${userId}`),
    enabled: mode === 'edit' && userId != null,
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(buildSchema(mode)) as unknown as import('react-hook-form').Resolver<Values>,
    defaultValues: {
      name: '',
      email: '',
      password: '',
      phone: '',
      cnic: '',
      dob: '',
      gender: '1',
      address: '',
      user_type_id: '',
      department_id: '',
      designation_id: '',
      reporting_manager_id: '',
      hire_date: '',
      employment_type: 'full_time',
      shift_hours: '',
      salary: '',
      bank_name: '',
      bank_account_number: '',
      tax_id: '',
      emergency_contact_name: '',
      emergency_contact_phone: '',
      emergency_contact_relation: '',
      location_ids: '',
    },
  });

  useEffect(() => {
    if (mode === 'create' || !detail.data) return;
    const d = detail.data;
    const p = d.personal_information;
    const e = d.employment_details;
    const ec = d.emergency_contact;
    reset({
      name: p.name ?? '',
      email: p.email ?? '',
      password: '',
      phone: p.phone ?? '',
      cnic: p.cnic ?? '',
      dob: p.dob ? p.dob.slice(0, 10) : '',
      gender: p.gender === 2 ? '2' : '1',
      address: p.address ?? '',
      user_type_id: p.user_type_id != null ? String(p.user_type_id) : '',
      department_id: e.department?.id != null ? String(e.department.id) : '',
      designation_id: e.designation?.id != null ? String(e.designation.id) : '',
      reporting_manager_id: e.manager?.id != null ? String(e.manager.id) : '',
      hire_date: e.hire_date ? e.hire_date.slice(0, 10) : '',
      employment_type: e.employment_type ?? 'full_time',
      shift_hours: e.shift_hours != null ? String(e.shift_hours) : '',
      salary: e.salary != null ? String(e.salary) : '',
      bank_name: e.bank_name ?? '',
      bank_account_number: '',
      tax_id: e.tax_id ?? '',
      emergency_contact_name: ec?.name ?? '',
      emergency_contact_phone: ec?.phone ?? '',
      emergency_contact_relation: ec?.relation ?? '',
      location_ids: (e.locations ?? []).map((l) => l.id).join(','),
    });
  }, [mode, detail.data, reset]);

  const submit = useMutation({
    mutationFn: (values: Values) => {
      const body = buildPayload(values);
      if (mode === 'create') {
        return api.post<EmployeeDetail>('/api/hr/employees', body);
      }
      return api.patch<EmployeeDetail>(`/api/hr/employees/${userId}`, body);
    },
    onSuccess: () => {
      toast.success(mode === 'create' ? 'Employee created' : 'Employee updated');
      qc.invalidateQueries({ queryKey: ['hr-employees', 'datatable'] });
      if (mode === 'edit' && userId != null) {
        qc.invalidateQueries({ queryKey: ['hr-employees', 'detail', userId] });
      }
      navigate('/hr/employees');
    },
    onError: (err) => {
      toast.error(
        (err as Error).message ||
          (mode === 'create' ? 'Could not create employee' : 'Could not update employee'),
      );
    },
  });

  const onSubmit = async (values: Values) => {
    try {
      await submit.mutateAsync(values);
    } catch (err) {
      if (err instanceof ApiError) {
        for (const [field, messages] of Object.entries(err.fieldErrors)) {
          const key = field.split('.')[0] as keyof Values;
          if (key in values) {
            setError(key, { message: messages[0] });
          }
        }
      }
    }
  };

  const title =
    mode === 'create'
      ? 'Add an employee'
      : detail.data?.personal_information?.name
        ? `Edit ${detail.data.personal_information.name}`
        : 'Edit employee';
  const primaryLabel = mode === 'create' ? 'Create employee' : 'Save changes';

  if (mode === 'edit' && detail.isLoading) {
    return (
      <div className="mx-auto max-w-[1100px] space-y-4 px-4 py-5 sm:px-6 lg:px-8">
        <Skeleton className="h-8 w-60" />
        <Card className="p-5"><Skeleton className="h-96 w-full" /></Card>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex min-h-[calc(100vh-48px)] flex-col">
      <div className="sticky top-0 z-20 border-b border-hairline bg-surface/85 backdrop-blur supports-[backdrop-filter]:bg-surface/70">
        <div className="mx-auto flex max-w-[1100px] items-center gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <button type="button" onClick={() => navigate('/hr/employees')} className="inline-flex items-center gap-1 text-[12.5px] text-fg-muted transition-colors hover:text-fg">
            <ArrowLeft className="size-3.5" /> Employees
          </button>
          <div className="mx-1 h-4 w-px bg-hairline" aria-hidden />
          <h1 className="truncate text-[15px] font-semibold text-fg">{title}</h1>
          <div className="ml-auto flex items-center gap-1.5">
            <Button type="button" variant="secondary" size="sm" onClick={() => navigate('/hr/employees')}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="size-4 animate-spin" />}
              {primaryLabel}
            </Button>
          </div>
        </div>
      </div>

      <div className="mx-auto w-full max-w-[1100px] flex-1 space-y-4 px-4 py-5 sm:px-6 lg:px-8">
        <Section title="Profile">
          <Grid>
            <Field label="Full name" required error={errors.name?.message}>
              <Input {...register('name')} className="h-9" />
            </Field>
            <Field label="Email" required error={errors.email?.message}>
              <Input {...register('email')} type="email" className="h-9" disabled={mode === 'edit'} />
            </Field>
            <Field label="Phone" required={mode === 'create'} error={errors.phone?.message}>
              <Input {...register('phone')} inputMode="tel" className="h-9" />
            </Field>
            <Field label="Gender" required error={errors.gender?.message}>
              <Select {...register('gender')} className="h-9">
                <option value="1">Male</option>
                <option value="2">Female</option>
              </Select>
            </Field>
            <Field label="Date of birth" error={errors.dob?.message}>
              <Input {...register('dob')} type="date" className="h-9" />
            </Field>
            <Field label="CNIC" error={errors.cnic?.message}>
              <Input {...register('cnic')} className="h-9" />
            </Field>
            <Field label="Address" error={errors.address?.message} className="sm:col-span-2">
              <Input {...register('address')} className="h-9" />
            </Field>
            <Field label="User type id" hint="2 = application user, 5 = practitioner (leave blank otherwise)">
              <Input {...register('user_type_id')} type="number" className="h-9 nums-tabular" />
            </Field>
            {mode === 'create' && (
              <Field
                label="Password"
                required
                error={errors.password?.message}
                className="sm:col-span-2"
                hint="8+ chars with upper, lower, digit, and one of @$!%*?&#"
              >
                <Input {...register('password')} type="password" autoComplete="new-password" className="h-9" />
              </Field>
            )}
          </Grid>
        </Section>

        <Section title="Employment">
          <Grid>
            <Field label="Department id" hint="Numeric id — lookup API pending" error={errors.department_id?.message}>
              <Input {...register('department_id')} type="number" className="h-9 nums-tabular" />
            </Field>
            <Field label="Designation id" hint="Numeric id — lookup API pending" error={errors.designation_id?.message}>
              <Input {...register('designation_id')} type="number" className="h-9 nums-tabular" />
            </Field>
            <Field label="Reporting manager id" hint="User id of manager" error={errors.reporting_manager_id?.message}>
              <Input {...register('reporting_manager_id')} type="number" className="h-9 nums-tabular" />
            </Field>
            <Field label="Hire date" required={mode === 'create'} error={errors.hire_date?.message}>
              <Input {...register('hire_date')} type="date" className="h-9" />
            </Field>
            <Field label="Employment type" error={errors.employment_type?.message}>
              <Select {...register('employment_type')} className="h-9">
                <option value="full_time">Full time</option>
                <option value="part_time">Part time</option>
                <option value="contract">Contract</option>
              </Select>
            </Field>
            <Field label="Shift hours" required={mode === 'create'} error={errors.shift_hours?.message} hint="0 < hours ≤ 24">
              <Input {...register('shift_hours')} type="number" step="0.25" className="h-9 nums-tabular" />
            </Field>
            <Field label="Location ids" hint="Comma-separated location ids, e.g. 1,3,7" error={errors.location_ids?.message} className="sm:col-span-2">
              <Input {...register('location_ids')} className="h-9 nums-tabular" />
            </Field>
          </Grid>
        </Section>

        <Section title="Compensation">
          <Grid>
            <Field label="Salary" error={errors.salary?.message}>
              <Input {...register('salary')} type="number" step="0.01" className="h-9 nums-tabular" />
            </Field>
            <Field label="Tax id">
              <Input {...register('tax_id')} className="h-9" />
            </Field>
            <Field label="Bank name">
              <Input {...register('bank_name')} className="h-9" />
            </Field>
            <Field
              label="Bank account number"
              hint={mode === 'edit' ? 'Leave blank to keep current (value is encrypted on the server).' : undefined}
            >
              <Input {...register('bank_account_number')} className="h-9 nums-tabular" />
            </Field>
          </Grid>
        </Section>

        <Section title="Emergency contact">
          <Grid>
            <Field label="Name">
              <Input {...register('emergency_contact_name')} className="h-9" />
            </Field>
            <Field label="Phone">
              <Input {...register('emergency_contact_phone')} inputMode="tel" className="h-9" />
            </Field>
            <Field label="Relation">
              <Input {...register('emergency_contact_relation')} className="h-9" />
            </Field>
          </Grid>
        </Section>
      </div>

      <div className="sticky bottom-0 z-10 border-t border-hairline bg-elevated/90 backdrop-blur supports-[backdrop-filter]:bg-elevated/70">
        <div className="mx-auto flex max-w-[1100px] items-center justify-end gap-1.5 px-4 py-2.5 sm:px-6 lg:px-8">
          <Button type="button" variant="secondary" size="sm" onClick={() => navigate('/hr/employees')}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="size-4 animate-spin" />}
            {primaryLabel}
          </Button>
        </div>
      </div>
    </form>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="p-4 sm:p-5">
      <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">{title}</h2>
      {children}
    </Card>
  );
}

function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">{children}</div>;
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
        {required && <span className="text-danger" aria-hidden>*</span>}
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

function buildPayload(v: Values): EmployeeFormPayload {
  const toNumberOrUndef = (s: string) => (s && !Number.isNaN(Number(s)) ? Number(s) : undefined);
  const locationIds = v.location_ids
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => Number(s))
    .filter((n) => Number.isFinite(n));

  return {
    name: v.name,
    email: v.email,
    password: v.password || undefined,
    phone: v.phone || undefined,
    cnic: v.cnic || undefined,
    dob: v.dob || undefined,
    gender: v.gender === '2' ? 2 : 1,
    address: v.address || undefined,
    user_type_id: toNumberOrUndef(v.user_type_id),

    department_id: toNumberOrUndef(v.department_id),
    designation_id: toNumberOrUndef(v.designation_id),
    reporting_manager_id: toNumberOrUndef(v.reporting_manager_id),
    hire_date: v.hire_date || undefined,
    employment_type: v.employment_type,
    shift_hours: toNumberOrUndef(v.shift_hours),
    salary: toNumberOrUndef(v.salary),
    bank_name: v.bank_name || undefined,
    bank_account_number: v.bank_account_number || undefined,
    tax_id: v.tax_id || undefined,
    emergency_contact_name: v.emergency_contact_name || undefined,
    emergency_contact_phone: v.emergency_contact_phone || undefined,
    emergency_contact_relation: v.emergency_contact_relation || undefined,

    location_ids: locationIds.length > 0 ? locationIds : undefined,
  };
}
