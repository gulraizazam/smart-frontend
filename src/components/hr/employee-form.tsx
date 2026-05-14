import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, Camera, Check, Loader2, MapPin, Search, Trash2, Upload } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { initials } from '@/lib/format';
import { maybeCompressImage } from '@/lib/image-compress';
import { toast } from '@/lib/toast';
import { useFormDialogMutation } from '@/lib/use-form-dialog-mutation';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBox } from '@/components/ui/error-box';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import type { EmployeeDetail, EmployeeFormPayload } from './employee-types';

/**
 * HR employee form — big enough (20+ fields) that a modal would feel
 * cramped. Dedicated page with sticky header/footer, same pattern as
 * role edit.
 *
 * Wire:
 *   POST  /api/hr/employees                      — password required
 *   GET   /api/hr/employees/{id}                 — hydrates edit
 *   PATCH /api/hr/employees/{id}                 — password is nullable
 *   GET   /api/hr/employees/form-options         — dropdown lookups
 *
 * `form-options` returns { departments, designations, user_types, locations,
 * managers }. One round-trip so every picker can show a name instead of
 * a raw fk id. Designations carry `department_id` so they filter as the
 * department changes.
 */

const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&#])[A-Za-z\d@$!%*?&#]{8,}$/;

type LookupItem = { id: number; name: string };
type DesignationItem = LookupItem & { department_id: number | null };
type FormOptions = {
  departments: LookupItem[];
  designations: DesignationItem[];
  user_types: LookupItem[];
  locations: LookupItem[];
  managers: LookupItem[];
};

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

      // multi-select array of location ids
      location_ids: z.array(z.number()).default([]),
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

  const detail = useQuery({
    queryKey: ['hr-employees', 'detail', userId],
    queryFn: () => api.get<EmployeeDetail>(`/api/hr/employees/${userId}`),
    enabled: mode === 'edit' && userId != null,
  });

  // Lookup catalogue — small and changes infrequently, so we keep it cached
  // for the session.
  const options = useQuery({
    queryKey: ['hr-employees', 'form-options'],
    queryFn: () => api.get<FormOptions>('/api/hr/employees/form-options'),
    staleTime: 10 * 60 * 1000,
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    watch,
    setValue,
    control,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    // zod's default() on optional/union gives cross-generic noise in RHF;
    // casting here keeps the resolver happy without changing runtime.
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
      location_ids: [],
    },
  });

  // Prefill from the server payload exactly once per employee. The detail
  // query may refetch in the background (window focus, post-save
  // invalidation, etc.) and hand us a fresh `detail.data` reference with the
  // same content — re-running `reset()` then would blow away any in-flight
  // edits the user has typed. Track the id we've already prefilled and skip
  // subsequent runs unless the target employee actually changes.
  const prefilledFor = useRef<number | null>(null);
  useEffect(() => {
    if (mode === 'create' || !detail.data) return;
    if (userId != null && prefilledFor.current === userId) return;
    prefilledFor.current = userId ?? null;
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
      location_ids: (e.locations ?? []).map((l) => l.id),
    });
  }, [mode, userId, detail.data, reset]);

  const submit = useFormDialogMutation<EmployeeDetail, Values, Values>({
    mutationFn: (values) => {
      const body = buildPayload(values);
      if (mode === 'create') {
        return api.post<EmployeeDetail>('/api/hr/employees', body);
      }
      return api.patch<EmployeeDetail>(`/api/hr/employees/${userId}`, body);
    },
    invalidateKeys:
      mode === 'edit' && userId != null
        ? [['hr-employees', 'datatable'], ['hr-employees', 'detail', userId]]
        : [['hr-employees', 'datatable']],
    successMessage: mode === 'create' ? 'Employee created' : 'Employee updated',
    errorFallback: mode === 'create' ? 'Could not create employee' : 'Could not update employee',
    setError,
    onClose: () => navigate('/hr/employees'),
  });

  const onSubmit = (values: Values) => {
    submit.mutate(values);
  };

  const title =
    mode === 'create'
      ? 'Add an employee'
      : detail.data?.personal_information?.name
        ? `Edit ${detail.data.personal_information.name}`
        : 'Edit employee';
  const primaryLabel = mode === 'create' ? 'Create employee' : 'Save changes';

  // Designation list narrows once a department is picked. Keep the
  // unfiltered list as a fallback so editing an existing record whose
  // designation lives under a different department doesn't blank the field.
  const departmentId = watch('department_id');
  const designationId = watch('designation_id');
  const designations: DesignationItem[] = options.data?.designations ?? [];
  const filteredDesignations = useMemo(() => {
    if (!departmentId) return designations;
    const filtered = designations.filter(
      (d) => d.department_id != null && String(d.department_id) === departmentId,
    );
    return filtered.length > 0 ? filtered : designations;
  }, [departmentId, designations]);

  // If the user changes department such that the current designation no
  // longer fits, clear it so the form doesn't submit a mismatched pair.
  useEffect(() => {
    if (!departmentId || !designationId) return;
    const current = designations.find((d) => String(d.id) === designationId);
    if (current && current.department_id != null && String(current.department_id) !== departmentId) {
      setValue('designation_id', '', { shouldDirty: true });
    }
  }, [departmentId, designationId, designations, setValue]);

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
            <Button type="submit" size="sm" disabled={isSubmitting || submit.isPending}>
              {(isSubmitting || submit.isPending) && <Loader2 className="size-4 animate-spin" />}
              {primaryLabel}
            </Button>
          </div>
        </div>
      </div>

      <div className="mx-auto w-full max-w-[1100px] flex-1 space-y-4 px-4 py-5 sm:px-6 lg:px-8">
        {mode === 'edit' && userId != null && detail.data && (
          <AvatarUploader
            userId={userId}
            name={detail.data.personal_information.name}
            avatarUrl={detail.data.personal_information.avatar_url ?? null}
          />
        )}

        <Section title="Profile">
          <Grid>
            <FormField label="Full name" required error={errors.name?.message}>
              <Input {...register('name')} className="h-9" />
            </FormField>
            <FormField label="Email" required error={errors.email?.message}>
              <Input {...register('email')} type="email" className="h-9" disabled={mode === 'edit'} />
            </FormField>
            <FormField label="Phone" required={mode === 'create'} error={errors.phone?.message}>
              <Input {...register('phone')} inputMode="tel" className="h-9" />
            </FormField>
            <FormField label="Gender" required error={errors.gender?.message}>
              <Select {...register('gender')} className="h-9">
                <option value="1">Male</option>
                <option value="2">Female</option>
              </Select>
            </FormField>
            <FormField label="Date of birth" error={errors.dob?.message}>
              <Input {...register('dob')} type="date" className="h-9" />
            </FormField>
            <FormField label="CNIC" error={errors.cnic?.message}>
              <Input {...register('cnic')} className="h-9" />
            </FormField>
            <FormField label="Address" error={errors.address?.message} className="sm:col-span-2">
              <Input {...register('address')} className="h-9" />
            </FormField>
            <FormField label="User type" error={errors.user_type_id?.message}>
              <Select
                {...register('user_type_id')}
                className="h-9"
                clearable
                disabled={options.isLoading}
              >
                <option value="">{options.isLoading ? 'Loading…' : 'Select user type'}</option>
                {(options.data?.user_types ?? []).map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </Select>
            </FormField>
            {mode === 'create' && (
              <FormField
                label="Password"
                required
                error={errors.password?.message}
                className="sm:col-span-2"
                description="8+ chars with upper, lower, digit, and one of @$!%*?&#"
              >
                <Input {...register('password')} type="password" autoComplete="new-password" className="h-9" />
              </FormField>
            )}
          </Grid>
        </Section>

        <Section title="Employment">
          <Grid>
            <FormField label="Department" error={errors.department_id?.message}>
              <Select
                {...register('department_id')}
                className="h-9"
                clearable
                disabled={options.isLoading}
              >
                <option value="">{options.isLoading ? 'Loading…' : 'Select department'}</option>
                {(options.data?.departments ?? []).map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </Select>
            </FormField>
            <FormField
              label="Designation"
              error={errors.designation_id?.message}
              description={departmentId ? 'Filtered by selected department' : undefined}
            >
              <Select
                {...register('designation_id')}
                className="h-9"
                clearable
                disabled={options.isLoading}
              >
                <option value="">{options.isLoading ? 'Loading…' : 'Select designation'}</option>
                {filteredDesignations.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </Select>
            </FormField>
            <FormField label="Reporting manager" error={errors.reporting_manager_id?.message}>
              <Select
                {...register('reporting_manager_id')}
                className="h-9"
                clearable
                disabled={options.isLoading}
              >
                <option value="">{options.isLoading ? 'Loading…' : 'Select manager'}</option>
                {(options.data?.managers ?? []).map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </Select>
            </FormField>
            <FormField label="Hire date" required={mode === 'create'} error={errors.hire_date?.message}>
              <Input {...register('hire_date')} type="date" className="h-9" />
            </FormField>
            <FormField label="Employment type" error={errors.employment_type?.message}>
              <Select {...register('employment_type')} className="h-9">
                <option value="full_time">Full time</option>
                <option value="part_time">Part time</option>
                <option value="contract">Contract</option>
              </Select>
            </FormField>
            <FormField label="Shift hours" required={mode === 'create'} error={errors.shift_hours?.message} description="0 < hours ≤ 24">
              <Input {...register('shift_hours')} type="number" step="0.25" className="h-9 nums-tabular" />
            </FormField>
            <FormField
              label="Centres"
              error={(errors.location_ids as { message?: string } | undefined)?.message}
              className="sm:col-span-2"
            >
              <Controller
                control={control}
                name="location_ids"
                render={({ field }) => (
                  <LocationMultiSelect
                    options={options.data?.locations ?? []}
                    value={field.value ?? []}
                    onChange={field.onChange}
                    loading={options.isLoading}
                  />
                )}
              />
            </FormField>
          </Grid>
        </Section>

        <Section title="Compensation">
          <Grid>
            <FormField label="Salary" error={errors.salary?.message}>
              <Input {...register('salary')} type="number" step="0.01" className="h-9 nums-tabular" />
            </FormField>
            <FormField label="Tax id">
              <Input {...register('tax_id')} className="h-9" />
            </FormField>
            <FormField label="Bank name">
              <Input {...register('bank_name')} className="h-9" />
            </FormField>
            <FormField
              label="Bank account number"
              description={mode === 'edit' ? 'Leave blank to keep current (value is encrypted on the server).' : undefined}
            >
              <Input {...register('bank_account_number')} className="h-9 nums-tabular" />
            </FormField>
          </Grid>
        </Section>

        <Section title="Emergency contact">
          <Grid>
            <FormField label="Name">
              <Input {...register('emergency_contact_name')} className="h-9" />
            </FormField>
            <FormField label="Phone">
              <Input {...register('emergency_contact_phone')} inputMode="tel" className="h-9" />
            </FormField>
            <FormField label="Relation">
              <Input {...register('emergency_contact_relation')} className="h-9" />
            </FormField>
          </Grid>
        </Section>

        {submit.error != null && <SaveErrorBox error={submit.error} />}
      </div>

      <div className="sticky bottom-0 z-10 border-t border-hairline bg-elevated/90 backdrop-blur supports-[backdrop-filter]:bg-elevated/70">
        <div className="mx-auto flex max-w-[1100px] items-center justify-end gap-1.5 px-4 py-2.5 sm:px-6 lg:px-8">
          <Button type="button" variant="secondary" size="sm" onClick={() => navigate('/hr/employees')}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={isSubmitting || submit.isPending}>
            {(isSubmitting || submit.isPending) && <Loader2 className="size-4 animate-spin" />}
            {primaryLabel}
          </Button>
        </div>
      </div>
    </form>
  );
}

/**
 * Inline error banner that surfaces the **exact** backend message.
 *
 * Why not lean on the existing toast? Toasts auto-dismiss in a few
 * seconds and operators routinely miss them, especially when the failure
 * is a 5xx with a long SQL or runtime trace they need to copy back to
 * engineering. This banner stays put until the next submit attempt.
 *
 * We deliberately read `ApiError.serverMessage` (not `.message`) because
 * api.ts intentionally redacts 500-range messages on the user-facing
 * `.message` to keep server internals out of transient UI surfaces. In
 * the editor the operator *wants* the raw text — that's the whole point.
 */
function SaveErrorBox({ error }: { error: unknown }) {
  const exact =
    error instanceof ApiError
      ? error.serverMessage || error.message
      : error instanceof Error
        ? error.message
        : 'Could not update employee';
  const status = error instanceof ApiError ? error.status : null;
  return (
    <ErrorBox className="text-[12.5px]">
      <div className="font-medium">Couldn't save employee</div>
      <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap break-words font-mono text-[11.5px] leading-snug">
        {exact}
      </pre>
      {status != null && status > 0 && (
        <div className="mt-1 text-[11px] opacity-80 nums-tabular">HTTP {status}</div>
      )}
    </ErrorBox>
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

/**
 * Multi-select for centre assignment. Same visual language as the one in
 * business-closures so the rest of the admin feels consistent. Lives in
 * this file because the contract is identical and the component is small.
 */
function LocationMultiSelect({
  options,
  value,
  onChange,
  loading,
}: {
  options: LookupItem[];
  value: number[];
  onChange: (next: number[]) => void;
  loading?: boolean;
}) {
  const [search, setSearch] = useState('');
  const selected = new Set(value);
  const filtered = search
    ? options.filter((o) => o.name.toLowerCase().includes(search.toLowerCase()))
    : options;

  const toggle = (id: number) => {
    if (selected.has(id)) {
      onChange(value.filter((x) => x !== id));
    } else {
      onChange([...value, id]);
    }
  };

  const selectAll = () => onChange(options.map((o) => o.id));
  const clearAll = () => onChange([]);

  return (
    <div className="rounded-lg bg-elevated ring-1 ring-inset ring-hairline">
      <div className="flex items-center gap-2 border-b border-hairline px-2.5 py-1.5">
        <Search className="size-3.5 text-fg-subtle" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={loading ? 'Loading centres…' : 'Search centres…'}
          disabled={loading}
          className="w-full bg-transparent text-[12.5px] text-fg placeholder:text-fg-subtle focus:outline-none disabled:opacity-50"
        />
        {options.length > 0 && (
          <button
            type="button"
            onClick={value.length === options.length ? clearAll : selectAll}
            className="text-[11px] font-medium text-accent-cyan hover:underline"
          >
            {value.length === options.length ? 'Clear' : 'Select all'}
          </button>
        )}
      </div>
      <div className="max-h-56 overflow-y-auto p-1.5">
        {loading && (
          <div className="px-2 py-3 text-center text-[12px] text-fg-subtle">Loading…</div>
        )}
        {!loading && filtered.length === 0 && (
          <div className="px-2 py-3 text-center text-[12px] text-fg-subtle">
            {options.length === 0 ? 'No centres available.' : 'No centres match.'}
          </div>
        )}
        {!loading && filtered.map((opt) => {
          const checked = selected.has(opt.id);
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => toggle(opt.id)}
              className={cn(
                'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] transition-colors',
                checked ? 'bg-accent-cyan/10 text-fg' : 'text-fg-muted hover:bg-surface',
              )}
            >
              <span
                className={cn(
                  'flex size-4 shrink-0 items-center justify-center rounded border',
                  checked
                    ? 'border-accent-cyan bg-accent-cyan text-white'
                    : 'border-hairline bg-elevated',
                )}
              >
                {checked && <Check className="size-3" />}
              </span>
              <MapPin className="size-3 text-fg-subtle" />
              <span className="truncate">{opt.name}</span>
            </button>
          );
        })}
      </div>
      {value.length > 0 && (
        <div className="border-t border-hairline bg-surface/40 px-3 py-1.5 text-[11px] text-fg-subtle">
          {value.length} selected
        </div>
      )}
    </div>
  );
}

/**
 * Avatar uploader — visible only on the edit screen because the create
 * endpoint is JSON-only. Uploads stream to Cloudflare R2 via
 *   POST /api/hr/employees/{id}/avatar      (multipart, field: `avatar`)
 *   DELETE /api/hr/employees/{id}/avatar
 *
 * The server response carries the fresh EmployeeDetail; we hand it to the
 * React Query cache so the parent form, the detail page, and the datatable
 * all see the new image immediately without a follow-up refetch.
 */
function AvatarUploader({
  userId,
  name,
  avatarUrl,
}: {
  userId: number;
  name: string;
  avatarUrl: string | null;
}) {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement | null>(null);
  // Preview the chosen file before the upload completes — feels instant.
  const [localPreview, setLocalPreview] = useState<string | null>(null);

  const upload = useMutation({
    mutationFn: async (file: File) => {
      // Compress before upload — phone avatars routinely come in at
      // 5+ MB; the helper transparently passes through non-image
      // formats and already-small files.
      const compressed = await maybeCompressImage(file);
      const fd = new FormData();
      fd.append('avatar', compressed);
      return api.post<EmployeeDetail>(`/api/hr/employees/${userId}/avatar`, fd);
    },
    onSuccess: (fresh) => {
      qc.setQueryData(['hr-employees', 'detail', userId], fresh);
      qc.invalidateQueries({ queryKey: ['hr-employees', 'datatable'] });
      toast.success('Photo updated');
      setLocalPreview(null);
    },
    onError: (err) => {
      const e = err as ApiError;
      // Surface the first field error if Laravel returned one, otherwise
      // the top-level message — most users care about size/mime issues.
      const fieldErrors = e.errors as Record<string, string[]> | undefined;
      const fieldMsg = fieldErrors?.avatar?.[0];
      toast.error(fieldMsg || e.message || 'Could not upload photo');
      setLocalPreview(null);
    },
  });

  const remove = useMutation({
    mutationFn: () => api.delete<EmployeeDetail>(`/api/hr/employees/${userId}/avatar`),
    onSuccess: (fresh) => {
      qc.setQueryData(['hr-employees', 'detail', userId], fresh);
      qc.invalidateQueries({ queryKey: ['hr-employees', 'datatable'] });
      toast.success('Photo removed');
    },
    onError: (err) =>
      toast.error((err as ApiError).message || 'Could not remove photo'),
  });

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset the input so picking the same file twice still fires `change`.
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(jpeg|png|gif|webp)$/.test(file.type)) {
      toast.error('Pick a JPG, PNG, GIF, or WebP image');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      toast.error('Image must be 4 MB or smaller');
      return;
    }
    setLocalPreview(URL.createObjectURL(file));
    upload.mutate(file);
  };

  // Free the object URL we created for the preview when it's no longer
  // visible — otherwise the blob lives until the tab is closed.
  useEffect(() => {
    return () => {
      if (localPreview) URL.revokeObjectURL(localPreview);
    };
  }, [localPreview]);

  const shownUrl = localPreview ?? avatarUrl;
  const busy = upload.isPending || remove.isPending;

  return (
    <Card className="p-4 sm:p-5">
      <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
        Photo
      </h2>
      <div className="flex items-center gap-4">
        <div className="relative">
          <Avatar className="size-20 ring-2 ring-elevated shadow-xs">
            {shownUrl ? (
              <img src={shownUrl} alt="" className="size-full rounded-full object-cover" />
            ) : (
              <AvatarFallback className="text-xl font-semibold bg-gradient-to-br from-accent-cyan to-brand-blue text-white">
                {initials(name)}
              </AvatarFallback>
            )}
          </Avatar>
          {busy && (
            <span className="absolute inset-0 flex items-center justify-center rounded-full bg-fg/40 backdrop-blur-[1px]">
              <Loader2 className="size-5 animate-spin text-white" />
            </span>
          )}
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            aria-label="Change photo"
            className="absolute -bottom-1 -right-1 inline-flex size-7 items-center justify-center rounded-full bg-elevated text-fg ring-2 ring-elevated shadow-sm hover:bg-surface disabled:opacity-50"
          >
            <Camera className="size-3.5" />
          </button>
        </div>

        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium text-fg">Profile photo</div>
          <p className="mt-0.5 text-[12px] text-fg-muted">
            JPG, PNG, GIF, or WebP. Up to 4 MB. Stored on Cloudflare R2.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
            >
              <Upload className="size-3.5" />
              {avatarUrl ? 'Replace photo' : 'Upload photo'}
            </Button>
            {avatarUrl && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => remove.mutate()}
                disabled={busy}
                className="text-danger hover:bg-danger-soft"
              >
                <Trash2 className="size-3.5" /> Remove
              </Button>
            )}
          </div>
        </div>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/gif,image/webp"
        className="hidden"
        onChange={onFile}
      />
    </Card>
  );
}

function buildPayload(v: Values): EmployeeFormPayload {
  const toNumberOrUndef = (s: string) => (s && !Number.isNaN(Number(s)) ? Number(s) : undefined);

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

    location_ids: v.location_ids.length > 0 ? v.location_ids : undefined,
  };
}
