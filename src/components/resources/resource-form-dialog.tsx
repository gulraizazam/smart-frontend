import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Boxes, Loader2 } from 'lucide-react';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import type { Resource, ResourceFormData } from './types';

interface Props {
  mode: 'create' | 'edit';
  resourceId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const schema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(255),
  resource_type_id: z.string().min(1, 'Resource type is required'),
  location_id: z.string().min(1, 'Centre is required'),
  machine_type_id: z.string().min(1, 'Machine type is required'),
  active: z.enum(['0', '1']),
});

type Values = z.infer<typeof schema>;

const CREATE_DEFAULTS: Values = {
  name: '',
  resource_type_id: '',
  location_id: '',
  machine_type_id: '',
  active: '1',
};

export function ResourceFormDialog({ mode, resourceId, open, onOpenChange }: Props) {
  const existing = useQuery({
    queryKey: ['resources', 'detail', resourceId],
    queryFn: () => api.get<Resource>(`/api/resources/${resourceId}`),
    enabled: open && mode === 'edit' && !!resourceId,
    refetchOnMount: 'always',
    staleTime: 0,
    gcTime: 0,
  });

  const ready = mode === 'create' || (!!existing.data && !existing.isFetching);

  return (
    <Dialog open={open} onOpenChange={(o) => onOpenChange(o)}>
      <DialogContent className="max-w-xl p-0 overflow-hidden">
        <DialogHero
          icon={Boxes}
          title={mode === 'create' ? 'Add resource' : 'Edit resource'}
          description="Bookable rooms, machines, or equipment at a centre."
        />
        {ready ? (
          <ResourceFormBody
            key={mode === 'edit' ? `edit-${resourceId}` : 'create'}
            mode={mode}
            resourceId={resourceId}
            initial={
              mode === 'edit' && existing.data
                ? {
                    name: existing.data.name ?? '',
                    resource_type_id:
                      existing.data.resource_type_id != null
                        ? String(existing.data.resource_type_id)
                        : '',
                    location_id:
                      existing.data.location_id != null
                        ? String(existing.data.location_id)
                        : '',
                    machine_type_id:
                      existing.data.machine_type_id != null
                        ? String(existing.data.machine_type_id)
                        : '',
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
            <Skeleton className="h-9 w-full" />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ResourceFormBody({
  mode,
  resourceId,
  initial,
  onClose,
}: {
  mode: 'create' | 'edit';
  resourceId?: number;
  initial: Values;
  onClose: () => void;
}) {
  const qc = useQueryClient();

  const formData = useQuery({
    queryKey: ['resources', 'form-data'],
    queryFn: () => api.get<ResourceFormData>('/api/resources/form-data'),
  });

  const resourceTypeOptions = useMemo(
    () =>
      Object.entries(formData.data?.resource_types ?? {}).map(([id, name]) => ({
        id: String(id),
        name: String(name),
      })),
    [formData.data?.resource_types],
  );

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    setError,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: initial,
  });

  const selectedLocationId = watch('location_id');
  const selectedMachineTypeId = watch('machine_type_id');

  // Legacy `get_machinetype` rule: machine types shown are those whose
  // configured services are fully covered by the selected centre. Only
  // fetch once a centre is chosen; fall back to the full `machine_types`
  // list from `form-data` if the filter endpoint hasn't returned yet so
  // edits don't drop a pre-existing selection out of view.
  const scopedMachineTypes = useQuery({
    queryKey: ['resources', 'machine-types', selectedLocationId],
    queryFn: () =>
      api.get<{ id: number; name: string }[]>(
        `/api/resources/machine-types?location_id=${encodeURIComponent(selectedLocationId)}`,
      ),
    enabled: !!selectedLocationId,
  });

  const machineTypeOptions = useMemo(() => {
    if (selectedLocationId && scopedMachineTypes.data) {
      return scopedMachineTypes.data.map((m) => ({
        id: String(m.id),
        name: String(m.name),
      }));
    }
    // Fallback while loading / no centre picked yet — we use the full
    // catalog so an existing selection keeps displaying correctly.
    return (formData.data?.machine_types ?? []).map((m) => ({
      id: String(m.id),
      name: String(m.name),
    }));
  }, [selectedLocationId, scopedMachineTypes.data, formData.data?.machine_types]);

  // If the centre change drops the current machine-type from the visible
  // set, clear it so we don't silently submit a mismatched pair.
  if (
    selectedLocationId &&
    scopedMachineTypes.data &&
    selectedMachineTypeId &&
    !machineTypeOptions.some((o) => o.id === selectedMachineTypeId)
  ) {
    setValue('machine_type_id', '', { shouldDirty: true, shouldValidate: false });
  }

  const mutation = useMutation({
    mutationFn: (v: Values) => {
      const payload = {
        name: v.name,
        resource_type_id: Number(v.resource_type_id),
        location_id: Number(v.location_id),
        machine_type_id: Number(v.machine_type_id),
        active: Number(v.active) as 0 | 1,
      };
      return mode === 'create'
        ? api.post<Resource>('/api/resources/create', payload)
        : api.patch<Resource>(`/api/resources/${resourceId}`, payload);
    },
    onSuccess: () => {
      toast.success(mode === 'create' ? 'Resource created.' : 'Resource updated.');
      qc.invalidateQueries({ queryKey: ['resources'] });
      onClose();
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        for (const [field, messages] of Object.entries(err.fieldErrors)) {
          if (field in schema.shape) {
            setError(field as keyof Values, { message: messages[0] });
            return;
          }
        }
      }
      toast.error((err as ApiError).message || 'Could not save resource');
    },
  });

  const loadingForm = formData.isLoading;

  return (
    <>
      <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="px-5 py-4 space-y-3">
        <Field label="Name" error={errors.name?.message} required>
          <Input autoFocus {...register('name')} placeholder="e.g. Room 1, Laser A" />
        </Field>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Resource type" error={errors.resource_type_id?.message} required>
            <Select
              {...register('resource_type_id')}
              defaultValue={initial.resource_type_id}
              disabled={loadingForm}
            >
              <option value="">Select a type…</option>
              {resourceTypeOptions.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Centre" error={errors.location_id?.message} required>
            <Select
              {...register('location_id')}
              defaultValue={initial.location_id}
              disabled={loadingForm}
            >
              <option value="">Select a centre…</option>
              {(formData.data?.locations ?? []).map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <Field label="Machine type" error={errors.machine_type_id?.message} required>
          <Select
            {...register('machine_type_id')}
            defaultValue={initial.machine_type_id}
            disabled={loadingForm || !selectedLocationId || scopedMachineTypes.isLoading}
          >
            <option value="">
              {!selectedLocationId
                ? 'Pick a centre first…'
                : scopedMachineTypes.isLoading
                  ? 'Loading machine types…'
                  : machineTypeOptions.length === 0
                    ? 'No matching machine types for this centre'
                    : 'Select a machine type…'}
            </option>
            {machineTypeOptions.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Status" error={errors.active?.message}>
          <Switch defaultValue={initial.active} {...register('active')} />
        </Field>
      </form>

      <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={onClose}
          disabled={mutation.isPending}
        >
          Cancel
        </Button>
        <Button
          size="sm"
          onClick={handleSubmit((v) => mutation.mutate(v))}
          disabled={mutation.isPending}
        >
          {mutation.isPending && <Loader2 className="size-4 animate-spin" />}
          {mode === 'create' ? 'Create' : 'Save changes'}
        </Button>
      </DialogFooter>
    </>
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
