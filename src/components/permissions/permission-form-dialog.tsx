import { useEffect, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, Shield } from 'lucide-react';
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
  const qc = useQueryClient();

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
    formState: { errors, isSubmitting },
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

  const submit = useMutation({
    mutationFn: (values: Values) => {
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
    onSuccess: () => {
      toast.success(mode === 'create' ? 'Permission created' : 'Permission updated');
      qc.invalidateQueries({ queryKey: ['permissions', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['permissions', 'parent-groups'] });
      if (mode === 'edit' && permissionId != null) {
        qc.invalidateQueries({ queryKey: ['permissions', 'form-lookup', 'edit', permissionId] });
      }
      onOpenChange(false);
    },
    onError: (err) => {
      toast.error(
        (err as Error).message ||
          (mode === 'create' ? 'Could not create permission' : 'Could not update permission'),
      );
    },
  });

  const onSubmit = async (values: Values) => {
    try {
      await submit.mutateAsync(values);
    } catch (err) {
      if (err instanceof ApiError) {
        for (const [field, messages] of Object.entries(err.fieldErrors)) {
          if (field === 'name' || field === 'title' || field === 'parent_id' || field === 'status') {
            setError(field as keyof Values, { message: messages[0] });
          }
        }
      }
    }
  };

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
          <form onSubmit={handleSubmit(onSubmit)} className="px-5 py-4 space-y-3" noValidate>
            <Field label="Name" required error={errors.name?.message} hint="Machine-readable key, e.g. leads_create">
              <Input {...register('name')} autoComplete="off" className="h-9 font-mono" />
            </Field>
            <Field label="Title" error={errors.title?.message} hint="Human-readable label shown on the role form">
              <Input {...register('title')} autoComplete="off" className="h-9" />
            </Field>
            <Field label="Parent group" error={errors.parent_id?.message}>
              <Select {...register('parent_id')} className="h-9">
                {parentOptions.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Status" error={errors.status?.message}>
              <Switch {...register('status')} />
            </Field>

            <DialogFooter className="-mx-5 -mb-4 mt-4 border-t border-hairline bg-surface/30 px-5 py-3">
              <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isSubmitting}>
                {isSubmitting && <Loader2 className="size-4 animate-spin" />}
                {mode === 'create' ? 'Create permission' : 'Save changes'}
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
