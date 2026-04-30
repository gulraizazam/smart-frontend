import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchPlanEditData } from '@/lib/plan-api';
import { ClipboardList, Download, Pencil, Printer } from 'lucide-react';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { PlanCashEditDialog, type PlanCashEditPermissions } from './plan-cash-edit-dialog';
import { PlanSoldByDialog } from './plan-sold-by-dialog';
import { PaymentHistoryList, type PackageAdvance } from './payment-history-list';
import { PlanServicesTable } from './plan-services-table';

/**
 * Read-only plan detail (legacy parity). Source: `GET /api/plans/display/{id}`.
 *
 * Layout mirrors the Blade display modal:
 *   - Summary strip (patient, centre, membership, totals)
 *   - Services table: Service, Type, Regular, Discount (name + value),
 *                     Pre-Tax (post-discount = Total − Tax), Tax, Total,
 *                     Consumed, Consumed At, Sold By
 *   - Payment history
 *   - Footer actions: Manage, Print, Save PDF, Close
 *
 * Create/edit stays in the legacy admin until the follow-up PR.
 */

type Named = { id: number; name: string };

type PackageServiceLine = {
  id: number;
  service_id: number;
  is_consumed: boolean;
  consumed_at: string | null;
  orignal_price: number;
  price: number;
  actual_price: number;
  tax_percentage: number;
  tax_price: number;
  tax_including_price: number;
  service?: (Named & { color?: string | null }) | null;
  sold_by?: Named | null;
};

type PackageBundle = {
  id: number;
  service_price: number;
  net_amount: number;
  tax_percentage: number;
  tax_price: number;
  tax_including_price: number;
  source_type: string | null;
  packageservice: PackageServiceLine[];
  bundle?: Named | null;
  service?: Named | null;
  discount?: (Named & { type?: string; amount?: string | number }) | null;
};

type DisplayData = {
  package: {
    id: number;
    name: string;
    total_price: number;
    plan_type: 'plan' | 'bundle' | 'membership' | string;
    active: boolean | number;
    is_refund: boolean | number;
    session_count?: number;
    created_at?: string;
    patient_id?: number;
    location_id?: number;
    user?: Named | null;
    location?: Named | null;
    appointment?: { id: number } | null;
  };
  packagebundles: PackageBundle[];
  packageservices: PackageServiceLine[];
  packageadvances: PackageAdvance[];
  paymentmodes: Record<string, string>;
  grand_total: number;
  membership: string | null;
};

interface Props {
  planId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Permissions surfaced from the parent datatable response. */
  canPrint?: boolean;
  canEditCash?: boolean;
  canEditSoldBy?: boolean;
  cashPermissions?: PlanCashEditPermissions;
  /** Whether the operator can switch this dialog to edit mode. Membership
   *  plans are still gated out internally — the create/edit dialog only
   *  handles plan/bundle subtypes. */
  canEdit?: boolean;
  /** Fired when the operator clicks "Manage". The parent should close
   *  the detail dialog and open the edit dialog with the same planId. */
  onEdit?: (planId: number) => void;
}

type FlatServiceRow = PackageServiceLine & {
  bundleDiscount: PackageBundle['discount'] | null;
  sourceType: string | null;
};

