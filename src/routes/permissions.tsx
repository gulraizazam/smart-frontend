import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Trash2,
  X,
} from 'lucide-react';
import { ListPageHeader } from '@/components/ui/list-page-header';
import { ListSearchInput } from '@/components/ui/list-search-input';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { PermissionFormDialog } from '@/components/permissions/permission-form-dialog';
import type {
  PermissionTreeChild,
  PermissionTreeNode,
  PermissionTreeResponse,
} from '@/components/permissions/types';
import { useAppDispatch, useAppSelector } from '@/store';
import { closeDialog, openDialog, setSearch } from '@/store/permissions-slice';

/**
 * Permissions — tree view.
 *
 * Mirrors the services-page idea (parents on top, children visually
 * nested) but with proper expand/collapse per parent group, since each
 * parent typically has 10–20 children. One round-trip:
 *
 *   GET /api/permissions/tree → { tree: [{ ...parent, children: [...] }] }
 *
 * Status / edit / delete actions stay on every row. Search filters across
 * both parents and children; any parent with matching descendants is
 * auto-expanded so the hits are visible without an extra click.
 */
export default function PermissionsPage() {
  const qc = useQueryClient();
  const dispatch = useAppDispatch();
  const { filters, dialog } = useAppSelector((s) => s.permissions);
  const { has } = usePermissions();

  const [searchInput, setSearchInput] = useState(filters.search);
  useEffect(() => {
    const t = setTimeout(() => {
      if (searchInput !== filters.search) dispatch(setSearch(searchInput.trim()));
    }, 250);
    return () => clearTimeout(t);
  }, [searchInput, filters.search, dispatch]);

  const tree = useQuery({
    queryKey: ['permissions', 'tree'],
    queryFn: () => api.get<PermissionTreeResponse>('/api/permissions/tree'),
    staleTime: 5 * 60 * 1000,
  });

  const perms = tree.data?.permissions ?? {};
  const canCreate = has('permissions_create') && perms.create !== false;
  const canEdit = perms.edit !== false;
  const canDelete = perms.delete !== false;

  const allNodes = tree.data?.tree ?? [];

  // Apply the search filter client-side. A parent is kept either because
  // it matches itself or because it has at least one matching child; in
  // the latter case we keep only the matching children to make the tree
  // feel like a real search result, not a list with collapsed misses.
  const needle = filters.search.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!needle) return allNodes;
    return allNodes
      .map((parent) => {
        const parentMatches = matchesNode(parent, needle);
        const matchingChildren = parent.children.filter((c) => matchesNode(c, needle));
        if (parentMatches) {
          return parent; // keep all children when the parent itself matches
        }
        if (matchingChildren.length > 0) {
          return { ...parent, children: matchingChildren };
        }
        return null;
      })
      .filter((n): n is PermissionTreeNode => n !== null);
  }, [allNodes, needle]);

  // Expand-state map. Default = all collapsed; when a search is active
  // the matched parents are forced open so the hits are visible.
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});
  const isExpanded = (id: number) => (needle ? true : !!expanded[id]);
  const toggleExpand = (id: number) =>
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));

  const expandAll = () =>
    setExpanded(Object.fromEntries(allNodes.map((n) => [n.id, true])));
  const collapseAll = () => setExpanded({});

  const totalChildren = useMemo(
    () => allNodes.reduce((acc, n) => acc + n.children.length, 0),
    [allNodes],
  );
  const totalNodes = allNodes.length + totalChildren;

  /* ─── Mutations ─── */

  const deleteMut = useMutation({
    mutationFn: (id: number) => api.delete(`/api/permissions/${id}`),
    onSuccess: () => {
      toast.error('Permission deleted');
      dispatch(closeDialog());
      qc.invalidateQueries({ queryKey: ['permissions'] });
    },
    onError: (err) =>
      toast.error((err as ApiError).message || 'Could not delete permission'),
  });

  const statusMut = useMutation({
    mutationFn: (vars: { id: number; status: 0 | 1 }) =>
      api.patch(`/api/permissions/${vars.id}/status`, { status: vars.status }),
    onSuccess: (_data, vars) => {
      if (vars.status === 1) toast.success('Permission activated');
      else toast.error('Permission deactivated');
      dispatch(closeDialog());
      qc.invalidateQueries({ queryKey: ['permissions'] });
    },
    onError: (err) =>
      toast.error((err as ApiError).message || 'Could not update status'),
  });

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader
        title="Permissions"
        total={totalNodes}
        actions={
          canCreate && (
            <Button size="sm" onClick={() => dispatch(openDialog({ kind: 'create' }))}>
              <Plus className="size-3.5" /> Add permission
            </Button>
          )
        }
      />

      <div className="flex flex-wrap items-center gap-1.5">
        <ListSearchInput
          value={searchInput}
          onChange={setSearchInput}
          placeholder="Search by name or title…"
          ariaLabel="Search permissions"
        />
        {!needle && allNodes.length > 0 && (
          <div className="ml-auto flex items-center gap-1">
            <button
              type="button"
              onClick={expandAll}
              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg px-2 text-[12px] font-medium text-fg-muted transition-colors hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            >
              Expand all
            </button>
            <button
              type="button"
              onClick={collapseAll}
              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg px-2 text-[12px] font-medium text-fg-muted transition-colors hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            >
              Collapse all
            </button>
          </div>
        )}
        {needle && (
          <button
            type="button"
            onClick={() => {
              setSearchInput('');
              dispatch(setSearch(''));
            }}
            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg px-2 text-[12.5px] font-medium text-fg-muted transition-colors hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          >
            <X className="size-3.5" /> Clear search
          </button>
        )}
      </div>

      {tree.isLoading && (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full rounded-lg" />
          ))}
        </div>
      )}

      {tree.error && (
        <Card className="overflow-hidden">
          <div className="border-t border-hairline bg-danger-soft px-4 py-3 text-[12.5px] text-danger">
            Couldn't load permissions: {(tree.error as Error).message}
          </div>
        </Card>
      )}

      {!tree.isLoading && filtered.length === 0 && (
        <Card className="overflow-hidden">
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <KeyRound className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">
              {needle ? 'No permissions match your search' : 'No permissions yet'}
            </h3>
            <p className="mt-1 max-w-xs text-[12.5px] text-fg-muted">
              {needle
                ? 'Try a different name or title.'
                : 'Add a permission to get started.'}
            </p>
          </div>
        </Card>
      )}

      {!tree.isLoading && filtered.length > 0 && (
        <div className="space-y-2">
          {filtered.map((node) => (
            <ParentGroup
              key={node.id}
              node={node}
              expanded={isExpanded(node.id)}
              onToggleExpand={() => toggleExpand(node.id)}
              canEdit={canEdit}
              canDelete={canDelete}
              onEdit={(id) => dispatch(openDialog({ kind: 'edit', permissionId: id }))}
              onStatus={(id, name, nextStatus) =>
                dispatch(openDialog({ kind: 'status', permissionId: id, name, nextStatus }))
              }
              onDelete={(id, name, isParent) =>
                dispatch(openDialog({ kind: 'delete', permissionId: id, name, isParent }))
              }
            />
          ))}
        </div>
      )}

      <PermissionFormDialog
        mode="create"
        open={dialog.kind === 'create'}
        onOpenChange={(o) => !o && dispatch(closeDialog())}
      />
      <PermissionFormDialog
        mode="edit"
        permissionId={dialog.kind === 'edit' ? dialog.permissionId : undefined}
        open={dialog.kind === 'edit'}
        onOpenChange={(o) => !o && dispatch(closeDialog())}
      />

      {/* Delete confirm */}
      <Dialog
        open={dialog.kind === 'delete'}
        onOpenChange={(o) => !o && !deleteMut.isPending && dispatch(closeDialog())}
      >
        <DialogContent className="max-w-md p-0 overflow-hidden">
          <DialogHero
            icon={Trash2}
            tone="danger"
            title="Delete permission?"
            description={
              <>
                {dialog.kind === 'delete' && (
                  <>
                    <code className="rounded bg-surface px-1 py-0.5 font-mono text-[12px]">
                      {dialog.name}
                    </code>{' '}
                    will be removed
                    {dialog.isParent && (
                      <>
                        {' '}
                        <span className="font-medium text-danger">along with every child permission under it</span>
                      </>
                    )}
                    . Roles that reference this permission will lose it.{' '}
                  </>
                )}
                <span className="font-medium text-danger">This cannot be undone.</span>
              </>
            }
          />
          {deleteMut.error && (
            <div
              role="alert"
              className="mx-5 mt-3 rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20"
            >
              {(deleteMut.error as ApiError).message}
            </div>
          )}
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => dispatch(closeDialog())}
              disabled={deleteMut.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => dialog.kind === 'delete' && deleteMut.mutate(dialog.permissionId)}
              disabled={deleteMut.isPending}
            >
              {deleteMut.isPending && <Loader2 className="size-4 animate-spin" />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Status confirm */}
      <Dialog
        open={dialog.kind === 'status'}
        onOpenChange={(o) => !o && !statusMut.isPending && dispatch(closeDialog())}
      >
        <DialogContent className="max-w-md p-0 overflow-hidden">
          {dialog.kind === 'status' && (
            <>
              <DialogHero
                icon={dialog.nextStatus === 1 ? Power : PowerOff}
                tone={dialog.nextStatus === 1 ? 'brand' : 'warning'}
                title={dialog.nextStatus === 1 ? 'Activate permission?' : 'Deactivate permission?'}
                description={
                  <>
                    <code className="rounded bg-surface px-1 py-0.5 font-mono text-[12px]">
                      {dialog.name}
                    </code>{' '}
                    {dialog.nextStatus === 1
                      ? 'will be granted to roles that include it again.'
                      : "will be hidden from new role assignments. Roles that already include it stay intact."}
                  </>
                }
              />
              {statusMut.error && (
                <div
                  role="alert"
                  className="mx-5 mt-3 rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20"
                >
                  {(statusMut.error as ApiError).message}
                </div>
              )}
              <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => dispatch(closeDialog())}
                  disabled={statusMut.isPending}
                >
                  Cancel
                </Button>
                <Button
                  variant={dialog.nextStatus === 1 ? 'primary' : 'danger'}
                  size="sm"
                  onClick={() =>
                    statusMut.mutate({ id: dialog.permissionId, status: dialog.nextStatus })
                  }
                  disabled={statusMut.isPending}
                >
                  {statusMut.isPending && <Loader2 className="size-4 animate-spin" />}
                  {dialog.nextStatus === 1 ? 'Activate' : 'Deactivate'}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ─────────────────── Components ─────────────────── */

function ParentGroup({
  node,
  expanded,
  onToggleExpand,
  canEdit,
  canDelete,
  onEdit,
  onStatus,
  onDelete,
}: {
  node: PermissionTreeNode;
  expanded: boolean;
  onToggleExpand: () => void;
  canEdit: boolean;
  canDelete: boolean;
  onEdit: (id: number) => void;
  onStatus: (id: number, name: string, nextStatus: 0 | 1) => void;
  onDelete: (id: number, name: string, isParent: boolean) => void;
}) {
  const childCount = node.children.length;
  const activeChildren = node.children.filter((c) => c.status).length;

  return (
    <Card className="overflow-hidden">
      {/* Header — clickable expand/collapse for the whole row.
          Action buttons stop propagation so they don't toggle the group. */}
      <button
        type="button"
        onClick={onToggleExpand}
        aria-expanded={expanded}
        className="flex w-full cursor-pointer items-center gap-3 border-b border-hairline px-4 py-3 text-left transition-colors hover:bg-surface/40 focus-visible:outline-none focus-visible:bg-surface/40"
        style={{ borderBottomWidth: expanded ? 1 : 0 }}
      >
        <span className="inline-flex size-5 shrink-0 items-center justify-center text-fg-subtle">
          {expanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        </span>
        <span
          className={cn(
            'inline-flex size-7 shrink-0 items-center justify-center rounded-md',
            'bg-brand-blue-soft text-brand-blue',
          )}
        >
          {expanded ? <FolderOpen className="size-3.5" /> : <Folder className="size-3.5" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate font-mono text-[13px] font-semibold text-fg">{node.name}</span>
            {!node.status && <Badge variant="danger" dot>Inactive</Badge>}
          </div>
          {node.title && (
            <div className="mt-0.5 truncate text-[11.5px] text-fg-muted">{node.title}</div>
          )}
        </div>
        <span className="shrink-0 text-[11px] text-fg-subtle nums-tabular">
          {activeChildren}/{childCount} active
        </span>
        <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
          {canEdit && (
            <RowIconAction
              icon={Pencil}
              label="Edit"
              onClick={() => onEdit(node.id)}
            />
          )}
          {canEdit && (
            <RowIconAction
              icon={node.status ? PowerOff : Power}
              label={node.status ? 'Deactivate' : 'Activate'}
              destructive={node.status}
              onClick={() => onStatus(node.id, node.name, node.status ? 0 : 1)}
            />
          )}
          {canDelete && (
            <RowIconAction
              icon={Trash2}
              label="Delete"
              destructive
              onClick={() => onDelete(node.id, node.name, true)}
            />
          )}
        </div>
      </button>

      {expanded && childCount === 0 && (
        <div className="px-4 py-3 text-center text-[12px] text-fg-subtle">
          No child permissions under this group.
        </div>
      )}

      {expanded && childCount > 0 && (
        <ul className="divide-y divide-hairline/70">
          {node.children.map((child) => (
            <ChildRow
              key={child.id}
              child={child}
              canEdit={canEdit}
              canDelete={canDelete}
              onEdit={onEdit}
              onStatus={onStatus}
              onDelete={onDelete}
            />
          ))}
        </ul>
      )}
    </Card>
  );
}

function ChildRow({
  child,
  canEdit,
  canDelete,
  onEdit,
  onStatus,
  onDelete,
}: {
  child: PermissionTreeChild;
  canEdit: boolean;
  canDelete: boolean;
  onEdit: (id: number) => void;
  onStatus: (id: number, name: string, nextStatus: 0 | 1) => void;
  onDelete: (id: number, name: string, isParent: boolean) => void;
}) {
  return (
    <li className="group flex items-center gap-3 px-4 py-2 pl-12 transition-colors hover:bg-surface/30">
      <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-accent-cyan-soft text-accent-cyan">
        <KeyRound className="size-3" />
      </span>
      <div className="min-w-0 flex-1">
        {canEdit ? (
          <button
            type="button"
            onClick={() => onEdit(child.id)}
            className="block max-w-full cursor-pointer truncate text-start font-mono text-[12px] font-medium text-fg transition-colors hover:text-accent-cyan focus-visible:outline-none focus-visible:underline"
          >
            {child.name}
          </button>
        ) : (
          <div className="truncate font-mono text-[12px] font-medium text-fg">{child.name}</div>
        )}
        {child.title && (
          <div className="mt-0.5 truncate text-[11px] text-fg-subtle">{child.title}</div>
        )}
      </div>
      {!child.status && <Badge variant="danger" dot>Inactive</Badge>}
      <div className="flex items-center gap-0.5">
        {canEdit && (
          <RowIconAction icon={Pencil} label="Edit" onClick={() => onEdit(child.id)} />
        )}
        {canEdit && (
          <RowIconAction
            icon={child.status ? PowerOff : Power}
            label={child.status ? 'Deactivate' : 'Activate'}
            destructive={child.status}
            onClick={() => onStatus(child.id, child.name, child.status ? 0 : 1)}
          />
        )}
        {canDelete && (
          <RowIconAction
            icon={Trash2}
            label="Delete"
            destructive
            onClick={() => onDelete(child.id, child.name, false)}
          />
        )}
      </div>
    </li>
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
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cn(
        'inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-fg-subtle transition-colors',
        'hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
        destructive ? 'hover:text-danger' : 'hover:text-fg',
      )}
    >
      <Icon className="size-3.5" />
    </button>
  );
}

/* ─────────────────── helpers ─────────────────── */

function matchesNode(
  node: PermissionTreeNode | PermissionTreeChild,
  needle: string,
): boolean {
  if (node.name.toLowerCase().includes(needle)) return true;
  if (node.title && node.title.toLowerCase().includes(needle)) return true;
  return false;
}
