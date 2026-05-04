import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CalendarCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { useFormDialogMutation } from '@/lib/use-form-dialog-mutation';
import {
  Dialog,
  DialogContent,
  DialogHero,
} from '@/components/ui/dialog';
import { FormDialogFooter } from '@/components/ui/form-dialog-footer';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import type { AppointmentStatus } from './types';

interface Props {
  mode: 'create' | 'edit';
  statusId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const schema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(255),
  parent_id: z.string(),
  is_default: z.enum(['0', '1']),
  is_arrived: z.enum(['0', '1']),
  is_converted: z.enum(['0', '1']),
  is_cancelled: z.enum(['0', '1']),
  is_unscheduled: z.enum(['0', '1']),
  is_comment: z.boolean(),
  allow_message: z.boolean(),
  active: z.enum(['0', '1']),
});

type Values = z.infer<typeof schema>;

const CREATE_DEFAULTS: Values = {
  name: '',
  parent_id: '',
  is_default: '0',
  is_arrived: '0',
  is_converted: '0',
  is_cancelled: '0',
  is_unscheduled: '0',
  is_comment: false,
  allow_message: false,
  active: '1',
};

export function AppointmentStatusFormDialog({ mode, statusId, open, onOpenChange }: Props) {
  const existing = useQuery({
    queryKey: ['appointment-statuses', 'detail', statusId],
    queryFn: () => api.get<AppointmentStatus>(`/api/appointment_statuses/${statusId}`),
    enabled: open && mode === 'edit' && !!statusId,
    refetchOnMount: 'always',
    staleTime: 0,
    gcTime: 0,
  });

  const ready =
    mode === 'create' || (!!existing.data && !existing.isFetching);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl p-0 overflow-hidden">
        <DialogHero
          icon={CalendarCheck}
          title={mode === 'create' ? 'Add appointment status' : 'Edit appointment status'}
          description="Stages an appointment moves through — booked, arrived, cancelled, etc."
        />
        {ready ? (
          <AppointmentStatusFormBody
            key={mode === 'edit' ? `edit-${statusId}` : 'create'}
            mode={mode}
            statusId={statusId}
            initial={
              mode === 'edit' && existing.data
                ? {
                    name: existing.data.name ?? '',
                    parent_id: existing.data.parent_id != null ? String(existing.data.parent_id) : '',
                    is_default: existing.data.is_default ? '1' : '0',
                    is_arrived: existing.data.is_arrived ? '1' : '0',
                    is_converted: existing.data.is_converted ? '1' : '0',
                    is_cancelled: existing.data.is_cancelled ? '1' : '0',
                    is_unscheduled: existing.data.is_unscheduled ? '1' : '0',
                    is_comment: !!existing.data.is_comment,
                    allow_message: !!existing.data.allow_message,
                    active: existing.data.active ? '1' : '0',
                  }
                : CREATE_DEFAULTS
            }
            onClose={() => onOpenChange(false)}
          />
        ) : (
          <div className="px-5 py-4 space-y-3">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-1/2" />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function AppointmentStatusFormBody({
  mode,
  statusId,
  initial,
  onClose,
}: {
  mode: 'create' | 'edit';
  statusId?: number;
  initial: Values;
  onClose: () => void;
}) {
  // Parent dropdown — top-level only, excluding the row being edited so
  // it can't be set as its own parent. `skip_id` is honoured server-side.
  const parents = useQuery({
    queryKey: ['appointment-statuses', 'parents', mode === 'edit' ? statusId : null],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (mode === 'edit' && statusId) qs.set('skip_id', String(statusId));
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return api.get<AppointmentStatus[]>(`/api/appointment_statuses/parents${suffix}`);
    },
  });

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isDirty },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: initial,
  });

  const mutation = useFormDialogMutation<AppointmentStatus, Values, Values>({
    mutationFn: (v) => {
      const payload = {
        name: v.name,
        parent_id: v.parent_id ? Number(v.parent_id) : null,
        is_default: Number(v.is_default) as 0 | 1,
        is_arrived: Number(v.is_arrived) as 0 | 1,
        is_converted: Number(v.is_converted) as 0 | 1,
        is_cancelled: Number(v.is_cancelled) as 0 | 1,
        is_unscheduled: Number(v.is_unscheduled) as 0 | 1,
        is_comment: v.is_comment ? (1 as const) : (0 as const),
        allow_message: v.allow_message ? (1 as const) : (0 as const),
        active: Number(v.active) as 0 | 1,
      };
      return mode === 'create'
        ? api.post<AppointmentStatus>('/api/appointment_statuses/create', payload)
        : api.patch<AppointmentStatus>(`/api/appointment_statuses/${statusId}`, payload);
    },
    invalidateKeys: [['appointment-statuses']],
    successMessage:
      mode === 'create' ? 'Appointment status created.' : 'Appointment status updated.',
    errorFallback: 'Could not save appointment status',
    setError,
    onClose,
  });

  return (
    <>
      <form
        onSubmit={handleSubmit((v) => mutation.mutate(v))}
        className="px-5 py-4 space-y-3 max-h-[70vh] overflow-y-auto"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label="Name" error={errors.name?.message} required>
            <Input autoFocus {...register('name')} placeholder="e.g. Booked, Arrived" />
          </FormField>
          <FormField label="Parent" error={errors.parent_id?.message}>
            <Select
              {...register('parent_id')}
              defaultValue={initial.parent_id}
              disabled={parents.isLoading}
            >
              <option value="">None</option>
              {(parents.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FlagField
            label="Default for Scheduled"
            name="is_default"
            register={register}
            current={initial.is_default}
          />
          <FlagField
            label="Default for Arrived"
            name="is_arrived"
            register={register}
            current={initial.is_arrived}
          />
          <FlagField
            label="Default for Converted"
            name="is_converted"
            register={register}
            current={initial.is_converted}
          />
          <FlagField
            label="Default for Cancelled"
            name="is_cancelled"
            register={register}
            current={initial.is_cancelled}
          />
          <FlagField
            label="Default for Unscheduled"
            name="is_unscheduled"
            register={register}
            current={initial.is_unscheduled}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex items-center gap-2 pt-1">
            <input
              id="as-is-comment"
              type="checkbox"
              defaultChecked={initial.is_comment}
              className="size-4 rounded border-hairline"
              {...register('is_comment')}
            />
            <Label htmlFor="as-is-comment" className="cursor-pointer text-[13px] font-normal">
              Ask for comments
            </Label>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <input
              id="as-allow-message"
              type="checkbox"
              defaultChecked={initial.allow_message}
              className="size-4 rounded border-hairline"
              {...register('allow_message')}
            />
            <Label htmlFor="as-allow-message" className="cursor-pointer text-[13px] font-normal">
              Allow SMS for this Status?
            </Label>
          </div>
        </div>

        <FormField label="Status" error={errors.active?.message}>
          <Switch defaultValue={initial.active} {...register('active')} />
        </FormField>
      </form>

      <FormDialogFooter
        mode={mode}
        isSubmitting={mutation.isPending}
        isDirty={isDirty}
        onCancel={onClose}
        onSubmit={handleSubmit((v) => mutation.mutate(v))}
      />
    </>
  );
}

function FlagField({
  label,
  name,
  register,
  current,
}: {
  label: string;
  name:
    | 'is_default'
    | 'is_arrived'
    | 'is_converted'
    | 'is_cancelled'
    | 'is_unscheduled';
  register: ReturnType<typeof useForm<Values>>['register'];
  current: '0' | '1';
}) {
  return (
    <div>
      <Label className="text-[12px]">{label}</Label>
      <div className="flex gap-3 pt-1 text-[13px]">
        <label className="inline-flex items-center gap-1.5">
          <input type="radio" value="1" defaultChecked={current === '1'} {...register(name)} />
          Yes
        </label>
        <label className="inline-flex items-center gap-1.5">
          <input type="radio" value="0" defaultChecked={current === '0'} {...register(name)} />
          No
        </label>
      </div>
    </div>
  );
}
