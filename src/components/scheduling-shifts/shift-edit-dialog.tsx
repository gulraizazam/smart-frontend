import { useEffect, useState } from 'react';
import {
  CalendarClock,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react';
import { ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import {
  useStoreShifts,
  useDeleteShiftsForDate,
  useDeleteSingleShift,
  type ScheduleShift,
} from '@/lib/schedule-api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Select } from '@/components/ui/select';
import {
  TIME_OPTIONS_24H,
  findShiftOverlapError,
  to12h,
  trimSeconds,
} from './time-options';

/**
 * Add / edit / clear all shifts for a given resource on a single date.
 *
 * Mirrors the legacy add-shift modal: N rows of `start_time → end_time`,
 * each anchored to a 30-min grid. We let the operator queue several rows
 * before saving so the resource can be split across non-contiguous blocks
 * (the typical "morning + evening" rota). The "Delete all shifts" button
 * (edit mode only) clears the day in one shot.
 */

interface ShiftRow {
  /**
   * Server-side row id when this row corresponds to a saved shift; absent
   * for rows the operator has just added in the dialog. Used to wire the
   * per-row trash button to `delete-single-shift` so the operator can drop
   * one shift without re-saving the whole day.
   */
  id?: number;
  start_time: string;
  end_time: string;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  resourceId: number;
  resourceName: string;
  locationId: number;
  date: string;        // YYYY-MM-DD
  dayLabel: string;    // human-readable: "Mon, Feb 16, 2026"
  /** Existing shifts for the day; when empty we treat it as create mode. */
  existing: ScheduleShift[];
  /**
   * Permission gates — passed from the page so this dialog renders the
   * right action set per role. Without these, a view-only role
   * (`scheduling_shifts.list.view` only) saw the "Delete all shifts"
   * button and could wipe a doctor's day. Server enforcement is
   * independent; these hide the UI affordance and disable inputs to match.
   */
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

const DEFAULT_SHIFT: ShiftRow = { start_time: '10:00', end_time: '19:00' };

export function ShiftEditDialog({
  open,
  onOpenChange,
  resourceId,
  resourceName,
  locationId,
  date,
  dayLabel,
  existing,
  canCreate,
  canEdit,
  canDelete,
}: Props) {
  const [rows, setRows] = useState<ShiftRow[]>([{ ...DEFAULT_SHIFT }]);
  const [error, setError] = useState<string | null>(null);

  const isEdit = existing.length > 0;
  // Save covers both writes: create-mode save needs
  // `scheduling_shifts.create`, edit-mode save needs
  // `scheduling_shifts.edit`. Without the gate the button bounces off
  // the server with a 403 toast, so hide it instead.
  const canSave = isEdit ? canEdit : canCreate;
  // True when the role can't change anything in this dialog — used to
  // disable the time selects so view-only operators can inspect shifts
  // without producing dirty state that goes nowhere on close.
  const readOnly = !canSave && !canDelete;

  const storeMut = useStoreShifts();
  const deleteAllMut = useDeleteShiftsForDate();
  const deleteOneMut = useDeleteSingleShift();

  // Seed every time the dialog opens for a (potentially) new target.
  useEffect(() => {
    if (!open) return;
    setError(null);
    if (existing.length > 0) {
      setRows(
        existing
          .slice()
          .sort((a, b) => a.start_time.localeCompare(b.start_time))
          .map((s) => ({
            id: s.id,
            start_time: trimSeconds(s.start_time),
            end_time: trimSeconds(s.end_time),
          })),
      );
    } else {
      setRows([{ ...DEFAULT_SHIFT }]);
    }
  }, [open, existing]);

  const updateRow = (i: number, patch: Partial<ShiftRow>) => {
    setRows((cur) => cur.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  };

  const addRow = () => {
    setRows((cur) => [...cur, { ...DEFAULT_SHIFT }]);
  };

  const removeRow = async (i: number) => {
    const row = rows[i];
    // Persisted rows hit the API so the change sticks even if the operator
    // closes the dialog without saving; in-memory rows just drop locally.
    if (row?.id) {
      setError(null);
      try {
        await deleteOneMut.mutateAsync(row.id);
        toast.success('Shift deleted.');
        setRows((cur) => {
          const next = cur.filter((_, idx) => idx !== i);
          return next.length === 0 ? [{ ...DEFAULT_SHIFT }] : next;
        });
        // Closing on last-row delete keeps parity with "Delete all shifts".
        if (rows.length === 1) onOpenChange(false);
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err.message
            : (err as Error).message || 'Could not delete shift.',
        );
      }
      return;
    }
    setRows((cur) => (cur.length === 1 ? cur : cur.filter((_, idx) => idx !== i)));
  };

  const onSubmit = async () => {
    setError(null);
    const valid = rows.every((r) => r.start_time && r.end_time);
    if (!valid) {
      setError('Pick a start and end time for every shift.');
      return;
    }
    const overlap = findShiftOverlapError(rows);
    if (overlap) {
      setError(overlap);
      return;
    }

    try {
      await storeMut.mutateAsync({
        resource_id: resourceId,
        location_id: locationId,
        date,
        shifts: rows.map((r) => ({ start_time: r.start_time, end_time: r.end_time })),
      });
      toast.success(isEdit ? 'Shifts updated.' : 'Shift saved.');
      onOpenChange(false);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : (err as Error).message || 'Could not save shifts.';
      setError(msg);
    }
  };

  const onDeleteAll = async () => {
    setError(null);
    try {
      await deleteAllMut.mutateAsync({
        resource_id: resourceId,
        location_id: locationId,
        date,
      });
      toast.success('All shifts cleared.');
      onOpenChange(false);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : (err as Error).message || 'Could not delete shifts.';
      setError(msg);
    }
  };

  const busy = storeMut.isPending || deleteAllMut.isPending || deleteOneMut.isPending;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onOpenChange(false)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={CalendarClock}
          title={readOnly ? 'Shifts' : isEdit ? 'Edit shifts' : 'Add shift'}
          description={
            <>
              <span className="font-medium text-fg">{resourceName}</span> · {dayLabel}
            </>
          }
        />

        <div className="px-5 py-4 space-y-3">
          {rows.map((row, i) => (
            <div
              key={i}
              className="flex items-center gap-2 rounded-lg bg-surface/40 px-3 py-2 ring-1 ring-inset ring-hairline"
            >
              <span className="text-[11px] font-semibold uppercase tracking-wide text-fg-subtle w-8">
                #{i + 1}
              </span>
              <Select
                value={row.start_time}
                onChange={(e) => updateRow(i, { start_time: e.target.value })}
                className="h-9 flex-1"
                searchable={false}
                disabled={readOnly}
              >
                {TIME_OPTIONS_24H.map((t) => (
                  <option key={`s-${i}-${t}`} value={t}>
                    {to12h(t)}
                  </option>
                ))}
              </Select>
              <span className="text-[11.5px] text-fg-subtle">to</span>
              <Select
                value={row.end_time}
                onChange={(e) => updateRow(i, { end_time: e.target.value })}
                className="h-9 flex-1"
                searchable={false}
                disabled={readOnly}
              >
                {TIME_OPTIONS_24H.map((t) => (
                  <option key={`e-${i}-${t}`} value={t}>
                    {to12h(t)}
                  </option>
                ))}
                <option value="00:00">12:00am (midnight)</option>
              </Select>
              {/* Per-row trash. Persisted rows hit the destroy gate; brand-
                  new in-memory rows just drop locally and ride along with
                  the canSave (create/edit) gate so view-only users don't
                  see a phantom remove affordance. */}
              {((row.id && canDelete) || (!row.id && canSave)) && (
                <button
                  type="button"
                  aria-label={row.id ? 'Delete this shift' : 'Remove shift'}
                  title={row.id ? 'Delete this shift' : 'Remove'}
                  onClick={() => removeRow(i)}
                  disabled={busy || (!row.id && rows.length === 1)}
                  className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle hover:bg-surface hover:text-danger disabled:opacity-40 disabled:hover:text-fg-subtle"
                >
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </div>
          ))}

          {canSave && (
            <button
              type="button"
              onClick={addRow}
              disabled={busy}
              className="inline-flex items-center gap-1 text-[12.5px] font-medium text-accent-cyan-hover hover:text-accent-cyan disabled:opacity-50"
            >
              <Plus className="size-3.5" /> Add another shift
            </button>
          )}

          {error && (
            <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              {error}
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          {isEdit && canDelete && (
            <Button
              type="button"
              variant="danger"
              size="sm"
              onClick={onDeleteAll}
              disabled={busy}
              className="mr-auto"
            >
              {deleteAllMut.isPending && <Loader2 className="size-3.5 animate-spin" />}
              <Trash2 className="size-3.5" />
              Delete all shifts
            </Button>
          )}
          <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>
            {readOnly ? 'Close' : 'Cancel'}
          </Button>
          {canSave && (
            <Button type="button" size="sm" onClick={onSubmit} disabled={busy}>
              {storeMut.isPending && <Loader2 className="size-3.5 animate-spin" />}
              Save
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
