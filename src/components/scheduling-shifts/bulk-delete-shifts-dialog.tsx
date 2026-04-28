import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, Trash2 } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { useBulkDeleteShifts, type ScheduleResource } from '@/lib/schedule-api';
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

/**
 * Wipe all shifts for a resource within a date range.
 *
 * Backend unlinks any appointments that referenced the deleted shifts (it
 * does NOT delete the appointment rows), and reports both counts so we can
 * surface "X shifts deleted, Y appointments unlinked" in the toast.
 */

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  resources: ScheduleResource[];
  locationId: number;
  /** Pre-fill the date range when launched from the toolbar within a known week. */
  defaultStartDate?: string;
  defaultEndDate?: string;
}

export function BulkDeleteShiftsDialog({
  open,
  onOpenChange,
  resources,
  locationId,
  defaultStartDate,
  defaultEndDate,
}: Props) {
  const [resourceId, setResourceId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [error, setError] = useState<string | null>(null);

  const mut = useBulkDeleteShifts();

  useEffect(() => {
    if (!open) return;
    setResourceId('');
    setStartDate(defaultStartDate ?? '');
    setEndDate(defaultEndDate ?? '');
    setError(null);
  }, [open, defaultStartDate, defaultEndDate]);

  const onSubmit = async () => {
    setError(null);
    if (!resourceId) return setError('Pick a resource.');
    if (!startDate || !endDate) return setError('Pick a start and end date.');
    if (endDate < startDate) return setError('End date must be on or after the start date.');

    try {
      const res = await mut.mutateAsync({
        resource_id: parseInt(resourceId, 10),
        location_id: locationId,
        start_date: startDate,
        end_date: endDate,
      });
      const tail = res.unlinked_appointments
        ? ` (${res.unlinked_appointments} appointment${res.unlinked_appointments === 1 ? '' : 's'} unlinked)`
        : '';
      toast.success(`Deleted ${res.deleted_count} shift${res.deleted_count === 1 ? '' : 's'}${tail}.`);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !mut.isPending && onOpenChange(false)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={Trash2}
          tone="danger"
          title="Delete shifts in a range"
          description="Clear every shift for one resource between two dates. Appointments are kept but unlinked."
        />

        <div className="px-5 py-4 space-y-3">
          <div>
            <Label htmlFor="bulk-resource">
              Resource <span className="text-danger">*</span>
            </Label>
            <Select
              id="bulk-resource"
              value={resourceId}
              onChange={(e) => setResourceId(e.target.value)}
              className="h-9"
            >
              <option value="">Pick a resource…</option>
              {resources.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="bulk-start">
                From <span className="text-danger">*</span>
              </Label>
              <Input id="bulk-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="bulk-end">
                To <span className="text-danger">*</span>
              </Label>
              <Input id="bulk-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-lg bg-warning-soft px-3 py-2 text-[12px] text-warning ring-1 ring-inset ring-warning/30">
            <AlertTriangle className="size-3.5 mt-0.5 shrink-0" />
            <div>
              This can't be undone. Existing appointments inside the range will lose their shift link
              and will need to be rescheduled or relinked manually.
            </div>
          </div>

          {error && (
            <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              {error}
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={mut.isPending}>
            Cancel
          </Button>
          <Button type="button" variant="danger" size="sm" onClick={onSubmit} disabled={mut.isPending}>
            {mut.isPending && <Loader2 className="size-3.5 animate-spin" />}
            Delete shifts
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
