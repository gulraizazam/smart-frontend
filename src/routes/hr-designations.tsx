import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Briefcase, Loader2, Pencil, Plus, Search, Tag, Trash2, X } from 'lucide-react';
import { FilterPill, RadioPicker } from '@/components/filters/filter-pill';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { DesignationFormDialog } from '@/components/hr/designation-form-dialog';
import type { DesignationRow } from '@/components/hr/designation-types';
import { useAppDispatch, useAppSelector } from '@/store';
import { closeDialog, openDialog } from '@/store/hr-designations-slice';

export default function HrDesignationsPage() {
  const qc = useQueryClient();
  const dispatch = useAppDispatch();
  const dialog = useAppSelector((s) => s.hrDesignations.dialog);
  const { has } = usePermissions();

  const canManage = has('hr_designations_manage');

  const list = useQuery({
    queryKey: ['hr-designations', 'list'],
    queryFn: () => api.get<DesignationRow[]>('/api/hr/designations'),
  });

  // Filters are client-side — the /index endpoint returns the full list
  // without search/status query params, and the catalogue is tiny enough
  // that a refetch per keystroke would be silly.
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | 'active' | 'inactive'>('');

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim().toLowerCase()), 200);
    return () => clearTimeout(t);
  }, [searchInput]);

  const all = list.data ?? [];
  const rows = useMemo(() => {
    let out = all;
    if (search) {
      out = out.filter(
        (r) =>
          r.name.toLowerCase().includes(search) ||
          (r.department?.name ?? '').toLowerCase().includes(search),
      );
    }
    if (statusFilter === 'active') out = out.filter((r) => r.active);
    else if (statusFilter === 'inactive') out = out.filter((r) => !r.active);
    return out;
  }, [all, search, statusFilter]);

  const hasFilters = !!search || !!statusFilter;

  const statusOptions = [
    { id: 'active', name: 'Active' },
    { id: 'inactive', name: 'Inactive' },
  ];
  const statusLabel = statusOptions.find((o) => o.id === statusFilter)?.name;

  const clearAll = () => {
    setSearchInput('');
    setStatusFilter('');
  };

  const deleteMut = useMutation({
    mutationFn: (id: number) => api.delete(`/api/hr/designations/${id}`),
    onSuccess: () => {
      toast.error('Designation deleted');
      dispatch(closeDialog());
      qc.invalidateQueries({ queryKey: ['hr-designations'] });
      // Employee filter pill reads from /api/hr/designations too — invalidate.
      qc.invalidateQueries({ queryKey: ['hr-designations', 'lookup'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not delete'),
  });

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Designations</h1>
          <p className="text-[12.5px] text-fg-muted">
            Job titles used across HR employee profiles.
          </p>
        </div>
        {canManage && (
          <div className="ml-auto">
            <Button size="sm" onClick={() => dispatch(openDialog({ kind: 'create' }))}>
              <Plus className="size-3.5" /> Add designation
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <div className="relative min-w-[220px] flex-1 basis-[260px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by name or department…"
            aria-label="Search designations"
            className="h-9 w-full rounded-lg bg-elevated pl-9 pr-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          />
        </div>
        <FilterPill
          icon={Tag}
          label="Status"
          value={statusLabel}
          onClear={() => setStatusFilter('')}
          popover={
            <RadioPicker
              title="Status"
              options={statusOptions}
              value={statusFilter}
              onChange={(v) => setStatusFilter((v || '') as '' | 'active' | 'inactive')}
            />
          }
        />
        {hasFilters && (
          <button
            type="button"
            onClick={clearAll}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[12.5px] font-medium text-fg-muted transition-colors hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          >
            <X className="size-3.5" /> Clear
          </button>
        )}
        {!list.isLoading && (
          <span className="ml-auto text-[11.5px] text-fg-subtle nums-tabular">
            {rows.length} of {all.length}
          </span>
        )}
      </div>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[44%] pl-4">Name</TableHead>
              <TableHead className="w-[32%]">Department</TableHead>
              <TableHead className="w-[14%]">Status</TableHead>
              <TableHead className="w-[120px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading &&
              Array.from({ length: 4 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-40" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-28" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
            {!list.isLoading &&
              rows.map((r) => (
                <TableRow key={r.id} className="group">
                  <TableCell className="py-2.5 pl-4">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-accent-cyan-soft text-accent-cyan">
                        <Briefcase className="size-3.5" />
                      </span>
                      <div className="min-w-0">
                        {canManage ? (
                          <button
                            type="button"
                            onClick={() => dispatch(openDialog({ kind: 'edit', designationId: r.id }))}
                            className="block max-w-full truncate text-start text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan focus-visible:outline-none focus-visible:underline"
                          >
                            {r.name}
                          </button>
                        ) : (
                          <div className="truncate text-[13px] font-medium text-fg">{r.name}</div>
                        )}
                        <div className="text-[11px] text-fg-subtle nums-tabular">ID {r.id}</div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
                    {r.department?.name ? (
                      <Badge variant="neutral">{r.department.name}</Badge>
                    ) : r.department_id != null ? (
                      <span className="nums-tabular">#{r.department_id}</span>
                    ) : (
                      <span className="text-fg-subtle">—</span>
                    )}
                  </TableCell>
                  <TableCell className="py-2.5">
                    {r.active ? (
                      <Badge variant="success" dot>Active</Badge>
                    ) : (
                      <Badge variant="danger" dot>Inactive</Badge>
                    )}
                  </TableCell>
                  <TableCell className="py-2.5 pr-3 text-end">
                    <div className="flex items-center justify-end gap-0.5">
                      {canManage && (
                        <RowIconAction
                          icon={Pencil}
                          label="Edit"
                          onClick={() => dispatch(openDialog({ kind: 'edit', designationId: r.id }))}
                        />
                      )}
                      {canManage && (
                        <RowIconAction
                          icon={Trash2}
                          label="Delete"
                          destructive
                          onClick={() => dispatch(openDialog({ kind: 'delete', designationId: r.id, name: r.name }))}
                        />
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
          </TableBody>
        </Table>

        {!list.isLoading && rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <Briefcase className="size-5 text-fg-subtle" />
            <div className="mt-2 text-[13px] font-medium text-fg">
              {hasFilters ? 'No designations match your filters' : 'No designations yet'}
            </div>
            <p className="mt-1 max-w-xs text-[12px] text-fg-muted">
              {hasFilters
                ? 'Try clearing filters or adjusting your search.'
                : 'Add a designation so employees can be assigned a job title.'}
            </p>
            {hasFilters && (
              <Button size="sm" variant="secondary" className="mt-4" onClick={clearAll}>
                Clear filters
              </Button>
            )}
          </div>
        )}

        {list.error && (
          <div className="border-t border-hairline bg-danger-soft px-4 py-3 text-[12.5px] text-danger">
            Couldn't load designations: {(list.error as Error).message}
          </div>
        )}
      </Card>

      <DesignationFormDialog
        mode="create"
        open={dialog.kind === 'create'}
        onOpenChange={(o) => !o && dispatch(closeDialog())}
      />
      <DesignationFormDialog
        mode="edit"
        designationId={dialog.kind === 'edit' ? dialog.designationId : undefined}
        open={dialog.kind === 'edit'}
        onOpenChange={(o) => !o && dispatch(closeDialog())}
      />

      <Dialog
        open={dialog.kind === 'delete'}
        onOpenChange={(o) => !o && !deleteMut.isPending && dispatch(closeDialog())}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="flex size-8 items-center justify-center rounded-full bg-danger-soft text-danger">
                <AlertTriangle className="size-4" />
              </span>
              Delete designation?
            </DialogTitle>
            <DialogDescription>
              {dialog.kind === 'delete' && (
                <>
                  <span className="font-medium text-fg">{dialog.name}</span> will be removed.
                </>
              )}{' '}
              The server will reject this if any employees still hold this designation — deactivate
              instead when there's history.
            </DialogDescription>
          </DialogHeader>
          {deleteMut.error && (
            <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              {(deleteMut.error as ApiError).message}
            </div>
          )}
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => dispatch(closeDialog())} disabled={deleteMut.isPending}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => dialog.kind === 'delete' && deleteMut.mutate(dialog.designationId)}
              disabled={deleteMut.isPending}
            >
              {deleteMut.isPending && <Loader2 className="size-4 animate-spin" />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function RowIconAction({
  icon: Icon,
  label,
  onClick,
  destructive,
}: {
  icon: typeof Pencil;
  label: string;
  onClick: () => void;
  destructive?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        'inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors',
        'hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
        destructive ? 'hover:text-danger' : 'hover:text-fg',
      )}
    >
      <Icon className="size-3.5" />
    </button>
  );
}
