import { History, Loader2 } from 'lucide-react';
import { useRefundHistory } from '@/lib/refunds-api';
import { Dialog, DialogContent, DialogHero } from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface Props {
  packageId: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Read-only view of every PackageAdvance row tied to a plan, with the
 * cash-flow column annotated to distinguish refunds and settlements
 * from plain in/out movements. Header shows the patient + centre.
 */
export function RefundHistoryDialog({ packageId, open, onOpenChange }: Props) {
  const q = useRefundHistory(open ? packageId : null);
  const data = q.data?.status ? q.data.data : null;
  const errMsg = q.data && !q.data.status ? q.data.message : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl p-0 overflow-hidden">
        <DialogHero icon={History} title="History" description="Cash-flow ledger for this plan." />

        <div className="px-5 py-4 space-y-4">
          {q.isLoading && (
            <div className="flex items-center gap-2 text-[12.5px] text-fg-muted">
              <Loader2 className="size-3.5 animate-spin" /> Loading history…
            </div>
          )}

          {errMsg && (
            <div className="rounded-md bg-danger/10 px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/30">
              {errMsg}
            </div>
          )}

          {data && (
            <>
              <div className="grid grid-cols-2 gap-6">
                <div>
                  <div className="text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
                    Patient
                  </div>
                  <div className="mt-0.5 text-[15px] font-semibold text-fg">{data.patient_name}</div>
                </div>
                <div>
                  <div className="text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
                    Centre
                  </div>
                  <div className="mt-0.5 text-[15px] font-semibold text-fg">{data.centre_name}</div>
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[12.5px] font-semibold text-fg">History</div>
                <div className="rounded-md border border-hairline bg-elevated">
                  <Table>
                    <TableHeader>
                      <TableRow className="border-b border-hairline">
                        <TableHead className="pl-4">Payment Mode</TableHead>
                        <TableHead>Cash Flow</TableHead>
                        <TableHead className="text-end">Cash Amount</TableHead>
                        <TableHead className="pr-4">Created At</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.advances.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={4} className="py-6 text-center text-[12.5px] text-fg-muted">
                            No history yet.
                          </TableCell>
                        </TableRow>
                      )}
                      {data.advances.map((a) => (
                        <TableRow key={a.id}>
                          <TableCell className="py-2 pl-4 text-[12.5px] text-fg">{a.payment_mode}</TableCell>
                          <TableCell className="text-[12.5px] text-fg-muted">{a.cash_flow_label}</TableCell>
                          <TableCell className="text-end text-[12.5px] tabular-nums text-fg">
                            {a.cash_amount.toLocaleString()}
                          </TableCell>
                          <TableCell className="pr-4 text-[12px] tabular-nums text-fg-muted">
                            {a.created_at ?? '—'}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
