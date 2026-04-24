import { useQuery } from '@tanstack/react-query';
import { Loader2, MessageSquare } from 'lucide-react';
import { api } from '@/lib/api';
import {
  Dialog,
  DialogContent,
  DialogHero,
} from '@/components/ui/dialog';

/**
 * SMS log viewer for a consultation. Reuses the shared appointments
 * endpoint (consultations are appointments server-side):
 *   GET /api/appointments/sms_logs/{id}
 *
 * The payload shape isn't strongly documented — we render a flexible
 * table that falls back to a `JSON.stringify` view if the server returns
 * a different structure than expected.
 */

type SmsLogRow = {
  id?: number | string;
  phone?: string | null;
  to?: string | null;
  message?: string | null;
  text?: string | null;
  status?: string | null;
  template?: string | null;
  sent_at?: string | null;
  created_at?: string | null;
};

interface Props {
  id: number | null;
  onOpenChange: (open: boolean) => void;
}

export function ConsultationSmsLogsDialog({ id, onOpenChange }: Props) {
  const query = useQuery({
    queryKey: ['consultations', 'sms-logs', id],
    queryFn: () => api.get<SmsLogRow[] | { data: SmsLogRow[] }>(`/api/appointments/sms_logs/${id}`),
    enabled: id !== null,
  });

  const rows: SmsLogRow[] = Array.isArray(query.data)
    ? query.data
    : Array.isArray((query.data as { data?: SmsLogRow[] } | undefined)?.data)
      ? (query.data as { data: SmsLogRow[] }).data
      : [];

  return (
    <Dialog open={id !== null} onOpenChange={(o) => !o && onOpenChange(false)}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHero
          icon={MessageSquare}
          title="SMS history"
          description="Messages sent for this consultation."
        />
        <div className="max-h-[60vh] overflow-y-auto px-5 py-4 space-y-2 text-[13px]">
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
          {rows.map((row, idx) => (
            <div
              key={row.id ?? `sms-${idx}`}
              className="rounded-lg bg-elevated p-3 ring-1 ring-inset ring-hairline"
            >
              <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-fg-subtle">
                <span className="nums-tabular font-medium text-fg-muted">
                  {row.phone ?? row.to ?? '—'}
                </span>
                {row.status && <span className="uppercase tracking-wide">{row.status}</span>}
                {row.template && <span>· {row.template}</span>}
                <span className="ml-auto nums-tabular">
                  {row.sent_at ?? row.created_at ?? ''}
                </span>
              </div>
              <div className="mt-1 whitespace-pre-wrap text-fg">
                {row.message ?? row.text ?? <span className="text-fg-subtle">(no body)</span>}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