export function PlanDetailDialog({
  planId,
  open,
  onOpenChange,
  canPrint = true,
  canEditCash = true,
  canEditSoldBy = true,
  cashPermissions,
  canEdit = false,
  onEdit,
}: Props) {
  const [cashEditId, setCashEditId] = useState<number | null>(null);
  const [soldByServiceId, setSoldByServiceId] = useState<number | null>(null);
  const qc = useQueryClient();

  const detail = useQuery({
    queryKey: ['plans', 'detail', planId],
    queryFn: () => api.get<DisplayData>(`/api/plans/display/${planId}`),
    enabled: open && !!planId,
  });

  // Eagerly warm the Manage workflow the moment the detail dialog
  // opens. Operators very often click Manage right after viewing, and
  // hover-prefetch on the Manage button alone misses the case where
  // they click it immediately. Preloading the chunk + edit-form data
  // here means the cross-fade from View → Manage hits with everything
  // already resolved — no chunk-load gap, no data-load skeleton.
  // React Query dedupes; the import() promise dedupes — so this is
  // free if it's already been triggered upstream (e.g. by row hover).
  useEffect(() => {
    if (!open || !planId || !canEdit) return;
    void import('@/components/plans/plan-create-dialog');
    qc.prefetchQuery({
      queryKey: ['plans', 'edit', 'form-data', planId],
      queryFn: () => fetchPlanEditData(planId),
    });
  }, [open, planId, canEdit, qc]);

  const d = detail.data;
  const pkg = d?.package;
  const advances = d?.packageadvances ?? [];

  // Flatten packagebundles → per-service rows so we can show bundle-level
  // discount alongside each service line (legacy render order).
  const flatServices = useMemo<FlatServiceRow[]>(() => {
    if (!d) return [];
    const byServiceId = new Map<number, FlatServiceRow>();
    for (const pb of d.packagebundles) {
      for (const svc of pb.packageservice ?? []) {
        byServiceId.set(svc.id, {
          ...svc,
          bundleDiscount: pb.discount ?? null,
          sourceType: pb.source_type ?? null,
        });
      }
    }
    // Ensure flat service list still surfaces rows that weren't nested.
    for (const svc of d.packageservices) {
      if (!byServiceId.has(svc.id)) {
        byServiceId.set(svc.id, { ...svc, bundleDiscount: null, sourceType: null });
      }
    }
    return [...byServiceId.values()];
  }, [d]);

  // Standard cash-flow filter (mirrors RevenueConcentrationMetric):
  //   revenueIn  = cash_flow='in' minus tax/adjustment/cancel bookkeeping
  //   refundsOut = cash_flow='out' AND is_refund — only real money returned
  //
  // Without this filter, the cashOut total includes service-settlement
  // entries (consumed-against-prepayment ledger rows with is_refund=0).
  // Treating those as refunds inflated the balance — a fully-paid plan
  // with 2 of 6 sessions consumed read as "owes 29,994" instead of "0".
  const revenueIn = advances
    .filter((a) => a.cash_flow === 'in' && !a.is_adjustment && !a.is_cancel)
    .reduce((s, a) => s + Number(a.cash_amount || 0), 0);
  const refundsOut = advances
    .filter((a) => a.cash_flow === 'out' && a.is_refund)
    .reduce((s, a) => s + Number(a.cash_amount || 0), 0);
  // "Settled / refunded" tile keeps its existing union semantic so the
  // legacy display matches the legacy view, but balance uses the strict
  // refund-only number.
  const cashOutDisplay = advances
    .filter((a) => a.cash_flow === 'out')
    .reduce((s, a) => s + Number(a.cash_amount || 0), 0);
  const balance = Number(d?.grand_total || 0) - revenueIn + refundsOut;

  const fmt = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const handlePrint = () => {
    if (!planId) return;
    const url = `/api/packages/pdf/${planId}`;
    // Browsers can't bypass the OS print dialog from web code (security
    // boundary), but we can skip the "new tab → click the printer icon"
    // detour: load the PDF in a hidden iframe, call print() on load. The
    // user's default printer is pre-selected in the dialog. If kiosk-print
    // is enabled in the browser, this prints immediately with no dialog.
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    frame.onload = () => {
      try {
        frame.contentWindow?.focus();
        frame.contentWindow?.print();
      } catch {
        window.open(url, '_blank', 'noopener');
      }
      // Keep the iframe around long enough for the print dialog to consume
      // it; the dialog detaches from the iframe once dispatched.
      window.setTimeout(() => frame.remove(), 60_000);
    };
    frame.src = url;
    document.body.appendChild(frame);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          // Fixed height (not max-height) so the dialog is the same size
          // whether data is loading or loaded. `max-h-[85vh]` is a cap;
          // the dialog still shrunk to fit the small loading skeleton
          // and grew when content arrived — that growth was the visible
          // jump on cold cache. `h-[85vh]` pins it.
          className="flex h-[85vh] max-w-5xl flex-col p-0 overflow-hidden"
          aria-describedby={undefined}
        >
          <DialogHero
            className="shrink-0"
            icon={ClipboardList}
            title={
              <span className="flex flex-wrap items-center gap-2">
                <span>Plan #{pkg?.name ?? planId}</span>
                {pkg?.plan_type && (
                  <Badge variant={pkg.plan_type === 'membership' ? 'brand' : pkg.plan_type === 'bundle' ? 'warning' : 'neutral'}>
                    {String(pkg.plan_type)}
                  </Badge>
                )}
                {pkg?.is_refund ? <Badge variant="danger">Refunded</Badge> : null}
                {d?.membership && (
                  <Badge variant="brand" title={d.membership}>
                    <span className="truncate max-w-[200px]">{d.membership}</span>
                  </Badge>
                )}
              </span>
            }
            description="Services, payments, and refunds for this plan."
          />

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {detail.isLoading && (
              // Tall skeleton so the body doesn't compress on first paint —
              // pairs with the dialog's `max-h-[85vh]` cap so the operator
              // sees a stable surface area even while data is in flight.
              <div className="space-y-3">
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-48 w-full" />
                <Skeleton className="h-32 w-full" />
              </div>
            )}
            {detail.error && (
              <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
                Couldn't load plan: {(detail.error as Error).message}
              </div>
            )}
            {d && pkg && (
              <>
                {/* Summary grid */}
                <section className="grid grid-cols-2 gap-3 rounded-lg bg-surface p-3 text-[12.5px] sm:grid-cols-4">
                  <SummaryCell label="Patient" value={pkg.user?.name ?? '—'} />
                  <SummaryCell label="Centre" value={pkg.location?.name ?? '—'} />
                  <SummaryCell
                    label="Sessions"
                    value={
                      flatServices.length > 0
                        ? `${flatServices.filter((s) => s.is_consumed).length} / ${flatServices.length}`
                        : pkg.session_count != null
                          ? String(pkg.session_count)
                          : '—'
                    }
                  />
                  <SummaryCell label="Total" value={fmt(Number(d.grand_total))} highlight />
                  <SummaryCell label="Cash received" value={fmt(revenueIn)} tone="success" />
                  <SummaryCell label="Settled / refunded" value={fmt(cashOutDisplay)} tone="warning" />
                  <SummaryCell label="Outstanding" value={fmt(balance)} tone={balance > 0 ? 'warning' : 'default'} />
                </section>

                {/* Services — shared `<PlanServicesTable>` so the column
                    set/labels stay in lockstep with the edit dialog. */}
                <section>
                  <h3 className="mb-2 text-[10.5px] font-semibold uppercase tracking-wider text-fg-subtle">
                    Services <span className="text-fg-muted">· {flatServices.length}</span>
                  </h3>
                  <PlanServicesTable
                    rows={flatServices.map((s) => {
                      const taxInc = Number(s.tax_including_price ?? s.price);
                      const tax = Number(s.tax_price ?? 0);
                      return {
                        id: s.id,
                        serviceName: s.service?.name ?? `Service #${s.service_id}`,
                        sourceType: s.sourceType,
                        regularPrice: Number(s.orignal_price),
                        discountName: s.bundleDiscount?.name ?? null,
                        discountDelta: Math.max(0, Number(s.orignal_price) - Number(s.price)),
                        preTaxAmount: taxInc - tax,
                        taxPrice: s.tax_percentage ? tax : 0,
                        totalPrice: taxInc,
                        isConsumed: !!s.is_consumed,
                        consumedAt: s.consumed_at,
                        soldByName: s.sold_by?.name ?? null,
                        canEditSoldBy: canEditSoldBy && !s.is_consumed,
                      };
                    })}
                    showConsumed
                    showSoldBy
                    onEditSoldBy={(id) => setSoldByServiceId(Number(id))}
                  />
                </section>

                {/* Payment history */}
                <section>
                  <h3 className="mb-2 text-[10.5px] font-semibold uppercase tracking-wider text-fg-subtle">
                    Payment history <span className="text-fg-muted">· {advances.length}</span>
                  </h3>
                  <PaymentHistoryList
                    advances={advances}
                    onEdit={canEditCash ? (id) => setCashEditId(id) : undefined}
                  />
                </section>
              </>
            )}
          </div>

          <DialogFooter className="shrink-0 gap-2 border-t border-hairline bg-surface/30 px-5 py-3 sm:justify-between">
            <div className="flex flex-wrap gap-2">
              {canEdit && planId && pkg?.plan_type !== 'membership' && onEdit && (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  // Warm the edit-form cache eagerly: prefetch on hover
                  // (mouse) and focus (keyboard) so the manage dialog
                  // opens with data already in flight or resolved. The
                  // first-click "blink" the operator sees is the manage
                  // dialog mounting in its loading shell, then growing
                  // when editData arrives — prefetch closes that gap.
                  onMouseEnter={() => {
                    qc.prefetchQuery({
                      queryKey: ['plans', 'edit', 'form-data', planId],
                      queryFn: () => fetchPlanEditData(planId),
                    });
                  }}
                  onFocus={() => {
                    qc.prefetchQuery({
                      queryKey: ['plans', 'edit', 'form-data', planId],
                      queryFn: () => fetchPlanEditData(planId),
                    });
                  }}
                  onClick={() => onEdit(planId)}
                >
                  <Pencil className="size-3.5" />
                  Manage
                </Button>
              )}
              {canPrint && planId && (
                <>
                  <Button type="button" variant="secondary" size="sm" onClick={handlePrint}>
                    <Printer className="size-3.5" />
                    Print
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => window.open(`/api/packages/pdf/${planId}`, '_blank', 'noopener')}
                  >
                    <Download className="size-3.5" />
                    Save PDF
                  </Button>
                </>
              )}
            </div>
            <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {planId && (
        <PlanCashEditDialog
          packageId={planId}
          advanceId={cashEditId}
          open={cashEditId !== null}
          onOpenChange={(o) => !o && setCashEditId(null)}
          permissions={cashPermissions}
        />
      )}

      {planId && pkg?.location_id != null && (
        <PlanSoldByDialog
          packageId={planId}
          packageServiceId={soldByServiceId}
          locationId={pkg.location_id}
          open={soldByServiceId !== null}
          onOpenChange={(o) => !o && setSoldByServiceId(null)}
        />
      )}

    </>
  );
}

function SummaryCell({
  label,
  value,
  highlight,
  tone = 'default',
}: {
  label: string;
  value: string;
  highlight?: boolean;
  tone?: 'default' | 'success' | 'warning';
}) {
  return (
    <div>
      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-fg-subtle">{label}</div>
      <div
        className={cn(
          'mt-0.5 truncate',
          highlight && 'text-[14px] font-semibold',
          !highlight && 'text-[13px]',
          tone === 'success' && 'text-success',
          tone === 'warning' && 'text-warning',
          tone === 'default' && 'text-fg',
        )}
      >
        {value}
      </div>
    </div>
  );
}

