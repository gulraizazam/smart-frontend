import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, Check, ChevronRight, Loader2, Square } from 'lucide-react';
import { api } from '@/lib/api';
import { useFormDialogMutation } from '@/lib/use-form-dialog-mutation';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import type {
  PermissionCategories,
  PermissionGroup,
  RoleFormLookup,
  RolePayload,
} from './types';

/**
 * Role form — dedicated page for create / edit / duplicate.
 *
 * Pages beat modals here because the permission matrix is big: 15+ categories
 * × dozens of scopes each. A modal's 90vh cap meant the user was scrolling
 * inside an 800px window with Cmd-F disabled and no URL to share. The page
 * variant keeps a sticky header + footer so the save button is always in
 * reach, and the scope panel can stretch to full viewport height.
 */

const schema = z.object({
  name: z.string().min(1, 'Role name is required').max(255),
});

type Values = z.infer<typeof schema>;

export type RoleFormMode = 'create' | 'edit' | 'duplicate';

interface RoleFormProps {
  mode: RoleFormMode;
  /** Required for edit + duplicate. */
  roleId?: number;
}

export function RoleForm({ mode, roleId }: RoleFormProps) {
  const navigate = useNavigate();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Snapshot of the permission set the form was seeded with. We compare
  // the live `selected` set against this to know whether the user has
  // toggled anything — react-hook-form's `isDirty` only watches the
  // registered fields (just `name`), so without this snapshot the Save
  // button would stay disabled on a permission-only edit.
  const originalPermissionsRef = useRef<string>('');

  const lookup = useQuery({
    queryKey: ['roles', 'lookup', mode, roleId ?? 'new'],
    queryFn: () =>
      mode === 'create'
        ? api.get<RoleFormLookup>('/api/roles/create')
        : api.get<RoleFormLookup>(`/api/roles/${roleId}/edit`),
    enabled: mode === 'create' || roleId != null,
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
    defaultValues: { name: '' },
  });

  // Re-seed whenever the fetched role data lands.
  useEffect(() => {
    if (mode === 'create') {
      reset({ name: '' });
      setSelected(new Set());
      originalPermissionsRef.current = '';
      return;
    }
    if (!lookup.data) return;
    const role = lookup.data.role;
    reset({
      name:
        mode === 'duplicate' && role?.name
          ? `${role.name} (copy)`
          : (role?.name ?? ''),
    });

    // The role may carry permissions that the editor's checkbox grid
    // doesn't render — historically the legacy snake_case slugs
    // (`plans_cash_edit`) lived under the hidden parent_id=157 catalog
    // (status=0), while the editor only shows the new dotted catalog
    // (parent_id=909, status=1). Seeding `selected` with everything from
    // `allowed_permissions` meant the user couldn't see the legacy row
    // but it stayed in the Set on submit and `syncPermissions`
    // re-attached it — so toggling off the visible dotted slug was a
    // no-op end-to-end. Scope the seed (and therefore every save) to the
    // slugs the editor actually renders.
    const visible = new Set(collectAllNames(lookup.data.categories ?? {}));
    const allAllowed = Object.values(lookup.data.allowed_permissions ?? {});
    const seeded = allAllowed.filter((slug) => visible.has(slug));
    setSelected(new Set(seeded));
    originalPermissionsRef.current = serializeSet(seeded);
  }, [mode, lookup.data, reset]);

  // Treat a permission-set diff as a form-level dirty signal so the
  // Save button enables on permission-only edits.
  const permissionsDirty = useMemo(
    () => serializeSet(selected) !== originalPermissionsRef.current,
    [selected],
  );
  const canSave = isDirty || permissionsDirty;

  const submit = useFormDialogMutation<unknown, Values, Values>({
    mutationFn: (values) => {
      const body: RolePayload = {
        name: values.name,
        permission: Array.from(selected),
      };
      if (mode === 'create') return api.post('/api/roles', body);
      if (mode === 'duplicate') return api.post('/api/roles/duplicate', body);
      return api.put(`/api/roles/${roleId}`, body);
    },
    invalidateKeys: [['roles']],
    successMessage:
      mode === 'create'
        ? 'Role created'
        : mode === 'duplicate'
          ? 'Role duplicated'
          : 'Role updated',
    errorFallback:
      mode === 'create'
        ? 'Could not create role'
        : mode === 'duplicate'
          ? 'Could not duplicate role'
          : 'Could not update role',
    setError,
    fields: ['name'],
    onClose: () => navigate('/roles'),
  });

  const onSubmit = (values: Values) => submit.mutate(values);

  const categories = lookup.data?.categories ?? {};
  const totalScopes = useMemo(() => countScopes(categories), [categories]);
  const sourceName = lookup.data?.role?.name;

  const title =
    mode === 'create'
      ? 'Add a role'
      : mode === 'duplicate'
        ? `Duplicate ${sourceName ? `"${sourceName}"` : 'role'}`
        : sourceName
          ? `Edit ${sourceName}`
          : 'Edit role';

  const primaryLabel =
    mode === 'create' ? 'Create role' : mode === 'duplicate' ? 'Duplicate' : 'Save changes';

  if (lookup.isLoading) {
    return (
      <div className="mx-auto max-w-[1100px] space-y-4 px-4 py-5 sm:px-6 lg:px-8">
        <Skeleton className="h-7 w-48" />
        <Card className="p-5 space-y-4">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-40" />
          <Skeleton className="h-64 w-full" />
        </Card>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex min-h-[calc(100vh-48px)] flex-col">
      {/* Sticky header — back link, title, and primary actions. The save
          button sits here *and* in the page footer so a user reading from
          the top of the tree can act without scrolling back down. */}
      <div className="sticky top-0 z-20 border-b border-hairline bg-surface/85 backdrop-blur supports-[backdrop-filter]:bg-surface/70">
        <div className="mx-auto flex max-w-[1100px] items-center gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => navigate('/roles')}
            className="inline-flex items-center gap-1 text-[12.5px] text-fg-muted transition-colors hover:text-fg"
          >
            <ArrowLeft className="size-3.5" /> Roles
          </button>
          <div className="mx-1 h-4 w-px bg-hairline" aria-hidden />
          <h1 className="truncate text-[15px] font-semibold text-fg">{title}</h1>
          <div className="ml-auto flex items-center gap-1.5">
            <Button type="button" variant="secondary" size="sm" onClick={() => navigate('/roles')}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={submit.isPending || !canSave}>
              {submit.isPending && <Loader2 className="size-4 animate-spin" />}
              {primaryLabel}
            </Button>
          </div>
        </div>
      </div>

      <div className="mx-auto w-full max-w-[1100px] flex-1 space-y-4 px-4 py-5 sm:px-6 lg:px-8">
        <Card className="p-4 sm:p-5">
          <FormField label="Role name" required error={errors.name?.message}>
            <Input {...register('name')} autoComplete="off" className="h-9" />
          </FormField>
        </Card>

        <Card className="p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-baseline gap-2">
              <h2 className="text-[13px] font-semibold text-fg">Permissions</h2>
              {totalScopes > 0 && (
                <span className="text-[12px] text-fg-subtle nums-tabular">
                  {selected.size} of {totalScopes} selected
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setSelected(new Set(collectAllNames(categories)))}
                className="inline-flex h-7 items-center rounded-md px-2 text-[11.5px] font-medium text-fg-muted hover:bg-surface hover:text-fg"
              >
                Select all
              </button>
              <button
                type="button"
                onClick={() => setSelected(new Set())}
                className="inline-flex h-7 items-center rounded-md px-2 text-[11.5px] font-medium text-fg-muted hover:bg-surface hover:text-fg"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="space-y-2">
            {Object.entries(categories).map(([catName, groups]) => (
              <CategoryBlock
                key={catName}
                name={catName}
                groups={groups}
                selected={selected}
                onToggle={(names, on) => {
                  setSelected((prev) => {
                    const next = new Set(prev);
                    for (const n of names) {
                      if (on) next.add(n);
                      else next.delete(n);
                    }
                    return next;
                  });
                }}
              />
            ))}
            {Object.keys(categories).length === 0 && (
              <div className="rounded-lg border border-dashed border-hairline px-4 py-8 text-center text-[12.5px] text-fg-muted">
                No permissions available.
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* Bottom action strip — duplicate of the top so users scrolled
          deep into the tree don't have to scroll back to save. */}
      <div className="sticky bottom-0 z-10 border-t border-hairline bg-elevated/90 backdrop-blur supports-[backdrop-filter]:bg-elevated/70">
        <div className="mx-auto flex max-w-[1100px] items-center justify-end gap-1.5 px-4 py-2.5 sm:px-6 lg:px-8">
          <span className="mr-auto text-[12px] text-fg-subtle nums-tabular">
            {selected.size} permission{selected.size === 1 ? '' : 's'} selected
          </span>
          <Button type="button" variant="secondary" size="sm" onClick={() => navigate('/roles')}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={submit.isPending || !canSave}>
            {submit.isPending && <Loader2 className="size-4 animate-spin" />}
            {primaryLabel}
          </Button>
        </div>
      </div>
    </form>
  );
}

function CategoryBlock({
  name,
  groups,
  selected,
  onToggle,
}: {
  name: string;
  groups: Record<string, PermissionGroup>;
  selected: Set<string>;
  onToggle: (names: string[], on: boolean) => void;
}) {
  const [open, setOpen] = useState(true);
  const allNames = useMemo(() => collectGroupNames(groups), [groups]);
  const checkedCount = allNames.filter((n) => selected.has(n)).length;
  const allOn = checkedCount > 0 && checkedCount === allNames.length;

  return (
    <div className="rounded-lg ring-1 ring-inset ring-hairline bg-elevated">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-start"
      >
        <ChevronRight
          className={cn('size-3.5 shrink-0 text-fg-subtle transition-transform', open && 'rotate-90')}
        />
        <span className="text-[12.5px] font-semibold text-fg">{name}</span>
        <span className="ml-auto text-[11px] text-fg-subtle nums-tabular">
          {checkedCount} / {allNames.length}
        </span>
        <span
          role="checkbox"
          aria-checked={allOn}
          tabIndex={0}
          onClick={(e) => {
            e.stopPropagation();
            onToggle(allNames, !allOn);
          }}
          onKeyDown={(e) => {
            if (e.key === ' ' || e.key === 'Enter') {
              e.preventDefault();
              onToggle(allNames, !allOn);
            }
          }}
          className={cn(
            'inline-flex size-4 shrink-0 items-center justify-center rounded',
            allOn ? 'bg-accent-cyan text-brand-navy' : 'ring-1 ring-inset ring-hairline',
          )}
        >
          {allOn && <Check className="size-3" />}
        </span>
      </button>
      {open && (
        <div className="border-t border-hairline px-3 py-2 space-y-2.5">
          {Object.values(groups).map((group) => (
            <GroupRow key={group.id} group={group} selected={selected} onToggle={onToggle} />
          ))}
        </div>
      )}
    </div>
  );
}

function GroupRow({
  group,
  selected,
  onToggle,
}: {
  group: PermissionGroup;
  selected: Set<string>;
  onToggle: (names: string[], on: boolean) => void;
}) {
  const childNames = Object.keys(group.children);
  const allNames = [group.name, ...childNames];
  const groupOn = selected.has(group.name);
  const anyChildOn = childNames.some((n) => selected.has(n));

  return (
    <div>
      <label className="flex items-center gap-2 py-0.5 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={groupOn}
          onChange={(e) => onToggle(allNames, e.target.checked)}
          className="size-4 rounded accent-accent-cyan"
        />
        <span className="text-[12.5px] font-medium text-fg">{group.title}</span>
        {anyChildOn && !groupOn && (
          <span className="rounded-full bg-warning-soft px-1.5 py-px text-[10px] font-medium text-warning">
            partial
          </span>
        )}
      </label>
      {childNames.length > 0 && (
        <div className="ml-6 mt-1 grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
          {Object.values(group.children).map((leaf) => {
            const on = selected.has(leaf.name);
            return (
              <label key={leaf.id} className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={(e) => onToggle([leaf.name], e.target.checked)}
                  className="size-3.5 rounded accent-accent-cyan"
                />
                <span className="text-[12px] text-fg-muted">{leaf.title}</span>
              </label>
            );
          })}
        </div>
      )}
      {childNames.length === 0 && (
        <div className="ml-6 mt-0.5 inline-flex items-center gap-1 text-[11px] text-fg-subtle">
          <Square className="size-2.5" /> no sub-scopes
        </div>
      )}
    </div>
  );
}

function collectAllNames(cats: PermissionCategories): string[] {
  const out: string[] = [];
  for (const groups of Object.values(cats)) out.push(...collectGroupNames(groups));
  return out;
}

function collectGroupNames(groups: Record<string, PermissionGroup>): string[] {
  const out: string[] = [];
  for (const g of Object.values(groups)) out.push(g.name, ...Object.keys(g.children));
  return out;
}

function countScopes(cats: PermissionCategories): number {
  return collectAllNames(cats).length;
}

/**
 * Stable string key for a permission set so we can compare it cheaply
 * against the original snapshot. Sorting first is what makes order
 * irrelevant — `{a,b}` and `{b,a}` collapse to the same key.
 */
function serializeSet(values: Iterable<string>): string {
  return Array.from(values).sort().join(' ');
}
