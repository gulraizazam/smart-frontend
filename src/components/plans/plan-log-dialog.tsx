import { useQuery } from '@tanstack/react-query';
import { ScrollText } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

/**
 * Read-only audit log for a plan's finance history. Fetches
 * `GET /api/plans/{planId}/log/{patientId}/payment` which routes to
 * `Api\PlansController::planLog` (gated server-side on `patients_plan_log`
 * — aliased from the dotted `plans.log.view` via PermissionAliasMap).
 *
 * Each entry in `finance_log[]` describes one mutation of a payment row:
 *   - `action`: create / edit / delete / cancel
 *   - `detail_log[]`: per-field old → new value diffs surfaced when present
 *   - `cash_amount` / `payment_mode_id` / `created_at`: snapshot at the
 *     moment the event was recorded
 *
 * The dialog deliberately renders raw fields without trying to humanise
 * payment-mode ids etc. — the legacy log was the same. If a future iteration
 * wants prettified mode names, join against `/api/payment-modes` here.
 */

type DetailLogEntry = {
  field?: string;
  old?: unknown;
  new?: unknown;
  [key: string]: unknown;
};

type PlanLogEntry = {
  sr_no: number | null;
  id: number | null;
  action: string | null;
  table: string | null;
  user: number | null;
  cash_flow: 'in' | 'out' | null;
  cash_amount: number | string | null;
  refund: number | string | null;
  cancel: number | string | null;
  delete: number | string | null;
  payment_mode_id: number | null;
  location_id: number | null;
  created_at: string | null;
  updated_at: string | null;
  detail_log: DetailLogEntry[];
};

type LogResp = {
  patient: { id: number; name: string } | null;
  plan_id: number;
  type: string;
  finance_log: PlanLogEntry[];
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  planId: number | null;
  patientId: number | null;
};

export function PlanLogDialog({ open, onOpenChange, planId, patientId }: Props) {
  const log = useQuery({
    queryKey: ['plans', 'log', planId, patientId],
    queryFn: () =>
      api.get<LogResp>(`/api/plans/${planId}/log/${patientId}/payment`),
    enabled: open && planId !== null && patientId !== null,
    staleTime: 15_000,
  });

  const entries = log.data?.finance_log ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl p-0 overflow-hidden" aria-describedby={undefined}>
        <DialogHero
          icon={ScrollText}
          title="Plan audit log"
          description={
            log.data?.patient
              ? `${log.data.patient.name} · plan #${log.data.plan_id}`
              : 'Finance change history'
          }
        />

        <div className="max-h-[60vh] overflow-y-auto px-5 py-4">
          {log.isLoading && (
            <div className="space-y-3">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          )}

          {!log.isLoading && entries.length === 0 && (
            <div className="rounded-lg border border-dashed border-hairline px-3 py-6 text-center text-[12.5px] text-fg-muted">
              No log entries recorded for this plan yet.
            </div>
          )}

          {!log.isLoading && entries.length > 0 && (
            <ul className="space-y-2">
              {entries.map((entry, idx) => (
                <LogRow key={`${entry.id ?? 'noid'}-${idx}`} entry={entry} />
              ))}
            </ul>
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const isTruthy = (v: PlanLogEntry['refund']) =>
  v === 1 || v === '1' || v === true;

function LogRow({ entry }: { entry: PlanLogEntry }) {
  const flags: { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'brand' }[] = [];
  if (entry.cash_flow === 'in') flags.push({ label: 'Cash in', tone: 'success' });
  if (entry.cash_flow === 'out') flags.push({ label: 'Cash out', tone: 'warning' });
  if (isTruthy(entry.refund)) flags.push({ label: 'Refund', tone: 'danger' });
  if (isTruthy(entry.cancel)) flags.push({ label: 'Cancelled', tone: 'danger' });
  if (isTruthy(entry.delete)) flags.push({ label: 'Deleted', tone: 'danger' });

  const amount = entry.cash_amount != null ? Number(entry.cash_amount) : null;
  const when = entry.created_at ? new Date(entry.created_at) : null;

  return (
    <li className="rounded-lg border border-hairline bg-surface/40 px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
        <span className="text-[11px] font-medium uppercase tracking-wider text-fg-subtle">
          {entry.action ?? 'event'}
        </span>
        {flags.map((f) => (
          <Badge key={f.label} variant={f.tone}>{f.label}</Badge>
        ))}
        {amount !== null && (
          <span className="nums-tabular font-medium text-fg">
            {entry.cash_flow === 'out' ? '−' : entry.cash_flow === 'in' ? '+' : ''}
            {amount.toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </span>
        )}
        {when && (
          <span className="ml-auto text-[11.5px] text-fg-subtle">
            {when.toLocaleString()}
          </span>
        )}
      </div>

      {entry.detail_log.length > 0 && (
        <ul className="mt-2 space-y-1 border-t border-hairline/60 pt-2 text-[11.5px] text-fg-subtle">
          {entry.detail_log.map((d, i) => (
            <li key={i} className="flex flex-wrap items-center gap-1.5">
              {d.field && <span className="text-fg">{String(d.field)}:</span>}
              {d.old !== undefined && (
                <span className="line-through text-fg-subtle">{stringify(d.old)}</span>
              )}
              {d.old !== undefined && d.new !== undefined && <span>→</span>}
              {d.new !== undefined && (
                <span className="text-fg">{stringify(d.new)}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function stringify(v: unknown): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
    return String(v);
  }
  try {
    return JSON.stringify(v);
  } catch {
    return '[object]';
  }
}
