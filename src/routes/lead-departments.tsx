import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, Pencil, Plus, Tag, Trash2 } from 'lucide-react';

import { api, ApiError } from '@/lib/api';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface LeadDepartment {
  id: number;
  name: string;
  sort_order: number;
  active: boolean;
  created_at?: string;
}

type DialogState =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; row: LeadDepartment }
  | { kind: 'confirm-delete'; row: LeadDepartment };

/**
 * Admin CRUD for the lead_departments reference table that powers the
 * Marketing dashboard's Department split panel + the Department dropdown
 * on the lead form.
 *
 * Kept intentionally lightweight — departments are a small, mostly-static
 * catalogue (5-15 rows per tenant), so no datatable / no pagination / no
 * status filter. Just list + create + edit + soft-delete.
 */
export default function LeadDepartmentsPage() {
  const qc = useQueryClient();
  const { has } = usePermissions();
  const canManage = has('leads.departments.manage');
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });

  const list = useQuery({
    queryKey: ['lead-departments'],
    queryFn: () => api.get<{ items: LeadDepartment[] }>('/api/lead-departments'),
    enabled: canManage,
    staleTime: 30_000,
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['lead-departments'] });
    // Also bust the lookup used by the lead form dropdown.
    qc.invalidateQueries({ queryKey: ['leads', 'departments-lookup'] });
  };

  if (!canManage) {
    return (
      <Card className="p-8 text-center">
        <p className="text-fg-muted">You are not authorized to manage lead departments.</p>
      </Card>
    );
  }

  const rows = list.data?.items ?? [];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Lead Departments</h1>
          <p className="text-13 text-fg-muted">
            Segment leads by medical / service department (Skin, Hair, Aesthetics, …). Used by the
            Marketing dashboard's Department split panel and the lead-create form.
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={() => setDialog({ kind: 'create' })}>
          <Plus className="size-4" /> New department
        </Button>
      </div>

      <Card>
        {list.isLoading ? (
          <div className="p-6 space-y-2">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        ) : rows.length === 0 ? (
          <div className="p-8 text-center text-fg-muted">
            No departments yet. Create your first one to enable the Marketing dashboard's Department split.
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead className="w-24">Sort</TableHead>
                <TableHead className="w-24">Status</TableHead>
                <TableHead className="w-32 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <Tag className="size-4 text-fg-muted" />
                      <span className="font-medium">{r.name}</span>
                    </div>
                  </TableCell>
                  <TableCell className="tabular-nums text-fg-muted">{r.sort_order}</TableCell>
                  <TableCell>
                    {r.active ? (
                      <Badge variant="neutral">Active</Badge>
                    ) : (
                      <Badge variant="neutral">Inactive</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <button
                      type="button"
                      onClick={() => setDialog({ kind: 'edit', row: r })}
                      className="mr-1 inline-flex size-8 items-center justify-center rounded hover:bg-surface"
                      aria-label={`Edit ${r.name}`}
                    >
                      <Pencil className="size-4 text-fg-muted" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDialog({ kind: 'confirm-delete', row: r })}
                      className="inline-flex size-8 items-center justify-center rounded hover:bg-surface"
                      aria-label={`Delete ${r.name}`}
                    >
                      <Trash2 className="size-4 text-danger" />
                    </button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      {(dialog.kind === 'create' || dialog.kind === 'edit') && (
        <DepartmentFormDialog
          initial={dialog.kind === 'edit' ? dialog.row : null}
          onClose={() => setDialog({ kind: 'none' })}
          onSaved={() => {
            invalidate();
            setDialog({ kind: 'none' });
          }}
        />
      )}

      {dialog.kind === 'confirm-delete' && (
        <DeleteConfirmDialog
          row={dialog.row}
          onClose={() => setDialog({ kind: 'none' })}
          onDeleted={() => {
            invalidate();
            setDialog({ kind: 'none' });
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function DepartmentFormDialog({
  initial,
  onClose,
  onSaved,
}: {
  initial: LeadDepartment | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [sortOrder, setSortOrder] = useState(String(initial?.sort_order ?? 0));
  const [active, setActive] = useState(initial?.active ?? true);
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: async () => {
      const body = { name: name.trim(), sort_order: Number(sortOrder) || 0, active };
      return initial
        ? api.patch(`/api/lead-departments/${initial.id}`, body)
        : api.post('/api/lead-departments', body);
    },
    onSuccess: () => {
      toast.success(initial ? 'Department updated.' : 'Department created.');
      onSaved();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.fieldErrors.name?.[0]) {
        setError(e.fieldErrors.name[0]);
      } else {
        setError((e as Error).message || 'Save failed.');
      }
    },
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={Tag}
          tone="brand"
          title={initial ? 'Edit department' : 'New department'}
          description="Displayed in the lead-create form and the Marketing dashboard's Department split."
        />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            save.mutate();
          }}
          className="space-y-3 px-5 pb-4"
        >
          <div>
            <label className="mb-1 block text-12 font-medium text-fg">Name</label>
            <Input
              value={name}
              onChange={(e) => setName(e.currentTarget.value)}
              autoFocus
              required
              maxLength={120}
              placeholder="e.g., Skin, Hair, Weight Loss"
            />
          </div>
          <div>
            <label className="mb-1 block text-12 font-medium text-fg">Sort order</label>
            <Input
              type="number"
              min={0}
              max={9999}
              value={sortOrder}
              onChange={(e) => setSortOrder(e.currentTarget.value)}
            />
            <p className="mt-0.5 text-11 text-fg-subtle">Lower numbers appear first in dropdowns.</p>
          </div>
          <label className="flex items-center gap-2 text-13">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.currentTarget.checked)}
            />
            <span>Active (available on the lead form)</span>
          </label>
          {error && (
            <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-12p5 text-danger ring-1 ring-inset ring-danger/20">
              {error}
            </div>
          )}
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button variant="secondary" size="sm" type="button" onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" disabled={save.isPending || !name.trim()}>
              {save.isPending && <Loader2 className="size-4 animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------

function DeleteConfirmDialog({
  row,
  onClose,
  onDeleted,
}: {
  row: LeadDepartment;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const del = useMutation({
    mutationFn: () => api.delete(`/api/lead-departments/${row.id}`),
    onSuccess: () => {
      toast.success('Department deleted.');
      onDeleted();
    },
    onError: (e) => setError((e as Error).message || 'Delete failed.'),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm p-0 overflow-hidden">
        <DialogHero
          icon={Trash2}
          tone="warning"
          title={`Delete "${row.name}"?`}
          description="Existing leads that use this department stay put (their department reference just becomes soft-deleted). New leads will no longer see this option."
        />
        {error && (
          <div role="alert" className="mx-5 mt-3 rounded-lg bg-danger-soft px-3 py-2 text-12p5 text-danger ring-1 ring-inset ring-danger/20">
            {error}
          </div>
        )}
        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={del.isPending}>
            Cancel
          </Button>
          <Button variant="danger" size="sm" onClick={() => del.mutate()} disabled={del.isPending}>
            {del.isPending && <Loader2 className="size-4 animate-spin" />}
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
