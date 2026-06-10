import { Gift } from 'lucide-react';
import { formatCurrency } from '@/lib/format';
import {
  Dialog,
  DialogContent,
  DialogHero,
  DialogFooter,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useMembershipConsumption } from '@/lib/memberships-api';

/**
 * Per-membership consumption history. Shows which services this card's member
 * discount was applied to, and the benefit (total discount saved) — so the
 * clinic can track the value a Gold/Student member received.
 *
 * GET /api/memberships/{id}/consumption.
 */
interface Props {
  membershipId: number | null;
  /** Header context shown before the payload loads. */
  code?: string;
  type?: string;
  onClose: () => void;
}

export function MembershipConsumptionDialog({ membershipId, code, type, onClose }: Props) {
  const open = membershipId != null;
  const q = useMembershipConsumption(open ? membershipId : null);
  const data = q.data;

  const heading = data?.membership_code ?? code;
  const subtype = data?.membership_type ?? type;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <DialogHero
          icon={Gift}
          title="Membership consumption"
          description={
            heading
              ? `Benefits used on ${heading}${subtype ? ` · ${subtype}` : ''}`
              : 'Services this member discount was applied to.'
          }
        />

        <div className="max-h-[60vh] overflow-y-auto px-5 py-4 space-y-4">
          {q.isLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : q.error ? (
            <div className="rounded-lg bg-danger-soft px-3 py-2 text-12p5 text-danger ring-1 ring-inset ring-danger/20">
              Couldn't load consumption: {(q.error as Error).message}
            </div>
          ) : (
            <>
              {data && (
                <div className="grid grid-cols-2 gap-2 rounded-lg bg-surface/50 p-3 text-center">
                  <Stat label="Services" value={String(data.total_services)} />
                  <Stat label="Total saved" value={formatCurrency(toNumber(data.total_discount_saved) ?? 0)} />
                </div>
              )}

              {!data || data.services.length === 0 ? (
                <div className="rounded-lg border border-dashed border-hairline px-4 py-10 text-center text-12p5 text-fg-muted">
                  No membership discount has been applied on any service yet.
                </div>
              ) : (
                <ul className="divide-y divide-hairline">
                  {data.services.map((s, i) => (
                    <li key={i} className="flex items-start justify-between gap-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-13 text-fg">
                          <span className="truncate">{s.service_name || 'Service'}</span>
                          <Badge variant={s.is_consumed ? 'success' : 'neutral'}>
                            {s.is_consumed ? 'Consumed' : 'Not consumed'}
                          </Badge>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-11p5 text-fg-muted">
                          {s.plan_date && <span>{s.plan_date}</span>}
                          {s.plan_id && <span>· plan #{s.plan_id}</span>}
                          {s.consumed_at && <span>· used {s.consumed_at}</span>}
                        </div>
                      </div>
                      <div className="text-right text-12p5 nums-tabular text-success">
                        − {formatCurrency(toNumber(s.discount_saved) ?? 0)}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-11 font-semibold uppercase tracking-wider text-fg-subtle">{label}</div>
      <div className="mt-1 text-13 font-medium text-fg nums-tabular">{value}</div>
    </div>
  );
}

function toNumber(v: unknown): number | null {
  if (v == null) return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}
