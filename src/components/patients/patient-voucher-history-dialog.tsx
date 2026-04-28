import { History } from 'lucide-react';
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
import { useVoucherHistory } from '@/lib/user-vouchers-api';

/**
 * Side dialog showing the redemption breakdown for a single user-voucher.
 *
 * GET /api/patients/{id}/voucher-history/{userVoucherId} returns:
 *   { voucher_name, total_amount, consumed_amount, balance,
 *     history: [{ package_id, service_name, amount_deducted, applied_date }] }
 */
interface Props {
  patientId: number | string;
  userVoucherId: number | null;
  title?: string;
  onClose: () => void;
}

export function PatientVoucherHistoryDialog({ patientId, userVoucherId, title, onClose }: Props) {
  const open = userVoucherId != null;
  const q = useVoucherHistory(open ? patientId : null, userVoucherId);
  const data = q.data;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <DialogHero
          icon={History}
          title="Voucher history"
          description={
            data?.voucher_name
              ? `Activity for ${data.voucher_name}`
              : title
                ? `Activity for ${title}`
                : 'Redemptions for this voucher.'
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
            <div className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              Couldn't load history: {(q.error as Error).message}
            </div>
          ) : (
            <>
              {data && (
                <div className="grid grid-cols-3 gap-2 rounded-lg bg-surface/50 p-3 text-center">
                  <Stat label="Total" value={formatCurrency(toNumber(data.total_amount) ?? 0)} />
                  <Stat label="Consumed" value={formatCurrency(toNumber(data.consumed_amount) ?? 0)} />
                  <Stat label="Balance" value={formatCurrency(toNumber(data.balance) ?? 0)} />
                </div>
              )}

              {(data?.history?.length ?? 0) === 0 ? (
                <div className="rounded-lg border border-dashed border-hairline px-4 py-10 text-center text-[12.5px] text-fg-muted">
                  No history recorded for this voucher yet.
                </div>
              ) : (
                <ul className="divide-y divide-hairline">
                  {data!.history.map((entry, i) => {
                    const isIssued = entry.kind === 'issued';
                    const amount = toNumber(entry.amount_deducted) ?? 0;
                    return (
                      <li key={i} className="flex items-start justify-between gap-3 py-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 text-[13px] text-fg">
                            <span className="truncate">{entry.service_name || 'Service'}</span>
                            {isIssued && <Badge variant="brand">Issued</Badge>}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11.5px] text-fg-muted">
                            {entry.applied_date && <span>{entry.applied_date}</span>}
                            {entry.package_id && <span>· package #{entry.package_id}</span>}
                          </div>
                        </div>
                        <div className={isIssued ? 'text-right text-[12.5px] nums-tabular text-fg-muted' : 'text-right text-[12.5px] nums-tabular'}>
                          {isIssued ? '+ ' : '− '}{formatCurrency(amount)}
                        </div>
                      </li>
                    );
                  })}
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
      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-fg-subtle">
        {label}
      </div>
      <div className="mt-1 text-[13px] font-medium text-fg nums-tabular">{value}</div>
    </div>
  );
}

function toNumber(v: unknown): number | null {
  if (v == null) return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}
