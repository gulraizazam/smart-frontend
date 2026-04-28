import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { treatmentsApi, type Treatment } from '@/lib/treatments-api';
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
 * Update a treatment's status.
 *
 * Logic is identical to the consultation status dialog — appointment
 * statuses are a flat universe shared across consultations + treatments,
 * the same `appointment-status-tree` lookup feeds both. Only the
 * mutation endpoint differs (`treatmentsApi.updateStatus`) and the
 * cache invalidation key ('treatments').
 */
interface Props {
  target: Treatment | null;
  onOpenChange: (open: boolean) => void;
}

export function TreatmentStatusDialog({ target, onOpenChange }: Props) {
  const qc = useQueryClient();
  const open = !!target;

  const tree = useAppointmentStatusTree(target?.id, { enabled: open });

  const [baseId, setBaseId] = useState<string>('');
  const [childId, setChildId] = useState<string>('');
  const [children, setChildren] = useState<StatusBase[]>([]);
  const [childrenLoading, setChildrenLoading] = useState(false);
  const [reason, setReason] = useState('');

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
        if (!items.some((s) => String(s.id) === childId)) setChildId('');
      })
      .finally(() => {
        if (!cancelled) setChildrenLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseId, open]);

  const selectedId = childId || baseId;
  const selectedStatus = useMemo(() => {
    if (!selectedId) return null;
    const map = tree.data?.base_appointments ?? {};
    return map[String(selectedId)] ?? null;
  }, [selectedId, tree.data]);

  const isFlagTrue = (v: unknown): boolean => v === 1 || v === true || v === '1';
  const currentStatus = tree.data?.appointment?.appointment_status;
  const onCurrentStatus =
    !!currentStatus?.id && String(currentStatus.id) === String(selectedId);
  const showReason = onCurrentStatus
    ? isFlagTrue(currentStatus?.is_comment)
    : isFlagTrue(selectedStatus?.is_comment);

  const mutation = useMutation({
    mutationFn: () =>
      treatmentsApi.updateStatus(target!.id, {
        appointment_status_id: Number(selectedId),
        ...(reason ? { reason } : {}),
      }),
    onSuccess: () => {
      toast.success('Treatment status updated.');
      qc.invalidateQueries({ queryKey: ['treatments'] });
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

        <DialogFooter className="border-t border-hairline px-5 py-3">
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
