import { useQuery } from '@tanstack/react-query';
import { Activity as ActivityIcon, Loader2 } from 'lucide-react';
import {
  consultationsApi,
  type ConsultationActivityRow,
} from '@/lib/consultations-api';
import {
  Dialog,
  DialogContent,
  DialogHero,
} from '@/components/ui/dialog';
import { DescriptionWithTag } from '@/components/ui/activity-tag-badge';

/**
 * Per-consultation lifecycle timeline. Hits
 *   GET /api/consultancy/{id}/activities
 * which scopes Activity rows by `appointment_id` and renders each one
 * through the same `ActivityLogRenderer` engine the global activity-logs
 * report uses — so descriptions arrive pre-tagged (LEAD / APT / RESC /
 * EDIT / RCVD / DEL …) and the SPA peels off the leading tag into a
 * coloured pill via the shared `DescriptionWithTag` component.
 *
 * Times: the backend pre-formats `time_short` (e.g. `05-07-2026 23:13`)
 * in the configured app timezone — render that verbatim so the panel
 * always agrees with the global report's columns.
 */

interface Props {
  id: number | null;
  onOpenChange: (open: boolean) => void;
}

export function ConsultationActivityDialog({ id, onOpenChange }: Props) {
  const query = useQuery({
    queryKey: ['consultations', 'activities', id],
    queryFn: () => consultationsApi.activities(id!),
    enabled: id !== null,
    // Always refetch when the dialog opens — operators expect the
    // timeline to reflect any reschedule / status change / edit they
    // just made, even if it happened seconds ago. Without this, React
    // Query would serve cached rows from the previous open and the new
    // entry would only appear after a hard reload.
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const rows = query.data?.rows ?? [];

  return (
    <Dialog open={id !== null} onOpenChange={(o) => !o && onOpenChange(false)}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHero
          icon={ActivityIcon}
          title="Activity logs"
          description="Lifecycle events recorded for this consultation."
        />
        <div className="max-h-[60vh] overflow-y-auto px-5 py-4">
          {query.isLoading ? (
            <div className="flex items-center gap-2 text-[12.5px] text-fg-muted">
              <Loader2 className="size-3.5 animate-spin" /> Loading activity…
            </div>
          ) : query.error ? (
            <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              {(query.error as Error).message}
            </div>
          ) : rows.length === 0 ? (
            <p className="rounded-lg bg-surface/40 px-3 py-3 text-[12.5px] text-fg-muted ring-1 ring-inset ring-hairline">
              No activity recorded for this consultation yet.
            </p>
          ) : (
            <ol className="divide-y divide-hairline/60 rounded-lg ring-1 ring-inset ring-hairline overflow-hidden">
              {rows.map((row) => (
                <ActivityRow key={row.id} row={row} />
              ))}
            </ol>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ActivityRow({ row }: { row: ConsultationActivityRow }) {
  return (
    <li className="grid grid-cols-[140px_1fr] items-start gap-3 px-3 py-2.5 text-[12.5px]">
      <div
        className="text-[11.5px] tabular-nums text-fg-subtle"
        title={row.time_formatted ?? undefined}
      >
        {row.time_short ?? row.time_formatted ?? '—'}
      </div>
      <div className="min-w-0 text-fg">
        <DescriptionWithTag text={row.description ?? ''} />
      </div>
    </li>
  );
}
