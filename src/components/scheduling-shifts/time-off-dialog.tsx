import { useEffect, useState } from 'react';
import { CalendarOff, Loader2, Trash2 } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import {
  useStoreTimeOff,
  useUpdateTimeOff,
  useDeleteTimeOff,
  useTimeOff,
  type ScheduleResource,
  type TimeOffType,
} from '@/lib/schedule-api';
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
import { trimSeconds } from './time-options';

/**
 * Add / edit / delete a time-off record for a resource.
 *
 * Time-offs replace shift coverage on the grid: a row spanning the resource's
 * day(s) so the operator sees at a glance that the centre can't book that
 * resource. When `start_time` and `end_time` are both empty we treat it as a
 * full-day absence; the backend stores `is_full_day=true` accordingly.
 */

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Resource id when launched in-place from a row, or undefined for the toolbar Add. */
  resourceId?: number;
  resources: ScheduleResource[];
  locationId: number;
  /** Edit-mode target id; when set, the dialog hydrates from /get-time-off. */
  timeOffId?: number;
  /** Optional preseed when creating from a clicked cell. */
  defaultDate?: string;
}

interface FormValues {
  resource_id: string;
  type: TimeOffType;
  start_date: string;
  start_time: string;
  end_time: string;
  is_repeat: boolean;
  repeat_until: string;
  description: string;
}

const EMPTY: FormValues = {
  resource_id: '',
  type: 'time_off',
  start_date: '',
  start_time: '',
  end_time: '',
  is_repeat: false,
  repeat_until: '',
  description: '',
};

