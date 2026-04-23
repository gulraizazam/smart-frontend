import { useEffect, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, User } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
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
import type { UserCreateLookup, UserEditLookup, UserFormPayload } from './types';

/**
 * Create / edit form — mirrors `ApplicationUserRequest` rules.
 *
 *   POST  /api/users         { name, email, password, roles[], phone?, gender?, centers?, warehouse?, hr_managed? }
 *   PUT   /api/users/{id}    { name, email, phone, gender, roles[], centers?, warehouse?, hr_managed? }
 *
 * On edit, phone and gender become required (rules in ApplicationUserRequest).
 * Password regex matches the server: one lower, upper, digit, special, min 8.
 */

const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&#])[A-Za-z\d@$!%*?&#]{8,}$/;

/**
 * Unified schema — we let the form accept the loose shape and apply the
 * mode-specific tightening (phone/gender required on edit, password
 * required on create) via `superRefine`. Keeping one schema keeps
 * react-hook-form's generics happy.
 */
const buildSchema = (mode: 'create' | 'edit') =>
  z
    .object({
      name: z.string().min(1, 'Name is required').max(255),
      email: z.string().email('Invalid email'),
      phone: z.string().max(20).optional().default(''),
      gender: z.union([z.literal('1'), z.literal('2'), z.literal('')]).default(''),
      password: z.string().optional().default(''),
      roles: z.array(z.number().int().positive()).min(1, 'Pick at least one role'),
      centers: z.array(z.union([z.string(), z.number()])).optional().default([]),
      warehouse: z.array(z.union([z.string(), z.number()])).optional().default([]),
      hr_managed: z.union([z.literal('0'), z.literal('1')]).default('1'),
    })
    .superRefine((v, ctx) => {
      if (mode === 'create') {
        if (!v.password || v.password.length < 8) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['password'], message: 'Password must be at least 8 characters' });
        } else if (!PASSWORD_REGEX.test(v.password)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['password'], message: 'Needs upper, lower, digit, and one of @$!%*?&#' });
        }
      }
      if (mode === 'edit') {
        if (!v.phone || v.phone.trim().length === 0) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['phone'], message: 'Phone is required' });
        }
        if (v.gender !== '1' && v.gender !== '2') {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['gender'], message: 'Gender is required' });
        }
      }
    });

type FormValues = {
  name: string;
  email: string;
  phone: string;
  gender: '' | '1' | '2';
  password: string;
  roles: number[];
  centers: Array<string | number>;
  warehouse: Array<string | number>;
  hr_managed: '0' | '1';
};

