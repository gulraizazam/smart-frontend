import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchPlanEditData } from '@/lib/plan-api';
import { ClipboardList, Download, Pencil, Printer, ScrollText } from 'lucide-react';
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
import { PlanLogDialog } from './plan-log-dialog';
import { PlanSoldByDialog } from './plan-sold-by-dialog';
import { PaymentHistoryList, type PackageAdvance } from './payment-history-list';
import { PlanServicesTable } from './plan-services-table';

/**
 * Read-only plan detail (legacy parity). Source: `GET /api/plans/display/{id}`.
 *
 * Layout mirrors the Blade display modal:
 *   - Summary strip (patient, centre, membership, totals)
 *   - Services table: Service, Type, Regular, Discount (name + value),
 *                     Subtotal (post-discount = Total − Tax), Tax, Total,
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
  // Configurable Buy/Get queue position from package_services. Surfaced
  // on the row badge so the operator can see consume order at a glance.
  // Zero on non-configurable sessions.
  consumption_order?: number;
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
  // bundle.services_price is the **catalog regular total** (sum of the
  // bundle's component services at full rate). bundle.price is the
  // bundle's sold-at price. service_price on the package_bundles row
  // mirrors bundle.price (sold), not services_price (regular) — so the
  // dialog's REGULAR column needs services_price to show the true list
  // price for bundles that ship with a built-in markdown.
  bundle?: (Named & {
    price?: number | string | null;
    services_price?: number | string | null;
  }) | null;
  service?: (Named & { price?: number | string | null }) | null;
  service_bundle?: {
    service?: (Named & { price?: number | string | null }) | null;
  } | null;
  discount?: (Named & { type?: string; amount?: string | number }) | null;
  /** Configurable Buy/Get group key — same value across all bundles in
   *  one Buy/Get bundle. Lets the detail surface render the same
   *  "↳ children under discount-name parent" layout the edit dialog uses. */
  config_group_id?: string | null;
  /** Membership-only — `package_bundles.membership_type_id` plus the
   *  eager-loaded `membership_type` relation. Membership rows have
   *  `service` and `bundle` both null, and the `packageservice` child
   *  has `service_id = NULL`, so the only place to read the displayed
   *  name from is `membership_type.name`. */
  membership_type_id?: number | null;
  membership_type?: Named | null;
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
  /** Gates the "View log" footer button. Backend re-checks
   *  `patients_plan_log` (aliased from `plans.log.view`). */
  canViewLog?: boolean;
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
  /** Configurable Buy/Get bundle id propagated from the parent
   *  package_bundle so the table renders these rows as `↳` children
   *  of a synthesised discount-name header (same as edit mode). */
  configGroupId: string | null;
};

