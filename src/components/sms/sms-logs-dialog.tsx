import { useQuery } from '@tanstack/react-query';
import { Loader2, MessageSquare } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { type SmsLogRow, parseSmsLogRows, smsSentLabel, smsTypeLabel } from '@/lib/sms-logs';
import { DateTimeCell } from '@/components/ui/date-time-cell';
import {
  Dialog,
  DialogContent,
  DialogHero,
} from '@/components/ui/dialog';

/**
 * SMS history for an appointment, shared by the consultation and treatment
 * dialogs (both are appointments server-side and hit the same endpoint:
 *   GET /api/appointments/sms_logs/{id}
 *
 * Laid out as the familiar crm2 table — Phone · Text · Sent · Is Refund ·
 * Type · Created at — with each message truncated to one line and expanded
 * on click. Payload parsing + label mapping live in `@/lib/sms-logs`.
 */

interface Props {
  id: number | null;
  /** Distinguishes the React-Query cache key per surface. */
  scope: 'consultations' | 'treatments';
  /** Word used in the dialog subtitle, e.g. "consultation" / "treatment". */
  subject: string;
  onOpenChange: (open: boolean) => void;
}

export function SmsLogsDialog({ id, scope, subject, onOpenChange }: Props) {
  const query = useQuery({
    queryKey: [scope, 'sms-logs', id],
    queryFn: () =>
      api.get<SmsLogRow[] | { SMSLogs?: SmsLogRow[]; data?: SmsLogRow[] }>(
        `/api/appointments/sms_logs/${id}`,
      ),
    enabled: id !== null,
  });

  const rows = parseSmsLogRows(query.data);

  return (
    <Dialog open={id !== null} onOpenChange={(o) => !o && onOpenChange(false)}>
      <DialogContent className="max-w-3xl p-0 overflow-hidden">
        <DialogHero
          icon={MessageSquare}
          title="SMS history"
          description={`Messages sent for this ${subject}.`}
        />
        <div className="max-h-[60vh] overflow-auto px-5 py-4 text-13">
          {query.isLoading && (
            <div className="flex items-center gap-2 text-fg-muted">
              <Loader2 className="size-4 animate-spin" /> Loading…
            </div>
          )}
          {query.error && (
            <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-danger ring-1 ring-inset ring-danger/20">
              {(query.error as Error).message}
            </div>
          )}
          {!query.isLoading && !query.error && rows.length === 0 && (
            <div className="py-8 text-center text-fg-muted">No SMS activity yet.</div>
          )}
          {rows.length > 0 && (
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-hairline text-11p5 uppercase tracking-wide text-fg-subtle">
                  <th className="py-2 pr-3 font-medium">Phone</th>
                  <th className="py-2 pr-3 font-medium">Text</th>
                  <th className="py-2 pr-3 font-medium">Sent</th>
                  <th className="py-2 pr-3 font-medium">Is Refund</th>
                  <th className="py-2 pr-3 font-medium">Type</th>
                  <th className="py-2 font-medium">Created at</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, idx) => (
                  <SmsLogTableRow key={row.id ?? `sms-${idx}`} row={row} />
                ))}
              </tbody>
            </table>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SmsLogTableRow({ row }: { row: SmsLogRow }) {
  const [expanded, setExpanded] = useState(false);
  const body = row.message ?? row.text ?? '';
  const phone = row.phone ?? row.to ?? '—';

  return (
    <tr className="border-b border-hairline/60 align-top">
      <td className="py-2.5 pr-3 nums-tabular whitespace-nowrap text-fg-muted">{phone}</td>
      <td className="py-2.5 pr-3 max-w-md">
        {body ? (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className={cn(
              'w-full text-left',
              expanded
                ? 'whitespace-pre-wrap font-mono text-12 text-fg'
                : 'truncate text-info hover:underline',
            )}
            title={expanded ? 'Click to collapse' : 'Click to expand'}
          >
            {expanded ? body : body.replace(/\s+/g, ' ').trim()}
          </button>
        ) : (
          <span className="text-fg-subtle">(no body)</span>
        )}
      </td>
      <td className="py-2.5 pr-3">{smsSentLabel(row.status)}</td>
      <td className="py-2.5 pr-3 text-fg-muted">{row.is_refund ?? ''}</td>
      <td className="py-2.5 pr-3 whitespace-nowrap text-fg-muted">{smsTypeLabel(row.log_type)}</td>
      <td className="py-2.5">
        <DateTimeCell value={row.created_at} inline />
      </td>
    </tr>
  );
}
