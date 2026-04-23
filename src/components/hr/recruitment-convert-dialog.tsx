import { useEffect, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, UserCheck } from 'lucide-react';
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
import type { RecruitmentCandidate } from './recruitment-types';

interface Props {
  candidateId: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const schema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(255),
  email: z.string().trim().email('Invalid email').max(255).optional().or(z.literal('')),
  phone: z.string().trim().max(50).optional().or(z.literal('')),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  user_type_id: z.enum(['2', '5']),
  department_id: z.string().optional().or(z.literal('')),
  hire_date: z.string().optional().or(z.literal('')),
  employment_type: z.enum(['full_time', 'part_time', 'contract']).optional(),
  salary: z.string().optional().or(z.literal('')),
  role_id: z.string().optional().or(z.literal('')),
});

type Values = z.infer<typeof schema>;

export function RecruitmentConvertDialog({ candidateId, open, onOpenChange }: Props) {
  const qc = useQueryClient();

  const candidate = useQuery({
    queryKey: ['hr-recruitment', 'detail', candidateId],
    queryFn: () => api.get<RecruitmentCandidate>(`/api/hr/recruitment/${candidateId}`),
    enabled: open && !!candidateId,
  });

  const departments = useQuery({
    queryKey: ['hr-departments', 'lookup'],
    queryFn: () => api.get<Array<{ id: number; name: string }>>('/api/hr/departments'),
    enabled: open,
    staleTime: 5 * 60 * 1000,
  });

  const roles = useQuery({
    queryKey: ['hr-recruitment', 'roles-lookup'],
    queryFn: () =>
      api.post<{ filter_values?: { roles?: Record<string, string> } }>(
        '/api/users/datatable',
        { pagination: { page: 1, perpage: 1 } },
        { raw: true },
      ),
    enabled: open,
    staleTime: 10 * 60 * 1000,
  });
  const roleOptions = useMemo(() => {
    const raw = roles.data?.filter_values?.roles ?? {};
    return Object.entries(raw).map(([id, name]) => ({ id: String(id), name: String(name) }));
  }, [roles.data]);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: '',
      email: '',
      phone: '',
      password: '',
      user_type_id: '2',
      department_id: '',
      hire_date: '',
      employment_type: 'full_time',
      salary: '',
      role_id: '',
    },
  });

  useEffect(() => {
    if (!candidate.data) return;
    reset({
      name: candidate.data.name ?? '',
      email: candidate.data.email ?? '',
      phone: candidate.data.phone ?? '',
      password: '',
      user_type_id: '2',
      department_id: '',
      hire_date: '',
      employment_type: 'full_time',
      salary: '',
      role_id: '',
    });
  }, [candidate.data, reset]);

  useEffect(() => {
    if (!open) reset();
  }, [open, reset]);

  const mutation = useMutation({
    mutationFn: (v: Values) => {
      const payload: Record<string, unknown> = {
        name: v.name,
        password: v.password,
        user_type_id: v.user_type_id,
      };
      if (v.email) payload.email = v.email;
      if (v.phone) payload.phone = v.phone;
      if (v.department_id) payload.department_id = Number(v.department_id);
      if (v.hire_date) payload.hire_date = v.hire_date;
      if (v.employment_type) payload.employment_type = v.employment_type;
      if (v.salary) payload.salary = Number(v.salary);
      if (v.role_id) payload.role_id = Number(v.role_id);
      return api.post(`/api/hr/recruitment/${candidateId}/convert`, payload);
    },
    onSuccess: () => {
      toast.success('Candidate converted to employee.');
      qc.invalidateQueries({ queryKey: ['hr-recruitment'] });
      qc.invalidateQueries({ queryKey: ['hr-employees'] });
      onOpenChange(false);
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not convert candidate'),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-xl p-0 overflow-hidden">
        <DialogHero
          icon={UserCheck}
          title="Convert to employee"
          description="Creates a user account + employee record. The candidate's status will be set to Hired."
        />

        <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="max-h-[70vh] overflow-y-auto px-5 py-4 space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Name" error={errors.name?.message} required>
              <Input {...register('name')} />
            </Field>
            <Field label="Email" error={errors.email?.message}>
              <Input type="email" {...register('email')} />
            </Field>
            <Field label="Phone" error={errors.phone?.message}>
              <Input {...register('phone')} />
            </Field>
            <Field label="Password" error={errors.password?.message} required>
              <Input type="password" {...register('password')} />
            </Field>
            <Field label="User type" error={errors.user_type_id?.message} required>
              <Select {...register('user_type_id')}>
                <option value="2">Employee</option>
                <option value="5">Doctor</option>
              </Select>
            </Field>
            <Field label="Department" error={errors.department_id?.message}>
              <Select {...register('department_id')} placeholder="Select department…">
                <option value="">—</option>
                {(departments.data ?? []).map((d) => (
                  <option key={d.id} value={String(d.id)}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Hire date" error={errors.hire_date?.message}>
              <Input type="date" {...register('hire_date')} />
            </Field>
            <Field label="Employment type" error={errors.employment_type?.message}>
              <Select {...register('employment_type')}>
                <option value="full_time">Full time</option>
                <option value="part_time">Part time</option>
                <option value="contract">Contract</option>
              </Select>
            </Field>
            <Field label="Salary" error={errors.salary?.message}>
              <Input type="number" step="0.01" min="0" {...register('salary')} />
            </Field>
            <Field label="Role" error={errors.role_id?.message}>
              <Select {...register('role_id')} placeholder="Select role…">
                <option value="">—</option>
                {roleOptions.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <DialogFooter className="-mx-5 -mb-4 mt-4 border-t border-hairline bg-surface/30 px-5 py-3">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={mutation.isPending || isSubmitting}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={mutation.isPending || isSubmitting}>
              {mutation.isPending && <Loader2 className="size-4 animate-spin" />}
              Convert
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  error,
  required,
  children,
}: {
  label: string;
  error?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <Label className="mb-1 block text-[11.5px] font-medium text-fg-muted">
        {label}
        {required && <span className="ml-0.5 text-danger">*</span>}
      </Label>
      {children}
      {error && <div className="mt-1 text-[11px] text-danger">{error}</div>}
    </div>
  );
}
