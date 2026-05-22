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
 * Read-only package detail. Fetches `/api/packages/{id}` which returns
 * `{ bundle, bundle_services, relationships }`. Each row in `relationships`
 * is one session of one service inside the package — services repeat once
 * per session, so we group by service_id and sum prices to render a
 * "Service × N sessions" line item.
 *
 * Backend gate: `packages.detail.view` (new dotted slug) OR `packages_manage`
 * (legacy). See `PackagesController::show`.
 */

type DetailResp = {
  bundle: {
    id: number;
    name: string;
    price: number | string;
    services_price: number | string;
    total_services: number;
    apply_discount: boolean | number;
    start: string | null;
    end: string | null;
    active: number | boolean;
  };
  bundle_services: Record<string, { id: number; name: string; price: number | string }> | Array<{ id: number; name: string; price: number | string }>;
  relationships: Array<{
    service_id: number;
    service_price: number | string;
    calculated_price: number | string;
    end_node: number;
  }>;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  packageId: number | null;
};

export function PackageDetailDialog({ open, onOpenChange, packageId }: Props) {
  const detail = useQuery({
    queryKey: ['packages', 'detail', packageId],
    queryFn: () => api.get<DetailResp>(`/api/packages/${packageId}`),
    enabled: open && packageId !== null,
    staleTime: 30_000,
  });

  const b = detail.data?.bundle;
  const price = Number(b?.price ?? 0);
  const regular = Number(b?.services_price ?? 0);
  const save = Math.max(0, regular - price);

  // Normalize bundle_services (keyBy result from the API can be an object or
  // an array depending on how Laravel serialized the empty case).
  const serviceMap = new Map<number, { name: string; price: number }>();
  const rawServices = detail.data?.bundle_services;
  if (rawServices) {
    const list = Array.isArray(rawServices) ? rawServices : Object.values(rawServices);
    for (const s of list) {
      serviceMap.set(s.id, { name: s.name, price: Number(s.price ?? 0) });
    }
  }

  // Group relationship rows by service — one row per session, so we count
  // sessions and sum the calculated_price for each distinct service_id.
  const lineItems = new Map<number, { sessions: number; totalCalculated: number }>();
  for (const rel of detail.data?.relationships ?? []) {
    const cur = lineItems.get(rel.service_id) ?? { sessions: 0, totalCalculated: 0 };
    cur.sessions += 1;
    cur.totalCalculated += Number(rel.calculated_price ?? 0);
    lineItems.set(rel.service_id, cur);
  }

  const fmt = (n: number) =>
    n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl p-0 overflow-hidden" aria-describedby={undefined}>
        <DialogHero
          icon={Eye}
          title={b?.name ?? 'Package detail'}
          description={b ? `${b.total_services} service${b.total_services === 1 ? '' : 's'}` : undefined}
        />

        {detail.isLoading || !b ? (
          <div className="px-5 py-4">
            <Skeleton className="h-40 w-full" />
          </div>
        ) : (
          <div className="space-y-3 px-5 py-4 text-[12.5px]">
            {lineItems.size > 0 && (
              <div className="overflow-hidden rounded-lg border border-hairline">
                <table className="w-full text-[12.5px]">
                  <thead className="bg-surface/40 text-fg-subtle">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">Service</th>
                      <th className="px-3 py-2 text-right font-medium">Sessions</th>
                      <th className="px-3 py-2 text-right font-medium">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline/70">
                    {Array.from(lineItems.entries()).map(([serviceId, agg]) => {
                      const svc = serviceMap.get(serviceId);
                      return (
                        <tr key={serviceId}>
                          <td className="px-3 py-2 text-fg">{svc?.name ?? `Service #${serviceId}`}</td>
                          <td className="px-3 py-2 text-right nums-tabular">{agg.sessions}</td>
                          <td className="px-3 py-2 text-right nums-tabular">{fmt(agg.totalCalculated)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className="space-y-2">
              <Row label="Regular Price" value={fmt(regular)} mono muted />
              <Row label="Package Price" value={fmt(price)} mono bold />
              <Row
                label="You Save"
                value={save > 0 ? fmt(save) : '—'}
                mono
                tone={save > 0 ? 'success' : undefined}
              />
            </div>

            <div className="my-2 border-t border-hairline" />

            <div className="grid grid-cols-2 gap-x-4 gap-y-2">
              <Row label="Valid From" value={b.start ?? '—'} />
              <Row label="Valid Till" value={b.end ?? '—'} />
              <div className="flex items-center justify-between">
                <span className="text-fg-subtle">Status</span>
                {b.active ? (
                  <Badge variant="success" dot>Active</Badge>
                ) : (
                  <Badge variant="neutral" dot>Inactive</Badge>
                )}
              </div>
              <div className="flex items-center justify-between">
                <span className="text-fg-subtle">Discount</span>
                {b.apply_discount ? (
                  <Badge variant="brand">Yes</Badge>
                ) : (
                  <span className="text-fg-subtle">—</span>
                )}
              </div>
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
