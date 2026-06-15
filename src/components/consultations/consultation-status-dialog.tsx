import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, CheckCircle2, Loader2, Lock } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import { consultationsApi, type Consultancy } from '@/lib/consultations-api';
import {
  loadChildStatuses,
  normaliseStatusDropdown,
  useAllAppointmentStatuses,
  useAppointmentStatusTree,
  useCancellationReasons,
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
 * Cancellation reason: when the picked status carries `is_cancelled`,
 * a dedicated dropdown surfaces (sourced from /api/cancellation-reasons)
 * and a reason MUST be selected — backend rejects with 422 otherwise.
 */

interface Props {
  target: Consultancy | null;
  onOpenChange: (open: boolean) => void;
}

export function ConsultationStatusDialog({ target, onOpenChange }: Props) {
  const qc = useQueryClient();
  const open = !!target;

  const tree = useAppointmentStatusTree(target?.id, { enabled: open });
  // Cross-reference the modern dropdown payload to read flag fields
  // (`is_arrived`/`is_converted`/`is_unscheduled`) — `tree.data.base_-
  // appointments` only carries `is_comment`. Used for the inline
  // "this is auto-only" warning below.
  const allStatuses = useAllAppointmentStatuses({ enabled: open });

  const [baseId, setBaseId] = useState<string>('');
  const [childId, setChildId] = useState<string>('');
  const [children, setChildren] = useState<StatusBase[]>([]);
  const [childrenLoading, setChildrenLoading] = useState(false);
  const [reason, setReason] = useState('');
  const [cancellationReasonId, setCancellationReasonId] = useState<string>('');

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
    // Pre-fill the saved comment + cancellation reason so reopening the dialog
    // on an already-cancelled consultation shows what was entered, instead of
    // blank fields.
    setReason(tree.data.appointment?.reason ?? '');
    const savedReasonId = tree.data.appointment?.cancellation_reason_id;
    setCancellationReasonId(savedReasonId ? String(savedReasonId) : '');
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

  // is_cancelled detection. The base_appointments map is account-1-
  // scoped server-side (legacy bug), so cross-reference the flat
  // dropdown payload — same source already used for autoOnlyHint.
  const isCancelledStatus = useMemo<boolean>(() => {
    if (!selectedId) return false;
    const sel = allStatuses.data?.find((s) => String(s.id) === String(selectedId));
    return !!sel?.is_cancelled;
  }, [selectedId, allStatuses.data]);

  // Filter to consultation-scoped reasons. The seed stores each reason
  // twice — once per appointment_type_id (1 = Consultancy, 2 = Treatment)
  // — so without this the dropdown shows the same name twice. Matches
  // the legacy admin form which always submitted the consultation id.
  const cancellationReasons = useCancellationReasons({
    appointmentTypeId: 1,
    enabled: open && isCancelledStatus,
  });

  const mutation = useMutation({
    mutationFn: () =>
      consultationsApi.updateStatus(target!.id, {
        appointment_status_id: Number(selectedId),
        ...(reason ? { reason } : {}),
        ...(isCancelledStatus && cancellationReasonId
          ? { cancellation_reason_id: Number(cancellationReasonId) }
          : {}),
      }),
    onSuccess: () => {
      toast.success('Consultation status updated.');
      qc.invalidateQueries({ queryKey: ['consultations'] });
      qc.invalidateQueries({ queryKey: ['calendar', 'scheduled-consultations'], refetchType: 'all' });
      // The status-tree query (/api/appointments/show/status?id=…) is
      // keyed separately and caches the appointment's old status; if we
      // don't invalidate it, reopening the dialog shows stale data.
      qc.invalidateQueries({ queryKey: ['lookup', 'appointment-status-tree'] });
      // Cross-entity refresh — backend cascades the lead's status
      // (No-show → Open, Pending → Booked, Not Interested → Arrived).
      // Without this an open lead drawer / list shows stale state.
      qc.invalidateQueries({ queryKey: ['leads'] });
      onOpenChange(false);
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not update status.'),
  });

  // Inline guard message — fires when the operator picks an auto-only
  // status (Arrived/Converted/Un-Scheduled). The backend rejects these
  // via `AppointmentService::updateAppointmentStatus`'s flag guards
  // and the toast surfaces the API error, but a pre-emptive inline
  // hint reads better than waiting for the rejection.
  const autoOnlyHint = useMemo<string | null>(() => {
    if (!selectedId || !allStatuses.data) return null;
    const sel = allStatuses.data.find((s) => String(s.id) === String(selectedId));
    if (!sel) return null;
    if (sel.is_arrived) return 'Arrived is set automatically when the consultation invoice is paid.';
    if (sel.is_converted) return 'Converted is set automatically on the first package payment after the invoice.';
    if (sel.is_unscheduled) return 'Un-Scheduled is derived from a missing scheduled date/time and cannot be set manually.';
    return null;
  }, [selectedId, allStatuses.data]);

  // Lock the dropdown when the consultation's CURRENT status carries a
  // system-managed flag, OR the consultation has a paid invoice.
  // Backend rejects every status change in either case with a 422 from
  // `AppointmentService::updateAppointmentStatus`; pre-empt the false
  // affordance instead of letting the user pick → toast → guess again.
  //
  // Read the flags from `target.appointment_status` (the row already
  // carries them via `ConsultancyResource`) rather than cross-
  // referencing `useAllAppointmentStatuses`. The `/api/appointment_-
  // statuses/dropdown` endpoint that hook hits is gated on
  // `appointment_statuses_manage` and 403s for ordinary operators —
  // using row-attached flags keeps the lock working regardless of
  // whether that secondary query succeeded.
  const currentStatusFlags = target?.appointment_status ?? null;

  const isLockedStage = !!(
    target?.has_paid_invoice ||
    currentStatusFlags?.is_arrived ||
    currentStatusFlags?.is_converted ||
    currentStatusFlags?.is_unscheduled
  );

  // Most-specific-first: a paid invoice is the loudest constraint, and
  // unscheduled is the only one that can recover automatically.
  const lockReason = target?.has_paid_invoice
    ? 'Locked — the invoice is paid. Status cannot change for this consultation.'
    : currentStatusFlags?.is_arrived
      ? 'Locked — the consultation is at Arrived. Status updates when it is invoiced or marked no-show.'
      : currentStatusFlags?.is_converted
        ? 'Locked — converted on first package payment. Cannot change manually.'
        : currentStatusFlags?.is_unscheduled
          ? 'Locked — un-scheduled status is derived from a missing scheduled date/time.'
          : null;

  const baseOptions: StatusBase[] = normaliseStatusDropdown(tree.data?.base_appointment_statuses);
  // `tree.data.appointment_status_not_show` is the *config id* of the
  // "Didn't show up" status (config('constants.appointment_status_not_show'),
  // value 3). Legacy Blade stored it in a hidden form input for the
  // backend's no-show counter logic — it is NOT a list of statuses to
  // hide. Pre-fix the SPA misread the name and used it to filter the
  // dropdown, silently removing "Didn't show up" from operator choices.
  // No filtering applied here; auto-only statuses remain in the list
  // and surface their hint via `autoOnlyHint` when picked.
  const visibleBases = baseOptions;

  const hasChildren = children.length > 0;
  // Disabled when an auto-only status is picked — backend would reject
  // anyway, but blocking the click makes the contract explicit. Also
  // require a cancellation reason when the picked status is_cancelled.
  const canSubmit =
    !!selectedId
    && (!showReason || reason.trim().length > 0)
    && (!isCancelledStatus || !!cancellationReasonId)
    && !autoOnlyHint;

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
          {isLockedStage ? (
            <div className="space-y-2">
              <Label>Current status</Label>
              <div
                className="flex items-center gap-2 rounded-lg bg-surface/40 px-3 py-2 ring-1 ring-inset ring-hairline"
                aria-label={`Status: ${currentStatus?.name ?? ''} (locked)`}
              >
                <span className="flex-1 text-13 font-medium text-fg">
                  {currentStatus?.name ?? '—'}
                </span>
                <Lock className="size-3.5 text-fg-subtle" aria-hidden />
              </div>
              {lockReason && (
                <p className="text-12 leading-snug text-fg-subtle">{lockReason}</p>
              )}
            </div>
          ) : (
            <>
              {/*
                Radio-list instead of a dropdown. The Select component's
                popover is positioned relative to the dialog and
                clipped against `DialogContent`'s `overflow-hidden`
                boundary — for a short curated list of statuses (≤10
                in any seed) it's also strictly worse UX than seeing
                every option at a glance, so the radio list wins on
                both clipping and clarity. Cancellation reason below
                stays a `<Select>` (its catalogue is longer + benefits
                from the search box).
              */}
              <div>
                <Label>
                  Status <span className="text-danger">*</span>
                </Label>
                <div
                  role="radiogroup"
                  aria-label="Status"
                  className="mt-1.5 space-y-1.5"
                >
                  {visibleBases.map((s) => (
                    <StatusRadio
                      key={s.id}
                      label={s.name}
                      selected={String(s.id) === baseId}
                      disabled={tree.isLoading || mutation.isPending}
                      onSelect={() => setBaseId(String(s.id))}
                    />
                  ))}
                </div>
              </div>

              {baseId && hasChildren && (
                <div>
                  <Label>
                    Child status <span className="text-danger">*</span>
                  </Label>
                  <div
                    role="radiogroup"
                    aria-label="Child status"
                    className="mt-1.5 space-y-1.5"
                  >
                    {children.map((s) => (
                      <StatusRadio
                        key={s.id}
                        label={s.name}
                        selected={String(s.id) === childId}
                        disabled={childrenLoading || mutation.isPending}
                        onSelect={() => setChildId(String(s.id))}
                      />
                    ))}
                  </div>
                </div>
              )}

              {isCancelledStatus && (
                <div>
                  <Label htmlFor="status-cancellation-reason">
                    Cancellation reason <span className="text-danger">*</span>
                  </Label>
                  <Select
                    id="status-cancellation-reason"
                    value={cancellationReasonId}
                    onChange={(e) => setCancellationReasonId(e.target.value)}
                    disabled={cancellationReasons.isLoading || mutation.isPending}
                  >
                    <option value="">
                      {cancellationReasons.isLoading
                        ? 'Loading reasons…'
                        : (cancellationReasons.data?.length
                          ? 'Select cancellation reason…'
                          : 'No cancellation reasons configured')}
                    </option>
                    {cancellationReasons.data?.map((r) => (
                      <option key={r.id} value={r.id}>{r.name}</option>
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
                    className="w-full rounded-lg bg-elevated px-3 py-2 text-13 text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                  />
                </div>
              )}

              {autoOnlyHint && (
                <div className="rounded-lg bg-amber-50 px-3 py-2 text-12 text-amber-800 ring-1 ring-inset ring-amber-200">
                  {autoOnlyHint}
                </div>
              )}

              {tree.isLoading && (
                <div className="flex items-center gap-2 text-12p5 text-fg-muted">
                  <Loader2 className="size-3.5 animate-spin" /> Loading status options…
                </div>
              )}
            </>
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={mutation.isPending}>
            {isLockedStage ? 'Close' : 'Cancel'}
          </Button>
          {!isLockedStage && (
            <Button
              size="sm"
              onClick={() => mutation.mutate()}
              disabled={!canSubmit || mutation.isPending}
            >
              {mutation.isPending && <Loader2 className="size-3.5 animate-spin" />}
              Update
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Single status option rendered as a radio button. Used by the
 * status-base and status-child pickers — replaces the dropdown
 * that was clipping against the dialog's `overflow-hidden` boundary.
 *
 * Click anywhere on the row to select. Keyboard support comes from
 * the native button element + the parent radiogroup. Selected state
 * gets a tinted background + accent ring + check icon.
 */
function StatusRadio({
  label,
  selected,
  disabled,
  onSelect,
}: {
  label: string;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      disabled={disabled}
      className={cn(
        'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-13 transition-colors ring-1 ring-inset',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
        selected
          ? 'bg-accent-cyan/10 ring-accent-cyan/40 text-fg'
          : 'bg-elevated ring-hairline text-fg hover:bg-surface',
        'disabled:cursor-not-allowed disabled:opacity-50',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'flex size-4 shrink-0 items-center justify-center rounded-full ring-1 ring-inset transition-colors',
          selected ? 'ring-accent-cyan' : 'ring-hairline',
        )}
      >
        {selected && <Check className="size-3 text-accent-cyan" strokeWidth={3} />}
      </span>
      <span className="flex-1">{label}</span>
    </button>
  );
}