export function TimeOffDialog({
  open,
  onOpenChange,
  resourceId,
  resources,
  locationId,
  timeOffId,
  defaultDate,
}: Props) {
  const isEdit = !!timeOffId;
  const [values, setValues] = useState<FormValues>(EMPTY);
  const [error, setError] = useState<string | null>(null);

  const detail = useTimeOff(isEdit ? timeOffId : undefined);
  const storeMut = useStoreTimeOff();
  const updateMut = useUpdateTimeOff();
  const deleteMut = useDeleteTimeOff();

  // Seed on open: edit from server, create from defaults.
  useEffect(() => {
    if (!open) return;
    setError(null);
    if (!isEdit) {
      setValues({
        ...EMPTY,
        resource_id: resourceId ? String(resourceId) : '',
        start_date: defaultDate ?? '',
      });
    }
  }, [open, isEdit, resourceId, defaultDate]);

  // When edit-mode detail loads, hydrate the form.
  useEffect(() => {
    if (!open || !isEdit) return;
    const t = detail.data?.time_off;
    if (!t) return;
    setValues({
      resource_id: String(t.resource_id),
      type: (t.type as TimeOffType) ?? 'time_off',
      start_date: t.start_date,
      start_time: trimSeconds(t.start_time),
      end_time: trimSeconds(t.end_time),
      is_repeat: !!t.is_repeat,
      repeat_until: t.repeat_until ?? '',
      description: t.description ?? '',
    });
  }, [open, isEdit, detail.data]);

  const update = <K extends keyof FormValues>(key: K, val: FormValues[K]) => {
    setValues((cur) => ({ ...cur, [key]: val }));
  };

  const validate = (): string | null => {
    if (!values.resource_id) return 'Pick a resource.';
    if (!values.start_date) return 'Start date is required.';
    if (values.is_repeat && !values.repeat_until) return 'Repeat until date is required.';
    if (values.start_time && values.end_time && values.start_time >= values.end_time) {
      return 'Start time must be before end time.';
    }
    return null;
  };

  const buildBody = () => ({
    resource_id: parseInt(values.resource_id, 10),
    location_id: locationId,
    type: values.type,
    start_date: values.start_date,
    start_time: values.start_time || null,
    end_time: values.end_time || null,
    is_repeat: values.is_repeat,
    repeat_until: values.is_repeat ? values.repeat_until : null,
    description: values.description.trim() || null,
  });

  const onSubmit = async () => {
    const v = validate();
    if (v) {
      setError(v);
      return;
    }
    setError(null);
    const body = buildBody();
    try {
      if (isEdit && timeOffId) {
        await updateMut.mutateAsync({ ...body, time_off_id: timeOffId });
        toast.success('Time off updated.');
      } else {
        await storeMut.mutateAsync(body);
        toast.success('Time off recorded.');
      }
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  const onDelete = async () => {
    if (!timeOffId) return;
    setError(null);
    try {
      await deleteMut.mutateAsync(timeOffId);
      toast.success('Time off deleted.');
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  const busy = storeMut.isPending || updateMut.isPending || deleteMut.isPending;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onOpenChange(false)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={CalendarOff}
          tone="warning"
          title={isEdit ? 'Edit time off' : 'Add time off'}
          description={
            isEdit
              ? 'Adjust dates; the operator team can also delete the entry from here.'
              : "Mark a resource as unavailable so the centre doesn't try to book them."
          }
        />

        <div className="px-5 py-4 space-y-3">
          {isEdit && detail.isLoading && (
            <div className="flex items-center gap-2 text-[12.5px] text-fg-subtle">
              <Loader2 className="size-3.5 animate-spin" /> Loading…
            </div>
          )}

          <div>
            <Label htmlFor="time-off-resource">
              Resource <span className="text-danger">*</span>
            </Label>
            <Select
              id="time-off-resource"
              value={values.resource_id}
              onChange={(e) => update('resource_id', e.target.value)}
              className="h-9"
              disabled={isEdit}
            >
              <option value="">Pick a resource…</option>
              {resources.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <Label htmlFor="time-off-date">
              Start date <span className="text-danger">*</span>
            </Label>
            <Input
              id="time-off-date"
              type="date"
              value={values.start_date}
              onChange={(e) => update('start_date', e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="time-off-start-time">Start time</Label>
              <Input
                id="time-off-start-time"
                type="time"
                step={60 * 15}
                value={values.start_time}
                onChange={(e) => update('start_time', e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="time-off-end-time">End time</Label>
              <Input
                id="time-off-end-time"
                type="time"
                step={60 * 15}
                value={values.end_time}
                onChange={(e) => update('end_time', e.target.value)}
              />
            </div>
          </div>
          <p className="text-[11.5px] text-fg-subtle">
            Leave both blank for a full-day absence.
          </p>

          <label className="flex items-center gap-2 text-[12.5px] text-fg">
            <input
              type="checkbox"
              checked={values.is_repeat}
              onChange={(e) => update('is_repeat', e.target.checked)}
              className="size-3.5 rounded border-hairline"
            />
            Repeat this time off
          </label>

          {values.is_repeat && (
            <div>
              <Label htmlFor="time-off-repeat-until">
                Repeat until <span className="text-danger">*</span>
              </Label>
              <Input
                id="time-off-repeat-until"
                type="date"
                value={values.repeat_until}
                onChange={(e) => update('repeat_until', e.target.value)}
              />
            </div>
          )}

          <div>
            <Label htmlFor="time-off-description">Description</Label>
            <textarea
              id="time-off-description"
              rows={2}
              maxLength={1000}
              value={values.description}
              onChange={(e) => update('description', e.target.value)}
              placeholder="Optional notes for the team…"
              className="mt-1 w-full rounded-lg bg-elevated px-3 py-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            />
          </div>

          {error && (
            <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              {error}
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          {isEdit && (
            <Button
              type="button"
              variant="danger"
              size="sm"
              onClick={onDelete}
              disabled={busy}
              className="mr-auto"
            >
              {deleteMut.isPending && <Loader2 className="size-3.5 animate-spin" />}
              <Trash2 className="size-3.5" />
              Delete
            </Button>
          )}
          <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button type="button" size="sm" onClick={onSubmit} disabled={busy}>
            {(storeMut.isPending || updateMut.isPending) && <Loader2 className="size-3.5 animate-spin" />}
            {isEdit ? 'Save' : 'Add'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