interface UserFormDialogProps {
  mode: 'create' | 'edit';
  userId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function UserFormDialog({ mode, userId, open, onOpenChange }: UserFormDialogProps) {
  const qc = useQueryClient();

  const createLookup = useQuery({
    queryKey: ['users', 'create-lookup'],
    queryFn: () => api.get<UserCreateLookup>('/api/users/create'),
    enabled: open && mode === 'create',
    staleTime: 60_000,
  });

  const editLookup = useQuery({
    queryKey: ['users', 'edit-lookup', userId],
    queryFn: () => api.get<UserEditLookup>(`/api/users/${userId}/edit`),
    enabled: open && mode === 'edit' && userId != null,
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
    resolver: zodResolver(schema),
    defaultValues: {
      name: '',
      email: '',
      phone: '',
      gender: '',
      password: '',
      roles: [],
      centers: [],
      warehouse: [],
      hr_managed: '1',
    },
  });

  useEffect(() => {
    if (!open) return;
    if (mode === 'create') {
      reset({
        name: '',
        email: '',
        phone: '',
        gender: '',
        password: '',
        roles: [],
        centers: [],
        warehouse: [],
        hr_managed: '1',
      });
    } else if (editLookup.data) {
      const { user, user_has_locations, user_has_warehouse, user_roles } = editLookup.data;
      reset({
        name: user.name ?? '',
        email: user.email ?? '',
        phone: user.phone ?? '',
        gender: user.gender === 1 || user.gender === '1'
          ? '1'
          : user.gender === 2 || user.gender === '2'
            ? '2'
            : '',
        roles: user_roles ?? [],
        // generatelocationArrayEdit already returns a flat array of ids;
        // no need to unwrap a `{ location_id }` shape.
        centers: (user_has_locations ?? []) as Array<number | string>,
        warehouse: user_has_warehouse ?? [],
        hr_managed: user.hr_managed === 0 ? '0' : '1',
      });
    }
  }, [open, mode, editLookup.data, reset]);

  const roleOptions = useMemo(() => {
    if (mode === 'create') return createLookup.data?.roles ?? [];
    const raw = editLookup.data?.roles ?? {};
    return Object.entries(raw).map(([id, name]) => ({ id: Number(id), name }));
  }, [mode, createLookup.data, editLookup.data]);

  const locationOptions = useMemo(() => {
    const raw = mode === 'create' ? createLookup.data?.locations : editLookup.data?.locations;
    return normalizeLookup(raw);
  }, [mode, createLookup.data, editLookup.data]);

  const warehouseOptions = useMemo(() => {
    const raw = mode === 'create' ? createLookup.data?.warehouse : editLookup.data?.warehouse;
    return (raw ?? []).map((w) => ({ id: w.id, name: w.name ?? `Warehouse #${w.id}` }));
  }, [mode, createLookup.data, editLookup.data]);

  const submit = useMutation({
    mutationFn: (values: FormValues) => {
      const body: UserFormPayload = {
        name: values.name,
        email: values.email,
        phone: values.phone || undefined,
        gender: values.gender === '1' || values.gender === '2' ? values.gender : undefined,
        roles: values.roles,
        centers: values.centers,
        warehouse: values.warehouse,
        hr_managed: values.hr_managed === '0' ? 0 : 1,
      };
      if (mode === 'create') {
        body.password = values.password;
        return api.post('/api/users', body);
      }
      // Preserve the old phone so the server can match the masked-phone
      // workaround in ApplicationUserService::update.
      if (editLookup.data?.user.phone) body.old_phone = editLookup.data.user.phone;
      return api.put(`/api/users/${userId}`, body);
    },
    onSuccess: () => {
      toast.success(mode === 'create' ? 'User created' : 'User updated');
      qc.invalidateQueries({ queryKey: ['users', 'datatable'] });
      if (mode === 'edit' && userId != null) {
        qc.invalidateQueries({ queryKey: ['users', 'edit-lookup', userId] });
      }
      onOpenChange(false);
    },
    onError: (err) => {
      // Prefer the server's message verbatim — it's almost always more
      // useful than our generic fallback. The backend sometimes returns
      // `errors` as a flat array instead of a keyed object (see
      // ApplicationUserRequest::failedValidation using `->all()` instead
      // of `->toArray()`), in which case we can't attribute to a field
      // but we can still show the text.
      const msg = (err as Error).message;
      toast.error(
        msg ||
          (mode === 'create' ? 'Could not create user' : 'Could not update user'),
      );
    },
  });

  const onSubmit = async (values: FormValues) => {
    try {
      await submit.mutateAsync(values);
    } catch (err) {
      if (err instanceof ApiError) {
        for (const [field, messages] of Object.entries(err.fieldErrors)) {
          const key = (field.split('.')[0] ?? field) as keyof FormValues;
          if (key in values) {
            setError(key as keyof FormValues, { message: messages[0] });
          }
        }
      }
    }
  };

  const isLookupLoading =
    (mode === 'create' && createLookup.isLoading) ||
    (mode === 'edit' && editLookup.isLoading);

  const title = mode === 'create' ? 'Add a user' : 'Edit user';
  const submitLabel = mode === 'create' ? 'Create user' : 'Save changes';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHero
          icon={User}
          title={title}
          description="Staff account with role-based permissions and centre scoping."
        />

        {isLookupLoading ? (
          <div className="flex items-center justify-center px-5 py-10 text-fg-muted text-[13px]">
            <Loader2 className="size-4 animate-spin mr-2" /> Loading…
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="max-h-[70vh] overflow-y-auto px-5 py-4 space-y-3" noValidate>
            {submit.error && !(submit.error instanceof ApiError && submit.error.status === 422) && (
              <div
                role="alert"
                className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20"
              >
                {(submit.error as Error).message}
              </div>
            )}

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
              <Field
                label="Phone"
                required={mode === 'edit'}
                error={errors.phone?.message}
              >
                <Input {...register('phone')} inputMode="tel" autoComplete="tel" className="h-9" />
              </Field>
              <Field
                label="Gender"
                required={mode === 'edit'}
                error={errors.gender?.message}
              >
                <Select {...register('gender')} className="h-9">
                  <option value="">Not specified</option>
                  <option value="1">Male</option>
                  <option value="2">Female</option>
                </Select>
              </Field>

              {mode === 'create' && (
                <Field
                  label="Password"
                  required
                  error={errors.password?.message}
                  className="sm:col-span-2"
                >
                  <Input
                    {...register('password')}
                    type="password"
                    autoComplete="new-password"
                    className="h-9"
                  />
                  <p className="mt-0.5 text-[11px] text-fg-subtle">
                    At least 8 characters with upper, lower, digit, and one of @$!%*?&#
                  </p>
                </Field>
              )}

              <Field
                label="Roles"
                required
                error={errors.roles?.message as string | undefined}
                className="sm:col-span-2"
              >
                <Controller
                  control={control}
                  name="roles"
                  render={({ field }) => (
                    <MultiCheckbox<number>
                      options={roleOptions}
                      value={field.value}
                      onChange={(ids) => field.onChange(ids)}
                    />
                  )}
                />
              </Field>

              {locationOptions.length > 0 && (
                <Field label="Centres" className="sm:col-span-2">
                  <Controller
                    control={control}
                    name="centers"
                    render={({ field }) => (
                      <MultiCheckbox<string>
                        options={locationOptions}
                        value={(field.value ?? []).map(String)}
                        onChange={(ids) => field.onChange(ids)}
                      />
                    )}
                  />
                </Field>
              )}

              {warehouseOptions.length > 0 && (
                <Field label="Warehouses" className="sm:col-span-2">
                  <Controller
                    control={control}
                    name="warehouse"
                    render={({ field }) => (
                      <MultiCheckbox<number>
                        options={warehouseOptions}
                        value={(field.value ?? []).map((v) => Number(v))}
                        onChange={(ids) => field.onChange(ids)}
                      />
                    )}
                  />
                </Field>
              )}

              <Field label="HR managed" className="sm:col-span-2">
                <Select {...register('hr_managed')} className="h-9">
                  <option value="1">Yes</option>
                  <option value="0">No</option>
                </Select>
              </Field>
            </div>

            <DialogFooter className="-mx-5 -mb-4 mt-4 border-t border-hairline bg-surface/30 px-5 py-3">
              <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isSubmitting}>
                {isSubmitting && <Loader2 className="size-4 animate-spin" />}
                {submitLabel}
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
  children,
  className,
}: {
  label: string;
  required?: boolean;
  error?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`space-y-1 ${className ?? ''}`}>
      <Label className="flex items-center gap-1 text-[11.5px]">
        {label}
        {required && (
          <span className="text-danger" aria-hidden>
            *
          </span>
        )}
      </Label>
      {children}
      {error && (
        <p role="alert" className="text-[11px] text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function MultiCheckbox<T extends number | string>({
  options,
  value,
  onChange,
}: {
  options: Array<{ id: T; name: string }>;
  value: T[];
  onChange: (next: T[]) => void;
}) {
  const selected = new Set(value.map(String));
  return (
    <div className="flex flex-wrap gap-1.5 rounded-lg bg-elevated p-2 ring-1 ring-inset ring-hairline">
      {options.length === 0 ? (
        <span className="text-[11.5px] text-fg-subtle italic">No options available.</span>
      ) : (
        options.map((opt) => {
          const key = String(opt.id);
          const active = selected.has(key);
          return (
            <button
              key={key}
              type="button"
              onClick={() => {
                const next = new Set(selected);
                if (active) next.delete(key);
                else next.add(key);
                onChange(Array.from(next).map((id) => {
                  // Preserve the original type: numbers stay numbers.
                  const orig = options.find((o) => String(o.id) === id);
                  return (orig ? orig.id : (id as unknown)) as T;
                }));
              }}
              className={
                'inline-flex items-center rounded-full px-3 py-1 text-[12px] font-medium ring-1 ring-inset transition-colors ' +
                (active
                  ? 'bg-accent-cyan/10 text-accent-cyan ring-accent-cyan/40'
                  : 'bg-surface text-fg-muted ring-hairline hover:text-fg hover:ring-fg-subtle')
              }
            >
              {opt.name}
            </button>
          );
        })
      )}
    </div>
  );
}

/**
 * Flatten the legacy `LocationsWidget::generateDropDownArray` shape:
 *
 *   [
 *     { id: regionId, optgroup: "Region", children: { locId: { id, name, slug } } },
 *     ...
 *   ]
 *
 * The widget leans on select2 optgroup semantics. We don't have grouped
 * options in MultiCheckbox, so we flatten children out and prefix each
 * label with its region name. HTML `&nbsp;` indentation from the backend
 * is stripped here so labels read cleanly.
 */
type LookupNode = {
  id: number | string;
  name?: string;
  region_name?: string;
  optgroup?: string;
  children?: Record<string, { id: number | string; name?: string }> | Array<{ id: number | string; name?: string }>;
};

function normalizeLookup(
  raw:
    | Array<LookupNode>
    | Record<string, LookupNode | string>
    | undefined,
): Array<{ id: string; name: string }> {
  if (!raw) return [];
  const nodes: LookupNode[] = Array.isArray(raw)
    ? raw
    : Object.entries(raw).map(([id, value]) =>
        typeof value === 'string'
          ? { id, name: value }
          : ({ ...value, id: value.id ?? id } as LookupNode),
      );

  const out: Array<{ id: string; name: string }> = [];
  for (const node of nodes) {
    const children = node.children;
    if (children && (Array.isArray(children) ? children.length : Object.keys(children).length)) {
      const region = node.optgroup ?? node.name ?? node.region_name ?? '';
      const items = Array.isArray(children) ? children : Object.values(children);
      for (const child of items) {
        const label = stripNbsp(child.name ?? '') || `#${child.id}`;
        out.push({
          id: String(child.id),
          name: region ? `${region} — ${label}` : label,
        });
      }
      continue;
    }
    // Leaf node — no children, render directly.
    out.push({
      id: String(node.id),
      name: stripNbsp(node.name ?? node.optgroup ?? node.region_name ?? '') || `#${node.id}`,
    });
  }
  return out;
}

function stripNbsp(s: string): string {
  return s.replace(/&nbsp;/g, '').trim();
}
