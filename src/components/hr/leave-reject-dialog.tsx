import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, XCircle } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';

/**
 * Reject dialog — `review_notes` is **required** on the server
 * (RejectLeaveRequest). We enforce min 3 chars here so the user can't
 * roundtrip and get a 422.
 */
interface Props {
  applicationId: number;
  employeeName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function LeaveRejectDialog({ applicationId, employeeName, open, onOpenChange }: Props) {
  const qc = useQueryClient();
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (open) setNotes('');
  }, [open]);

  const reject = useMutation({
    mutationFn: () =>
      api.post(`/api/hr/leave-applications/${applicationId}/reject`, {
        review_notes: notes.trim(),
      }),
    onSuccess: () => {
      toast.error('Leave rejected');
      // Broad prefix so the list + summary refetch (the `datatable` key
      // matched neither, leaving a stale row until reload).
      qc.invalidateQueries({ queryKey: ['hr-leaves'] });
      onOpenChange(false);
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not reject'),
  });

  const valid = notes.trim().length >= 3;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !reject.isPending && onOpenChange(false)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={XCircle}
          tone="danger"
          title="Reject leave application"
          description={<>Tell <span className="font-medium text-fg">{employeeName}</span> why this leave was rejected — the reason is shown to them in the notifications feed.</>}
        />

        <div className="px-5 py-4 space-y-2">
          <Label className="text-[11.5px]">Reason</Label>
          <textarea
            autoFocus
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={1000}
            rows={4}
            placeholder="e.g. Coverage unavailable for those dates."
            className="w-full rounded-lg bg-elevated px-3 py-2 text-[13px] text-fg ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          />
          {!valid && (
            <p className="text-[11.5px] text-fg-subtle">At least 3 characters.</p>
          )}
          {reject.error && (
            <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              {(reject.error as ApiError).message}
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={reject.isPending}>
            Cancel
          </Button>
          <Button variant="danger" size="sm" onClick={() => reject.mutate()} disabled={!valid || reject.isPending}>
            {reject.isPending && <Loader2 className="size-4 animate-spin" />}
            Reject leave
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
