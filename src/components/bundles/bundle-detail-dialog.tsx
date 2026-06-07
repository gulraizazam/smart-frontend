import { useQuery } from '@tanstack/react-query';
import { Eye } from 'lucide-react';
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
 * Read-only bundle detail (legacy `/admin/service-bundles` detail
 * modal — `detail.blade.php`). Shows everything the catalog row
 * surfaces plus discount %, status, and unit price.
 *
 * Endpoint: `GET /api/service-bundles/detail/{id}` returns
 *   `{ bundle: { id, service_id, sessions, price, discount_percentage,
 *                active, service: { id, name, price, parent_id,
 *                                   parent: { id, name } } } }`.
 */

type DetailResp = {
  bundle: {
    id: number;
    service_id: number;
    sessions: number;
    price: number | string;
    discount_percentage: number | string | null;
    active: number | boolean;
    service?: {
      id: number;
      name: string;
      price: number | string;
      parent?: { id: number; name: string } | null;
    } | null;
  };
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bundleId: number | null;
};

export function BundleDetailDialog({ open, onOpenChange, bundleId }: Props) {
  const detail = useQuery({
    queryKey: ['service-bundles', 'detail', bundleId],
    queryFn: () => api.get<DetailResp>(`/api/service-bundles/detail/${bundleId}`),
    enabled: open && bundleId !== null,
    staleTime: 30_000,
  });

  const b = detail.data?.bundle;
  const unit = Number(b?.service?.price ?? 0);
  const sessions = Number(b?.sessions ?? 0);
  const price = Number(b?.price ?? 0);
  const regular = unit * sessions;
  const save = Math.max(0, regular - price);
  const discountPct = b?.discount_percentage != null ? Number(b.discount_percentage) : null;

  const fmt = (n: number) =>
    n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg p-0 overflow-hidden" aria-describedby={undefined}>
        <DialogHero
          icon={Eye}
          title={b ? `${b.sessions}x ${b.service?.name ?? 'Bundle'}` : 'Bundle detail'}
          description={b?.service?.parent?.name ?? undefined}
        />

        {detail.isLoading || !b ? (
          <div className="px-5 py-4">
            <Skeleton className="h-40 w-full" />
          </div>
        ) : (
          <div className="space-y-3 px-5 py-4 text-[12.5px]">
            {/* Order + labels mirror legacy `detail.blade.php` exactly:
                Service / Category / Sessions / Unit Price / Regular Price /
                Bundle Price / Discount / You Save / Status. Discount and
                You Save always render — legacy shows "—" when zero. */}
            <Row label="Service" value={b.service?.name ?? `Service #${b.service_id}`} />
            <Row label="Category" value={b.service?.parent?.name ?? '—'} />
            <Row label="Sessions" value={String(sessions)} />
            <div className="my-2 border-t border-hairline" />
            <Row label="Unit Price" value={fmt(unit)} mono />
            <Row label="Regular Price" value={fmt(regular)} mono muted />
            <Row label="Bundle Price" value={fmt(price)} mono bold />
            <Row
              label="Discount"
              value={discountPct != null && discountPct > 0 ? `${discountPct}%` : '—'}
              mono
            />
            <Row
              label="You Save"
              value={save > 0 ? fmt(save) : '—'}
              mono
              tone={save > 0 ? 'success' : undefined}
            />
            <div className="my-2 border-t border-hairline" />
            <div className="flex items-center justify-between">
              <span className="text-fg-subtle">Status</span>
              {b.active ? (
                <Badge variant="success" dot>Active</Badge>
              ) : (
                <Badge variant="neutral" dot>Inactive</Badge>
              )}
            </div>
          </div>
        )}

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Row({
  label,
  value,
  mono = false,
  muted = false,
  bold = false,
  tone,
}: {
  label: string;
  value: string;
  mono?: boolean;
  muted?: boolean;
  bold?: boolean;
  tone?: 'success';
}) {
  const valueClass = [
    mono ? 'nums-tabular' : '',
    bold ? 'font-semibold' : muted ? 'text-fg-subtle' : '',
    tone === 'success' ? 'text-success' : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div className="flex items-center justify-between">
      <span className="text-fg-subtle">{label}</span>
      <span className={valueClass || 'text-fg'}>{value}</span>
    </div>
  );
}
