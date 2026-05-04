import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Cpu } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { ServicePicker, type ServiceNode } from '@/components/discounts/service-picker';
import type { MachineType } from './types';

interface Props {
  mode: 'create' | 'edit';
  machineTypeId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Services catalog payload from the legacy `GET /api/locations/create` and
 * `GET /api/locations/{id}/edit` endpoints — the only places in this
 * backend that ship a hierarchical services tree. Same account scoping,
 * same table — no divergence risk reusing it here.
 */
type ServicesCatalog = {
  services: ServiceNode[];
};

const schema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(255),
  active: z.enum(['0', '1']),
});

type Values = z.infer<typeof schema>;

const CREATE_DEFAULTS: Values = {
  name: '',
  active: '1',
};

export function MachineTypeFormDialog({ mode, machineTypeId, open, onOpenChange }: Props) {
  const existing = useQuery({
    queryKey: ['machine-types', 'detail', machineTypeId],
    queryFn: () => api.get<MachineType>(`/api/machine_types/${machineTypeId}`),
    enabled: open && mode === 'edit' && !!machineTypeId,
    refetchOnMount: 'always',
    staleTime: 0,
    gcTime: 0,
  });

  const ready = mode === 'create' || (!!existing.data && !existing.isFetching);

  return (
    <Dialog open={open} onOpenChange={(o) => onOpenChange(o)}>
      <DialogContent className="max-w-xl p-0 overflow-hidden">
        <DialogHero
          icon={Cpu}
          title={mode === 'create' ? 'Add machine type' : 'Edit machine type'}
          description="Groups services that share the same hardware — used for capacity planning."
        />
        {ready ? (
          <MachineTypeFormBody
            key={mode === 'edit' ? `edit-${machineTypeId}` : 'create'}
            mode={mode}
            machineTypeId={machineTypeId}
            initial={
              mode === 'edit' && existing.data
                ? {
                    name: existing.data.name ?? '',
                    active: existing.data.active ? '1' : '0',
                  }
                : CREATE_DEFAULTS
            }
            initialServiceIds={existing.data?.service_ids ?? []}
            onClose={() => onOpenChange(false)}
          />
        ) : (
          <div className="px-5 py-4 space-y-3">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function MachineTypeFormBody({
  mode,
  machineTypeId,
  initial,
  initialServiceIds,
  onClose,
}: {
  mode: 'create' | 'edit';
  machineTypeId?: number;
  initial: Values;
  initialServiceIds: number[];
  onClose: () => void;
}) {
  const [selectedServices, setSelectedServices] = useState<Set<number>>(
    () => new Set(initialServiceIds),
  );
  const [serviceError, setServiceError] = useState<string | null>(null);

  const servicesCatalog = useQuery({
    queryKey: ['machine-types', 'services-catalog'],
    queryFn: () => api.get<ServicesCatalog>('/api/locations/create'),
  });

  const { allServiceIds, allServicesNodeId } = useMemo(() => {
    const ids = new Set<number>();
    const nodes = servicesCatalog.data?.services ?? [];
    const walk = (n: ServiceNode) => {
      ids.add(n.id);
      n.children?.forEach(walk);
    };
    nodes.forEach(walk);
    const allNode = nodes.find((n) => n.name?.toLowerCase() === 'all services');
    return { allServiceIds: ids, allServicesNodeId: allNode?.id };
  }, [servicesCatalog.data?.services]);

  const handleServiceToggle = (id: number) => {
    setServiceError(null);
    setSelectedServices((prev) => {
      const next = new Set(prev);
      const isMaster = allServicesNodeId !== undefined && id === allServicesNodeId;

      if (isMaster) {
        if (next.has(id)) next.clear();
        else {
          next.clear();
          next.add(id);
        }
        return next;
      }

      if (allServicesNodeId !== undefined && next.has(allServicesNodeId)) {
        next.delete(allServicesNodeId);
        allServiceIds.forEach((i) => {
          if (i !== allServicesNodeId) next.add(i);
        });
      }

      if (next.has(id)) next.delete(id);
      else next.add(id);

      if (allServicesNodeId !== undefined) {
        const nonMasterIds = Array.from(allServiceIds).filter((i) => i !== allServicesNodeId);
        const allChildrenPicked =
          nonMasterIds.length > 0 && nonMasterIds.every((i) => next.has(i));
        if (allChildrenPicked) {
          nonMasterIds.forEach((i) => next.delete(i));
          next.add(allServicesNodeId);
        }
      }
      return next;
    });
  };

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isDirty },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: initial,
  });

  const mutation = useFormDialogMutation<MachineType, Values, Values>({
    mutationFn: (v) => {
      const payload = {
        name: v.name,
        services: Array.from(selectedServices),
        active: Number(v.active) as 0 | 1,
      };
      return mode === 'create'
        ? api.post<MachineType>('/api/machine_types/create', payload)
        : api.patch<MachineType>(`/api/machine_types/${machineTypeId}`, payload);
    },
    invalidateKeys: [['machine-types']],
    successMessage: mode === 'create' ? 'Machine type created.' : 'Machine type updated.',
    errorFallback: 'Could not save machine type',
    setError,
    fields: ['name', 'active'],
    onClose,
  });

  // The shared mutation hook routes 422 field errors to RHF and shows a toast,
  // but the `services` field is owned by local state, not the form. Surface
  // the server-side `services` error inline next to the picker.
  useEffect(() => {
    const err = mutation.error;
    if (err instanceof ApiError && err.fieldErrors.services?.[0]) {
      setServiceError(err.fieldErrors.services[0]);
    }
  }, [mutation.error]);

  const onSubmit = handleSubmit((v) => {
    if (selectedServices.size === 0) {
      setServiceError('Pick at least one service.');
      return;
    }
    setServiceError(null);
    mutation.mutate(v);
  });

  return (
    <>
      <form onSubmit={onSubmit} className="px-5 py-4 space-y-3 max-h-[70vh] overflow-y-auto">
        <FormField label="Name" error={errors.name?.message} required>
          <Input autoFocus {...register('name')} placeholder="e.g. Laser, Ultrasound" />
        </FormField>

        <div>
          <Label className="mb-1 block text-[11.5px] font-medium text-fg-muted">
            Services <span className="ml-0.5 text-danger">*</span>
          </Label>
          {servicesCatalog.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : servicesCatalog.error ? (
            <div className="rounded-lg bg-danger-soft px-3 py-2 text-[12px] text-danger ring-1 ring-inset ring-danger/20">
              Couldn't load services: {(servicesCatalog.error as Error).message}
            </div>
          ) : (
            <ServicePicker
              nodes={servicesCatalog.data?.services ?? []}
              selected={selectedServices}
              onToggle={handleServiceToggle}
              placeholder="Filter services…"
            />
          )}
          {serviceError && (
            <div className="mt-1 text-[11px] text-danger">{serviceError}</div>
          )}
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
        onSubmit={onSubmit}
      />
    </>
  );
}
