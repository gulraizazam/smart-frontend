import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { consultationsApi, type Consultancy } from '@/lib/consultations-api';
import {
  loadChildStatuses,
  normaliseStatusDropdown,
  useAppointmentStatusTree,
  type StatusBase,
} from '@/lib/lookups';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';

/**
 * Update a consultation's status.
 *
 * The legacy flow is a two-level tree: pick a "base" (parent) status →
 * children may exist → pick one. Whether a "reason" textarea is shown
 * depends on the selected status's `is_comment` flag, resolved via the
 * `base_appointments` map returned by /api/appointments/show/status.
 *
 * Save endpoint: PUT /api/consultancy/{id}/status — accepts
 *   { appointment_status_id, reason?, cancellation_reason_id?, send_message? }.
 *
 * cancellation_reason_id is not wired into the UI yet — no dropdown API
 * exists for cancellation reasons; tracked separately in the plan.
 */

interface Props {
  target: Consultancy | null;
  onOpenChange: (open: boolean) => void;
}

export function ConsultationStatusDialog({ target, onOpenChange }: Props) {
  const qc = useQueryClient();
  const open = !!target;

  const tree = useAppointmentStatusTree(target?.id, { enabled: open });

  const [baseId, setBaseId] = useState<string>('');
  const [childId, setChildId] = useState<string>('');
  const [children, setChildren] = useState<StatusBase[]>([]);
  const [childrenLoading, setChildrenLoading] = useState(false);
  const [reason, setReason] = useState('');

  // Seed from the server payload once it lands. The current appointment's
  // status may be a parent (no child) or a child (show the parent as the
  // base and the current status as the child selection).
  //
  // Parent-id resolution order:
  //   1. `appointment.appointment_status.parent_id` — the loaded
  //      relation on the appointment. Most reliable when the backend
  //      eager-loads the relation.
  //   2. `base_appointments[currentId]?.parent_id` — the lookup map the
  //      endpoint returns. It's filtered by `account_id=1` server-side
  //      (a known legacy bug), so for any other account it will simply
  //      be empty — hence the fallback chain.
  useEffect(() => {
    if (!tree.data) return;
    const status = tree.data.appointment?.appointment_status;
    const currentId = status?.id ?? tree.data.appointment?.appointment_status_id;
    if (!currentId) {
      setBaseId('');
      setChildId('');
      setChildren([]);
      return;
    }
    const map = tree.data.base_appointments ?? {};
    const parentId =
      (status?.parent_id ?? null) ??
      (map[String(currentId)]?.parent_id ?? null) ??
      null;
    const initialChildren = normaliseStatusDropdown(tree.data.appointment_statuses);
    if (parentId) {
      setBaseId(String(parentId));
      setChildId(String(currentId));
      setChildren(initialChildren);
    } else {
      setBaseId(String(currentId));
      setChildId('');
      setChildren(initialChildren);
    }
    setReason('');
  }, [tree.data]);

  // When the user switches the parent, fetch the children for that
  // parent. If the parent has no children we clear the child field.
  useEffect(() => {
    if (!open || !baseId) {
      setChildren([]);
      setChildId('');
      return;
    }
    let cancelled = false;
    setChildrenLoading(true);
    loadChildStatuses(Number(baseId))
      .then((items) => {
        if (cancelled) return;
        setChildren(items);
        // If the currently-selected child doesn't belong to this parent, clear it.
        if (!items.some((s) => String(s.id) === childId)) setChildId('');
      })
      .finally(() => {
        if (!cancelled) setChildrenLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // We intentionally exclude `childId` — it's set inside and would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseId, open]);

  const selectedId = childId || baseId;
  const selectedStatus = useMemo(() => {
    if (!selectedId) return null;
    const map = tree.data?.base_appointments ?? {};
    return map[String(selectedId)] ?? null;
  }, [selectedId, tree.data]);

  /**
   * Treat `is_comment` as truthy only for the literal `1` / `true` /
   * `'1'`. The backend column is a MySQL TINYINT serialised as the
   * string `"0"` or `"1"`; `!!'0'` is `true` in JS so a naive bool
   * coercion silently shows the textarea for every status. Also
   * prefer the flag on the appointment's loaded `appointment_status`
   * relation when we're still on the current status — the
   * `base_appointments` map is account-1-scoped server-side (legacy
   * bug) so it's empty for other accounts.
   */
  const isFlagTrue = (v: unknown): boolean => v === 1 || v === true || v === '1';
  const currentStatus = tree.data?.appointment?.appointment_status;
  const onCurrentStatus =
    !!currentStatus?.id && String(currentStatus.id) === String(selectedId);
  const showReason = onCurrentStatus
    ? isFlagTrue(currentStatus?.is_comment)
    : isFlagTrue(selectedStatus?.is_comment);

  const mutation = useMutation({
    mutationFn: () =>
      consultationsApi.updateStatus(target!.id, {
        appointment_status_id: Number(selectedId),
        ...(reason ? { reason } : {}),
      }),
    onSuccess: () => {
      toast.success('Consultation status updated.');
      qc.invalidateQueries({ queryKey: ['consultations'] });
      qc.invalidateQueries({ queryKey: ['calendar', 'scheduled'] });
      // The status-tree query (/api/appointments/show/status?id=…) is
      // keyed separately and caches the appointment's old status; if we
      // don't invalidate it, reopening the dialog shows stale data.
      qc.invalidateQueries({ queryKey: ['lookup', 'appointment-status-tree'] });
      onOpenChange(false);
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not update status.'),
  });

  const baseOptions: StatusBase[] = normaliseStatusDropdown(tree.data?.base_appointment_statuses);
  const hiddenIds = new Set(
    (Array.isArray(tree.data?.appointment_status_not_show)
      ? (tree.data?.appointment_status_not_show as number[])
      : tree.data?.appointment_status_not_show != null
        ? [tree.data?.appointment_status_not_show as number]
        : []
    ).map((x) => Number(x)),
  );
  const visibleBases = baseOptions.filter((b) => !hiddenIds.has(Number(b.id)));

  const hasChildren = children.length > 0;
  const canSubmit = !!selectedId && (!showReason || reason.trim().length > 0);

  const targetName = target?.patient?.name ?? target?.name ?? (target ? `#${target.id}` : '');

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !mutation.isPending && onOpenChange(false)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={CheckCircle2}
          title="Update status"
          description={target ? (
            <>
              Change the status of{' '}
              <span className="font-medium text-fg">{targetName}</span>.
            </>
          ) : undefined}
        />

        <div className="px-5 py-4 space-y-3">
          <div>
            <Label htmlFor="status-base">
              Status <span className="text-danger">*</span>
            </Label>
            <Select
              id="status-base"
              value={baseId}
              onChange={(e) => setBaseId(e.target.value)}
              disabled={tree.isLoading || mutation.isPending}
            >
              <option value="">Select status…</option>
              {visibleBases.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </Select>
          </div>

          {baseId && hasChildren && (
            <div>
              <Label htmlFor="status-child">
                Child status <span className="text-danger">*</span>
              </Label>
              <Select
                id="status-child"
                value={childId}
                onChange={(e) => setChildId(e.target.value)}
                disabled={childrenLoading || mutation.isPending}
              >
                <option value="">Select child status…</option>
                {children.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </Select>
            </div>
          )}

          {showReason && (
            <div>
              <Label htmlFor="status-reason">
                Comment <span className="text-danger">*</span>
              </Label>
              <textarea
                id="status-reason"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Add a note for this status change…"
                className="w-full rounded-lg bg-elevated px-3 py-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
              />
            </div>
          )}

          {tree.isLoading && (
            <div className="flex items-center gap-2 text-[12.5px] text-fg-muted">
              <Loader2 className="size-3.5 animate-spin" /> Loading status options…
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={() => mutation.mutate()}
            disabled={!canSubmit || mutation.isPending}
          >
            {mutation.isPending && <Loader2 className="size-3.5 animate-spin" />}
            Update
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
