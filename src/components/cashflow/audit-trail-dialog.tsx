import { History } from 'lucide-react';
import { type CashflowAuditEntry } from '@/lib/cashflow-api';
import { Dialog, DialogContent, DialogHero } from '@/components/ui/dialog';
import { AuditTrailTimeline } from './audit-trail-timeline';

interface Props {
  open: boolean;
  onClose: () => void;
  /** Stable label for the entity being audited — shows in the header. */
  title: string;
  description?: React.ReactNode;
  /** Query key — caller controls cache identity (e.g. `['cashflow','expenses','audit',id]`). */
  queryKey: readonly unknown[];
  /** Fetcher returning the timeline. */
  fetcher: (signal?: AbortSignal) => Promise<CashflowAuditEntry[]>;
}

/**
 * Modal audit trail — opened from list-row "history" actions. The
 * timeline body is shared with the inline drawer variant via
 * {@see AuditTrailTimeline}; this just wraps it in the standard dialog
 * chrome. External API unchanged.
 */
export function AuditTrailDialog({ open, onClose, title, description, queryKey, fetcher }: Props) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHero icon={History} title={title} description={description} />
        <div className="max-h-[60vh] overflow-y-auto px-5 py-4">
          <AuditTrailTimeline queryKey={queryKey} fetcher={fetcher} enabled={open} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
