import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Check, Loader2, X as Cancel } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import type { LeaveDetail } from './leave-types';

/**
 * Leave detail + approve/reject/cancel inline.
 *
 *   GET  /api/hr/leave-applications/{id}
 *   POST /api/hr/leave-applications/{id}/approve       { review_notes? }
 *   POST /api/hr/leave-applications/{id}/reject        { review_notes } (required)
 *   POST /api/hr/leave-applications/{id}/cancel
 *
 * Server enforces status transitions (only pending → approve/reject;
 * pending|approved → cancel). We echo those rules in the button set so we
 * don't send requests the server will refuse.
 */

interface LeaveDetailDialogProps {
  applicationId: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Whether the current session holds `hr_leave_approve`. */
  canApprove: boolean;
  onRejectRequested: (employeeName: string) => void;
  onCancelRequested: (employeeName: string, status: LeaveDetail['status']) => void;
}

export function LeaveDetailDialog({
  applicationId,
  open,
  onOpenChange,
  canApprove,
  onRejectRequested,
  onCancelRequested,
}: LeaveDetailDialogProps) {
  const qc = useQueryClient();
  const [notes, setNotes] = useState('');

  const detail = useQuery({
    queryKey: ['hr-leaves', 'detail', applicationId],
    queryFn: () => api.get<LeaveDetail>(`/api/hr/leave-applications/${applicationId}`),
    enabled: open && applicationId != null,
  });

  const approve = useMutation({
    mutationFn: () =>
      api.post(`/api/hr/leave-applications/${applicationId}/approve`, {
        review_notes: notes.trim() || undefined,
      }),
    onSuccess: () => {
      toast.success('Leave approved');
      setNotes('');
      // Broad `hr-leaves` prefix so the list (`['hr-leaves','index',…]`),
      // the summary tiles (`['hr-leaves','summary']`) and this detail all
      // refetch — the old `['hr-leaves','datatable']` key matched none of
      // them, so the row stayed "pending" until a manual reload.
      qc.invalidateQueries({ queryKey: ['hr-leaves'] });
      onOpenChange(false);
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not approve'),
  });

  const d = detail.data;
  const status = d?.status;
  const isPending = status === 'pending';
  const isApproved = status === 'approved';
  const canReject = canApprove && isPending;
  const canCancel = (isPending || isApproved) && (canApprove || status === 'pending');
  const canApproveNow = canApprove && isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl p-0 overflow-hidden">
        <DialogHero
          icon={CalendarDays}
          title={<span className="inline-flex items-center gap-2">Leave application{d && <StatusBadge status={d.status} />}</span>}
          description={d?.employee?.name
            ? `Filed by ${d.employee.name}${d.employee.designation ? ` · ${d.employee.designation}` : ''}`
            : 'Loading…'}
        />

        {detail.isLoading ? (
          <div className="flex items-center justify-center px-5 py-10 text-fg-muted text-[13px]">
            <Loader2 className="size-4 animate-spin mr-2" /> Loading…
          </div>
        ) : !d ? (
          <div className="px-5 py-4 text-[12.5px] text-fg-muted">Not found.</div>
        ) : (
          <div className="max-h-[65vh] overflow-y-auto px-5 py-4 space-y-4">
            <dl className="grid grid-cols-[130px_1fr] gap-x-3 gap-y-2 text-[13px]">
              <Row label="Leave type">{d.leave_type?.name ?? '—'}</Row>
              <Row label="Duration">
                <span className="text-fg">{d.duration_label ?? d.duration_type ?? '—'}</span>
              </Row>
              <Row label="Start">{formatDate(d.start_date)}</Row>
              <Row label="End">{formatDate(d.end_date)}</Row>
              <Row label="Total days">
                <span className="nums-tabular">{d.total_days}</span>
              </Row>
              {d.total_hours != null && (
                <Row label="Total hours">
                  <span className="nums-tabular">{d.total_hours} hrs</span>
                </Row>
              )}
              <Row label="Applied on">{formatDate(d.created_at)}</Row>
              {d.reason && (
                <Row label="Reason">
                  <p className="whitespace-pre-wrap text-fg-muted">{d.reason}</p>
                </Row>
              )}
              {d.reviewed_by && (
                <Row label="Reviewed by">
                  <span>
                    {d.reviewed_by.name}
                    {d.reviewed_at && (
                      <span className="ml-1 text-fg-subtle">· {formatDate(d.reviewed_at)}</span>
                    )}
                  </span>
                </Row>
              )}
              {d.review_notes && (
                <Row label="Review notes">
                  <p className="whitespace-pre-wrap text-fg-muted">{d.review_notes}</p>
                </Row>
              )}
            </dl>

            {canApproveNow && (
              <div className="rounded-lg bg-surface p-3 ring-1 ring-inset ring-hairline space-y-2">
                <Label className="text-[11.5px]">Review notes (optional)</Label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={1000}
                  rows={3}
                  placeholder="Message that accompanies the decision — shown to the employee."
                  className="w-full rounded-lg bg-elevated px-3 py-2 text-[13px] text-fg ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                />
                {approve.error && (
                  <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
                    {(approve.error as ApiError).message}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <DialogFooter className="flex-wrap gap-2 border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <div className="ms-auto flex flex-wrap items-center gap-1.5">
            {canCancel && d && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onCancelRequested(d.employee?.name ?? 'Employee', d.status)}
              >
                <Cancel className="size-3.5" /> Cancel leave
              </Button>
            )}
            {canReject && d && (
              <Button
                variant="danger"
                size="sm"
                onClick={() => onRejectRequested(d.employee?.name ?? 'Employee')}
              >
                Reject
              </Button>
            )}
            {canApproveNow && (
              <Button size="sm" onClick={() => approve.mutate()} disabled={approve.isPending}>
                {approve.isPending ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-3.5" />}
                Approve
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-[11px] font-medium uppercase tracking-wide text-fg-subtle pt-0.5">{label}</dt>
      <dd className="text-fg break-words">{children}</dd>
    </>
  );
}

function StatusBadge({ status }: { status: LeaveDetail['status'] }) {
  switch (status) {
    case 'approved':
      return <Badge variant="success" dot>Approved</Badge>;
    case 'rejected':
      return <Badge variant="danger" dot>Rejected</Badge>;
    case 'cancelled':
      return <Badge variant="neutral" dot>Cancelled</Badge>;
    case 'pending':
    default:
      return <Badge variant="warning" dot>Pending</Badge>;
  }
}

function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString();
}
