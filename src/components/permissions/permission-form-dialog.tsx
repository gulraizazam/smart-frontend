import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, Shield } from 'lucide-react';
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
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import type {
  ParentGroupLookup,
  PermissionFormPayload,
  PermissionRow,
} from './types';

/**
 * Create / edit a permission. The form is small enough that a modal is
 * the right fit (unlike roles, which needed a dedicated page for the
 * permission matrix).
 *
 * Form wire:
 *   name       (required, unique on create, unique-except-self on update)
 *   title      (nullable) — display label
 *   parent_id  (nullable) — sentinel 0 means "top-level parent group"
 *   status     (bool)     — 1 = active
 *
 * `main_group` is derived server-side from parent_id so it isn't sent.
 */

const schema = z.object({
  name: z
    .string()
    .min(1, 'Permission name is required')
    .max(255)
    .regex(/^[a-z0-9_]+$/i, 'Use letters, digits, and underscores only'),
  title: z.string().max(255).optional().or(z.literal('')),
  /** `''` (empty) = no selection yet; `'0'` = top-level group; numeric string = parent id */
  parent_id: z.string(),
  status: z.union([z.literal('0'), z.literal('1')]),
});

type Values = z.infer<typeof schema>;

interface PermissionFormDialogProps {
  mode: 'create' | 'edit';
  permissionId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function PermissionFormDialog({
  mode,
  permissionId,
  open,
  onOpenChange,
}: PermissionFormDialogProps) {
  const lookup = useQuery({
    queryKey: ['permissions', 'form-lookup', mode, permissionId ?? 'new'],
    queryFn: () =>
      mode === 'create'
        ? api.get<{ permissions: ParentGroupLookup }>('/api/permissions/create')
        : api.get<{ permissions: ParentGroupLookup; permission: PermissionRow }>(
            `/api/permissions/${permissionId}/edit`,
          ),
    enabled: open && (mode === 'create' || permissionId != null),
    staleTime: 30_000,
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', title: '', parent_id: '0', status: '1' },
  });

  useEffect(() => {
    if (!open) return;
    if (mode === 'create') {
      reset({ name: '', title: '', parent_id: '0', status: '1' });
      return;
    }
    const p = (lookup.data as { permission?: PermissionRow } | undefined)?.permission;
    if (!p) return;
    reset({
      name: p.name ?? '',
      title: p.title ?? '',
      // null/undefined parent_id → top-level group sentinel "0"
      parent_id: p.parent_id != null ? String(p.parent_id) : '0',
      status: p.status ? '1' : '0',
    });
  }, [open, mode, lookup.data, reset]);

  // The backend returns a `{ id: "Label" }` map including two sentinels
  // (`''` and `0`). Filter out the "Select…" sentinel so the dropdown
  // always lands on a meaningful default (top-level group). When editing,
  // also skip the current permission's id — a record can't be its own
  // parent.
  const parentOptions = useMemo(() => {
    const raw: ParentGroupLookup = lookup.data?.permissions ?? {};
    const selfId = permissionId != null ? String(permissionId) : null;
    return Object.entries(raw)
      .filter(([id]) => id !== '' && (!selfId || id !== selfId))
      .map(([id, label]) => ({ id, label }));
  }, [lookup.data, permissionId]);

  const mutation = useFormDialogMutation<unknown, Values, Values>({
    mutationFn: (values) => {
      const body: PermissionFormPayload = {
        name: values.name,
        title: values.title || undefined,
        // '0' is the "make this a top-level parent group" sentinel. The DB
        // column `permissions.parent_id` is NOT NULL, so we send literal 0
        // here — sending null produced
        //   "Column 'parent_id' cannot be null"
        // on insert. The service derives `main_group` from `empty($parent_id)`
        // so 0 and null are equivalent for that branch.
        parent_id: values.parent_id === '0' ? 0 : Number(values.parent_id),
        status: values.status === '1' ? 1 : 0,
      };
      return mode === 'create'
        ? api.post('/api/permissions', body)
        : api.put(`/api/permissions/${permissionId}`, body);
    },
    invalidateKeys: [['permissions']],
    successMessage: mode === 'create' ? 'Permission created' : 'Permission updated',
    errorFallback: mode === 'create' ? 'Could not create permission' : 'Could not update permission',
    setError,
    fields: ['name', 'title', 'parent_id', 'status'],
    onClose: () => onOpenChange(false),
  });

  const isLoading = lookup.isLoading;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <DialogHero
          icon={Shield}
          title={mode === 'create' ? 'Add a permission' : 'Edit permission'}
          description="Granular capability keys assignable to roles."
        />

        {isLoading ? (
          <div className="flex items-center justify-center px-5 py-10 text-fg-muted text-[13px]">
            <Loader2 className="size-4 animate-spin mr-2" /> Loading…
          </div>
        ) : (
          <>
            <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="px-5 py-4 space-y-3" noValidate>
              <FormField
                label="Name"
                required
                error={errors.name?.message}
                description="Machine-readable key, e.g. leads_create"
              >
                <Input {...register('name')} autoComplete="off" className="h-9 font-mono" />
              </FormField>
              <FormField
                label="Title"
                error={errors.title?.message}
                description="Human-readable label shown on the role form"
              >
                <Input {...register('title')} autoComplete="off" className="h-9" />
              </FormField>
              <FormField label="Parent group" error={errors.parent_id?.message}>
                <Select {...register('parent_id')} className="h-9">
                  {parentOptions.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Status" error={errors.status?.message}>
                <Switch {...register('status')} />
              </FormField>
            </form>
            <FormDialogFooter
              mode={mode}
              isSubmitting={mutation.isPending}
              isDirty={isDirty}
              onCancel={() => onOpenChange(false)}
              onSubmit={handleSubmit((v) => mutation.mutate(v))}
              submitLabel={mode === 'create' ? 'Create permission' : 'Save changes'}
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