export function PlanDetailDialog({
  planId,
  open,
  onOpenChange,
  canPrint = true,
  canEditCash = true,
  canEditSoldBy = true,
  canViewLog = false,
  cashPermissions,
  canEdit = false,
  onEdit,
}: Props) {
  const [cashEditId, setCashEditId] = useState<number | null>(null);
  const [soldByServiceId, setSoldByServiceId] = useState<number | null>(null);
  const [logOpen, setLogOpen] = useState(false);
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
          configGroupId: pb.config_group_id ?? null,
        });
      }
    }
    // Ensure flat service list still surfaces rows that weren't nested.
    for (const svc of d.packageservices) {
      if (!byServiceId.has(svc.id)) {
        byServiceId.set(svc.id, {
          ...svc,
          bundleDiscount: null,
          sourceType: null,
          configGroupId: null,
        });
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
    // Open the SPA's printable invoice in a new tab; the page auto-fires
    // window.print() on mount when ?auto=1 is set. Replaces the legacy
    // dompdf endpoint — design lives in the SPA now. BASE_URL includes
    // the deploy basename (`/admin-v2/` in prod, `/` in dev) so the URL
    // resolves the same in both environments.
    window.open(
      `${import.meta.env.BASE_URL}plans/${planId}/print?auto=1`,
      '_blank',
      'noopener',
    );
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
                    Services <span className="text-fg-muted">· {(d?.packagebundles ?? []).length || flatServices.length}</span>
                  </h3>
                  <PlanServicesTable
                    rows={(() => {
                      // Build parent + indented children for each bundle so
                      // the view surface matches the legacy `display.blade.php`
                      // tree rendering (the same treatment create/edit use).
                      // Mirrors `PlanService::displayData` semantics: bundle
                      // and service_bundle source types group their child
                      // package_services under the bundle name; plain
                      // 'service' rows render solo.
                      const rows: Parameters<typeof PlanServicesTable>[0]['rows'] = [];
                      const seenServiceIds = new Set<number>();

                      for (const pb of d?.packagebundles ?? []) {
                        const children = pb.packageservice ?? [];

                        // Membership rows are special — `service` and
                        // `bundle` relations are both null, and the
                        // single child `package_services` row carries
                        // `service_id = NULL` (the membership IS the
                        // unit). Render the bundle as one row with the
                        // membership type name pulled off the eager-
                        // loaded `membership_type` relation. Skip the
                        // generic child-iteration path entirely so the
                        // table doesn't fall back to "Service #null".
                        if (pb.membership_type_id != null) {
                          const child = children[0];
                          if (child) seenServiceIds.add(child.id);
                          const pbTaxInc = Number(pb.tax_including_price ?? 0);
                          const pbTax = Number(pb.tax_price ?? 0);
                          const pbServicePrice = Number(pb.service_price ?? 0);
                          rows.push({
                            id: child?.id ?? `pb-${pb.id}`,
                            serviceName: pb.membership_type?.name ?? 'Membership',
                            sourceType: 'membership',
                            regularPrice: pbServicePrice,
                            discountName: pb.discount?.name ?? null,
                            discountDelta: Math.max(0, pbServicePrice - pbTaxInc),
                            preTaxAmount: pbTaxInc - pbTax,
                            taxPrice: pb.tax_percentage ? pbTax : 0,
                            totalPrice: pbTaxInc,
                            isConsumed: !!child?.is_consumed,
                            consumedAt: child?.consumed_at,
                            soldByName: child?.sold_by?.name ?? null,
                            canEditSoldBy,
                          });
                          continue;
                        }

                        const isGrouped =
                          (pb.source_type === 'bundle' || pb.source_type === 'service_bundle')
                          && children.length > 1;

                        if (isGrouped) {
                          const consumedCount = children.filter((c) => c.is_consumed).length;
                          const totalSessions = children.length;
                          const parentId = `pb-${pb.id}`;
                          const pbTaxInc = Number(pb.tax_including_price ?? 0);
                          const pbTax = Number(pb.tax_price ?? 0);
                          const pbServicePrice = Number(pb.service_price ?? 0);
                          // Catalog regular price hierarchy:
                          //   • Bundle.services_price (sum of component
                          //     services at full rate) — when present.
                          //   • service_bundle.service.price × sessions —
                          //     for service_bundle multi-session packs.
                          //   • Fall back to pb.service_price (sold rate)
                          //     so rows without a separate list price
                          //     stay rendered.
                          const bundleRegular = Number(pb.bundle?.services_price ?? 0);
                          const sbRegular =
                            Number(pb.service_bundle?.service?.price ?? 0) * totalSessions;
                          const regularPrice =
                            bundleRegular > 0 ? bundleRegular
                              : sbRegular > 0 ? sbRegular
                                : pbServicePrice;

                          // Discount delta compares like-with-like: pre-tax
                          // regular minus pre-tax sold (pbServicePrice). The
                          // earlier `regularPrice - pbTaxInc` mixed pre-tax
                          // regular against post-tax inclusive total, which
                          // collapsed real savings (e.g. 3,995 → 595 because
                          // tax was eating most of the gap).
                          rows.push({
                            id: parentId,
                            serviceName: pb.bundle?.name ?? pb.service?.name ?? 'Bundle',
                            sourceType: pb.source_type ?? null,
                            regularPrice,
                            discountName: pb.discount?.name ?? null,
                            discountDelta: Math.max(0, regularPrice - pbServicePrice),
                            preTaxAmount: pbTaxInc - pbTax,
                            taxPrice: pb.tax_percentage ? pbTax : 0,
                            totalPrice: pbTaxInc,
                            consumedCount,
                            sessionCount: totalSessions,
                            groupId: pb.config_group_id ?? null,
                            groupName: pb.discount?.name ?? null,
                          });

                          for (const svc of children) {
                            seenServiceIds.add(svc.id);
                            const taxInc = Number(svc.tax_including_price ?? svc.price);
                            const tax = Number(svc.tax_price ?? 0);
                            rows.push({
                              id: svc.id,
                              serviceName: svc.service?.name ?? `Service #${svc.service_id}`,
                              parentRowId: parentId,
                              regularPrice: 0,
                              discountDelta: Math.max(0, Number(svc.orignal_price) - Number(svc.price)),
                              preTaxAmount: taxInc - tax,
                              taxPrice: svc.tax_percentage ? tax : 0,
                              totalPrice: taxInc,
                              isConsumed: !!svc.is_consumed,
                              consumedAt: svc.consumed_at,
                              soldByName: svc.sold_by?.name ?? null,
                              canEditSoldBy,
                            });
                          }
                        } else {
                          // Plan subtype / single-session bundles render
                          // each service flat — same shape as before.
                          for (const svc of children) {
                            seenServiceIds.add(svc.id);
                            const taxInc = Number(svc.tax_including_price ?? svc.price);
                            const tax = Number(svc.tax_price ?? 0);
                            rows.push({
                              id: svc.id,
                              serviceName: svc.service?.name ?? `Service #${svc.service_id}`,
                              sourceType: pb.source_type ?? null,
                              regularPrice: Number(svc.orignal_price),
                              discountName: pb.discount?.name ?? null,
                              discountDelta: Math.max(0, Number(svc.orignal_price) - Number(svc.price)),
                              preTaxAmount: taxInc - tax,
                              taxPrice: svc.tax_percentage ? tax : 0,
                              totalPrice: taxInc,
                              isConsumed: !!svc.is_consumed,
                              consumedAt: svc.consumed_at,
                              soldByName: svc.sold_by?.name ?? null,
                              canEditSoldBy,
                              groupId: pb.config_group_id ?? null,
                              groupName: pb.discount?.name ?? null,
                              // Surfaced from `package_services` on
                              // configurable group rows so the detail
                              // surface mirrors the edit-dialog
                              // queue-order chip.
                              consumptionOrder: svc.consumption_order,
                            });
                          }
                        }
                      }

                      // Orphan services that weren't nested under any bundle
                      // — keep the legacy fallback so they still surface.
                      for (const svc of d?.packageservices ?? []) {
                        if (seenServiceIds.has(svc.id)) continue;
                        const taxInc = Number(svc.tax_including_price ?? svc.price);
                        const tax = Number(svc.tax_price ?? 0);
                        rows.push({
                          id: svc.id,
                          serviceName: svc.service?.name ?? `Service #${svc.service_id}`,
                          regularPrice: Number(svc.orignal_price),
                          discountDelta: Math.max(0, Number(svc.orignal_price) - Number(svc.price)),
                          preTaxAmount: taxInc - tax,
                          taxPrice: svc.tax_percentage ? tax : 0,
                          totalPrice: taxInc,
                          isConsumed: !!svc.is_consumed,
                          consumedAt: svc.consumed_at,
                          soldByName: svc.sold_by?.name ?? null,
                          canEditSoldBy,
                        });
                      }

                      return rows;
                    })()}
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
              {canEdit && planId && onEdit && (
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
                    onClick={() =>
                      window.open(
                        `${import.meta.env.BASE_URL}plans/${planId}/print`,
                        '_blank',
                        'noopener',
                      )
                    }
                  >
                    <Download className="size-3.5" />
                    Save PDF
                  </Button>
                </>
              )}
              {canViewLog && planId && pkg?.patient_id != null && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setLogOpen(true)}
                >
                  <ScrollText className="size-3.5" />
                  View log
                </Button>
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

      {planId && pkg?.patient_id != null && (
        <PlanLogDialog
          planId={planId}
          patientId={pkg.patient_id}
          open={logOpen}
          onOpenChange={setLogOpen}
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

