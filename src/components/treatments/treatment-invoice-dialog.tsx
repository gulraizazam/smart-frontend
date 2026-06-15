import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Loader2, Lock, Printer } from 'lucide-react';
import { ApiError } from '@/lib/api';
import {
  treatmentsApi,
  type TreatmentInvoice,
  type TreatmentInvoiceBundle,
  type TreatmentInvoicePackagePrice,
  type TreatmentInvoicePlanInfo,
  type TreatmentInvoiceService,
} from '@/lib/treatments-api';
import { toast } from '@/lib/toast';
import { openPrintWindow } from '@/lib/print-window';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { DialogTitle } from '@radix-ui/react-dialog';

/**
 * Treatment invoice dialog — full plan-consumption flow.
 *
 * Mirrors the legacy Bootstrap modal at `/admin/treatment` 1:1:
 *
 *   1. Show step → `GET /api/treatment/invoice/{id}` returns the
 *      branding header data, the patient's available plans for this
 *      service, and the `service_in_plan` flag.
 *   2. Plan-blocked branch → if no plan exists for this service,
 *      surface the "Add this service to the plan" warning and block
 *      the Print Invoice button.
 *   3. Plan-pick step → operator picks a plan from the dropdown →
 *      `GET /api/treatment/invoice/{id}/plan/{packageId}` returns the
 *      bundles + child services + consumption-lock data
 *      (`total_plan_payments`, `total_consumed_value`, etc.).
 *   4. Service-pick step → operator clicks an unconsumed service row
 *      in the bundle table → client-side `checkConsumptionLock` makes
 *      sure ordering + payment coverage rules pass → if OK,
 *      `GET /api/treatment/invoice/{id}/package-price` returns the
 *      net amount, tax, outstanding, settle, plan balance, and
 *      `remaining` (for partial-bundle consumption).
 *   5. Cash-pay step → cash field updates `outstanding` and `settle`
 *      live, client-side, mirroring the legacy `getinvoicecalculation`
 *      math (the helper is so trivial — `outstanding -= cash;
 *      settle = price - cash` — that we don't bother round-tripping).
 *   6. Save step → `POST /api/treatment/invoice` with the full
 *      bundle of fields the legacy `saveinvoice` controller method
 *      consumes. Routes through that same Laravel method so all the
 *      `package_advances` writes, audit logging, SMS triggers and
 *      Arrived-status transition stay in one canonical place.
 *
 * Surfaces three save-error special cases:
 *   • `setteled: 1`  → "Plan is settled out and can't consume any more
 *      treatments."
 *   • `consumption_locked: 1` → ordering rule rejected the pick.
 *   • Anything else → generic toast with the backend message.
 */

interface Props {
  treatmentId: number | null;
  onOpenChange: (open: boolean) => void;
}

function num(v: unknown, fallback = 0): number {
  if (v === null || v === undefined || v === '') return fallback;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function fmt(v: number, fractionDigits = 0): string {
  return v.toLocaleString(undefined, { maximumFractionDigits: fractionDigits });
}

function formatNow(): string {
  return new Date().toLocaleString(undefined, {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

/**
 * Port of the legacy `checkConsumptionLock(...)` from
 * `public/assets/js/pages/appointment/invoice.js`. Returns `null` when
 * the service may be consumed, or a human reason string when locked.
 *
 * Two rules:
 *   1. **Ordering** — within a `config_group_id`, services with a
 *      lower `consumption_order` that are still un-consumed and have a
 *      price > 0 must be consumed first (the BUY-before-GET-FREE rule).
 *   2. **Payment coverage** — `total_plan_payments` must already cover
 *      `total_consumed_value + this_service_price`. Skipped when the
 *      plan is fully paid (the legacy code allows a 1-rupee tolerance
 *      already in `is_plan_fully_paid`).
 */
export function checkConsumptionLock(args: {
  service: TreatmentInvoiceService;
  configGroupServices: TreatmentInvoicePlanInfo['config_group_services'];
  totalPlanPayments: number;
  totalConsumedRequired: number;
  totalPlanValue: number;
  isPlanFullyPaid: boolean;
}): string | null {
  const { service, configGroupServices, totalPlanPayments, totalConsumedRequired, totalPlanValue, isPlanFullyPaid } = args;

  if (isPlanFullyPaid) return null;

  const groupId = service.config_group_id;
  const order = service.consumption_order ?? 0;
  if (groupId !== null && order > 0) {
    const group = configGroupServices?.[String(groupId)] ?? [];
    const earlierUnconsumed = group.find((g) =>
      !g.is_consumed
      && Number(g.consumption_order) < order
      && Number(g.id) !== Number(service.id)
      && num(g.tax_including_price) > 0,
    );
    if (earlierUnconsumed) {
      return `Consume "${earlierUnconsumed.servicename}" first (paid sessions before discounted ones).`;
    }
  }

  // Mirror the backend gate (saveinvoice): require cumulative payments to
  // cover the REGULAR price of sessions consumed-so-far (this one included),
  // capped at the plan's sold total. `required_to_consume` is the regular
  // amount for a bundle/package line, the sold price otherwise — server-
  // computed, so this matches exactly what happens on actual consume. (The
  // old check used the sold `tax_including_price`, so a Bundle paid at its
  // discounted price looked consumable below its regular price.)
  const thisPrice = num(service.tax_including_price);
  if (thisPrice <= 0) return null; // free/GET session — no payment gate
  const thisRequired = num(service.required_to_consume ?? service.tax_including_price);
  const threshold = Math.min(totalConsumedRequired + thisRequired, totalPlanValue);
  if (totalPlanPayments < threshold) {
    const shortfall = Math.ceil(threshold - totalPlanPayments);
    return `Insufficient payment on this plan. Collect Rs. ${fmt(shortfall)} before consuming this service.`;
  }

  return null;
}

export function TreatmentInvoiceDialog({ treatmentId, onOpenChange }: Props) {
  const open = treatmentId !== null;
  const qc = useQueryClient();
  // Permission gating happens at the row-icon level — the parent only
  // renders the trigger if the user holds `treatments.invoice.create`,
  // so this dialog can assume the user is permitted to save+print.

  const invoiceQuery = useQuery({
    queryKey: ['treatments', 'invoice', treatmentId],
    queryFn: () => treatmentsApi.invoice.show(treatmentId!),
    enabled: open,
    staleTime: 0,
  });

  const invoice = invoiceQuery.data;
  const alreadyPaid = invoice?.invoice_status === true;

  /* ───────── Plan picker ───────── */

  const [selectedPlanId, setSelectedPlanId] = useState<number | null>(null);

  // Auto-select the only plan if there's exactly one — the legacy
  // modal does the same via `option:eq(1)` after the operator gets
  // their cursor anywhere near the dropdown.
  useEffect(() => {
    if (!invoice || alreadyPaid) return;
    if (Array.isArray(invoice.packages) && invoice.packages.length === 1) {
      setSelectedPlanId(invoice.packages[0].id);
    } else {
      setSelectedPlanId(null);
    }
  }, [invoice, alreadyPaid]);

  const planQuery = useQuery({
    queryKey: ['treatments', 'invoice', treatmentId, 'plan', selectedPlanId],
    queryFn: () => treatmentsApi.invoice.plan(treatmentId!, selectedPlanId!),
    enabled: open && !!selectedPlanId,
    staleTime: 0,
  });

  /* ───────── Service pick + price ───────── */

  const [selectedServiceId, setSelectedServiceId] = useState<number | null>(null);

  // Reset service when the plan changes — operator must repick.
  useEffect(() => {
    setSelectedServiceId(null);
  }, [selectedPlanId]);

  const priceQuery = useQuery({
    queryKey: ['treatments', 'invoice', treatmentId, 'price', selectedPlanId, selectedServiceId],
    queryFn: () => treatmentsApi.invoice.packagePrice(treatmentId!, {
      package_id: selectedPlanId!,
      package_service_id: selectedServiceId!,
    }),
    enabled: open && !!selectedPlanId && !!selectedServiceId,
    staleTime: 0,
    // The picked service can be deleted out from under us (plan edited or
    // consumed elsewhere — incl. crm2 on the shared DB) between loading the
    // plan and pricing it. A 404 here is that expected data race, handled in
    // the UI below — keep it out of Sentry (see query-client isMetaExpected).
    meta: { expectedStatuses: [404] },
  });

  // A 404 means the picked service no longer exists; prompt a plan reload
  // rather than leaving a dead price panel + a misleading "pick a service".
  const serviceGone =
    priceQuery.error instanceof ApiError && priceQuery.error.status === 404;

  const handleRefreshPlan = () => {
    setSelectedServiceId(null); // drop the stale pick (also resets priceQuery.error)
    void planQuery.refetch();
  };

  /* ───────── Cash + live recalc ───────── */

  const [cashInput, setCashInput] = useState<string>('');

  // Reset cash when the picked service changes.
  useEffect(() => {
    setCashInput('');
  }, [selectedServiceId]);

  const liveOutstanding = useMemo(() => {
    if (!priceQuery.data) return 0;
    const cash = num(cashInput);
    const baseOutstanding = priceQuery.data.outstanding;
    if (cash <= 0) return baseOutstanding;
    return Math.max(0, baseOutstanding - cash);
  }, [priceQuery.data, cashInput]);

  const liveSettle = useMemo(() => {
    if (!priceQuery.data) return 0;
    const cash = num(cashInput);
    if (cash <= 0) return priceQuery.data.settle_amount;
    return Math.max(0, priceQuery.data.service_price - cash);
  }, [priceQuery.data, cashInput]);

  /* ───────── Plan-membership gate ───────── */

  // `service_in_plan` is true when the service exists in any active plan
  // for this patient at this centre — consumed or not. `packages` lists
  // only the plans that still have an UNCONSUMED session of it (what the
  // operator can actually consume from). Splitting those two apart tells
  // the two "nothing to invoice" empty states apart:
  //   • not in any plan          → service_in_plan false + no packages
  //   • in a plan, all consumed  → service_in_plan true  + no packages
  const hasAvailableSession =
    Array.isArray(invoice?.packages) && (invoice?.packages?.length ?? 0) > 0;
  const serviceInPlan = invoice?.service_in_plan === true;
  const notInAnyPlan = !!invoice && !alreadyPaid && !serviceInPlan && !hasAvailableSession;
  const allSessionsConsumed = !!invoice && !alreadyPaid && serviceInPlan && !hasAvailableSession;
  // Either empty state blocks the save flow (nothing to consume); the
  // modal renders a distinct warning for each below.
  const blockedByPlan = notInAnyPlan || allSessionsConsumed;

  /* ───────── Save ───────── */

  const [savedInvoiceId, setSavedInvoiceId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Reset save state when the dialog reopens or the invoice payload changes.
  useEffect(() => {
    if (!invoice) return;
    if (alreadyPaid) {
      setSavedInvoiceId(invoice.invoice_id ?? null);
      return;
    }
    setSavedInvoiceId(null);
    setSaveError(null);
  }, [invoice, alreadyPaid]);

  // Pull the currently-picked service for the consumption-lock check
  // and to drive the save payload's `tax_treatment_type_id` etc.
  const pickedService = useMemo<TreatmentInvoiceService | null>(() => {
    if (!planQuery.data || !selectedServiceId) return null;
    return planQuery.data.package_services.find((s) => s.id === selectedServiceId) ?? null;
  }, [planQuery.data, selectedServiceId]);

  // Lock evaluation: surfaces the same red-banner message the legacy
  // modal displays under the bundle table.
  const lockReason = useMemo(() => {
    if (!planQuery.data || !pickedService) return null;
    return checkConsumptionLock({
      service: pickedService,
      configGroupServices: planQuery.data.config_group_services,
      totalPlanPayments: planQuery.data.total_plan_payments,
      // Regular-price basis (falls back to the old sold-based values if an
      // older API build doesn't send them — no cap when total_plan_value is
      // absent, so min() is a no-op).
      totalConsumedRequired: planQuery.data.total_consumed_required ?? planQuery.data.total_consumed_value,
      totalPlanValue: planQuery.data.total_plan_value ?? Number.POSITIVE_INFINITY,
      isPlanFullyPaid: planQuery.data.is_plan_fully_paid,
    });
  }, [planQuery.data, pickedService]);

  const handlePrintInvoice = async () => {
    if (!invoice || !treatmentId || saving) return;

    // Reprint path: the invoice was already saved for this treatment.
    // Skip the save flow entirely and open the SPA print page for this
    // appointment — operators routinely need a second copy (lost print,
    // patient asks for a duplicate, audit, etc.). The SPA route renders
    // with the same `invoice-logo.png` the plans and consultancy prints
    // use; the legacy `/api/invoices/{id}/pdf/print/1` PDF didn't.
    if (alreadyPaid) {
      openPrintWindow(`${import.meta.env.BASE_URL}treatments/${treatmentId}/invoice/print?auto=1`);
      return;
    }

    if (blockedByPlan) {
      toast.error('Add this service to the patient\'s plan before invoicing.');
      return;
    }

    if (!selectedPlanId) {
      toast.error('Pick a plan to consume from.');
      return;
    }

    if (!selectedServiceId || !priceQuery.data) {
      toast.error('Pick a service from the bundle table.');
      return;
    }

    if (lockReason) {
      toast.error(lockReason);
      return;
    }

    if (liveOutstanding > 0) {
      toast.error('Add the related payment to the plan to proceed.');
      return;
    }

    // Open a BLANK tab synchronously (still inside the click gesture) so
    // the browser doesn't block it, then save, refresh the datatable, and
    // navigate the tab to the print page. Awaiting the list refetch before
    // the print window's window.print() modal grabs the thread is what
    // keeps the row's status from staying stale until a manual reload.
    const printUrl = `${import.meta.env.BASE_URL}treatments/${treatmentId}/invoice/print?auto=1`;
    let popup: Window | null = window.open('', '_blank');

    setSaving(true);
    setSaveError(null);
    try {
      // `tax_both` services get the optional exclusive flag; everything
      // else passes 0 and the backend infers the right is_exclusive.
      const isTaxBoth = num(invoice.service?.tax_treatment_type_id) === 2;
      const result = await treatmentsApi.invoice.saveTreatment({
        appointment_id: treatmentId,
        package_id: selectedPlanId,
        package_service_id: selectedServiceId,
        amount_create: priceQuery.data.amount,
        tax_create: priceQuery.data.tax_price,
        price: priceQuery.data.service_price,
        cash: num(cashInput),
        settle: liveSettle,
        outstand: liveOutstanding,
        balance: priceQuery.data.balance,
        remaining: priceQuery.data.remaining,
        package_mode_id: 0,
        // The SPA's flow always consumes a service from the table, so
        // checked_treatment is fixed at 1 (legacy uses 0 only when the
        // operator pays for the whole bundle without consuming a row).
        checked_treatment: 1,
        exclusive_or_bundle: isTaxBoth ? 0 : 0,
        tax_treatment_type_id: invoice.service?.tax_treatment_type_id ?? null,
      });

      const newId = result.invoice_id;
      setSavedInvoiceId(newId);
      toast.success('Invoice successfully created.');

      // Refresh the datatable and AWAIT it before the print window grabs
      // the thread — otherwise the row's status stays stale until reload.
      await qc.invalidateQueries({ queryKey: ['treatments', 'list'] });
      // Secondary refreshes — fire and forget. The dialog's own invoice
      // cache, plus cross-entity surfaces: treatment invoice consumption
      // may flip the lead status (and the calendar). The treatment
      // calendar is keyed `['calendar', 'scheduled-treatments', …]`
      // (not `'scheduled'` — RHQ matches array elements exactly).
      qc.invalidateQueries({ queryKey: ['treatments', 'invoice', treatmentId] });
      qc.invalidateQueries({ queryKey: ['treatments', 'detail', treatmentId] });
      qc.invalidateQueries({ queryKey: ['leads'] });
      qc.invalidateQueries({
        queryKey: ['calendar', 'scheduled-treatments'],
        refetchType: 'all',
      });

      // Hand the (already-open) tab to the SPA's printable page. `?auto=1`
      // makes it fire window.print() once data + logo settle, then close
      // on afterprint. BASE_URL handles the prod `/` basename.
      if (popup) {
        popup.location.href = printUrl;
      } else {
        popup = openPrintWindow(printUrl);
      }
    } catch (err) {
      // Tear down the blank tab we pre-opened so a failed save doesn't
      // leave an orphaned about:blank window behind.
      popup?.close();
      // Three known business-error shapes from the legacy controller.
      // Surface each with copy that matches the legacy modal exactly.
      if (err instanceof ApiError) {
        const errors = (err.errors ?? {}) as Record<string, unknown>;
        if ((errors as { setteled?: number })?.setteled === 1) {
          setSaveError('This plan is settled out and cannot consume any further treatments.');
          toast.error('This plan is settled out and cannot consume any further treatments.');
        } else if ((errors as { consumption_locked?: number })?.consumption_locked === 1) {
          setSaveError(err.message);
          toast.error(err.message);
        } else {
          setSaveError(err.message);
          toast.error(err.message);
        }
      } else {
        const msg = (err as Error).message || 'Could not create invoice.';
        setSaveError(msg);
        toast.error(msg);
      }
    } finally {
      setSaving(false);
    }
  };

  /* ───────── Render ───────── */

  const errorMsg =
    invoiceQuery.error instanceof ApiError
      ? invoiceQuery.error.message
      : invoiceQuery.error
        ? (invoiceQuery.error as Error).message
        : null;

  // Backend already prefixes doctor names with "Dr"/"Dr." in the user
  // record, so an unconditional "Dr. " template wrote "Dr. Dr Arooj Mustafa".
  // Detect an existing prefix and leave it alone; otherwise add one.
  const doctorDisplay = (name: string) =>
    /^dr\.?\s/i.test(name) ? name : `Dr. ${name}`;

  const headerTitle = invoice?.patient?.name
    ? `${invoice.patient.name}${invoice.doctor?.name ? ` — Treatment with ${doctorDisplay(invoice.doctor.name)}` : ''}`
    : 'Treatment invoice';

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !saving && onOpenChange(false)}>
      <DialogContent className="max-w-3xl p-0 overflow-hidden">
        <header className="flex items-start justify-between gap-3 border-b border-hairline px-5 py-3">
          <DialogTitle className="text-15 font-semibold leading-snug">
            {invoice?.patient?.name ?? 'Treatment invoice'}
            {invoice?.doctor?.name && (
              <>
                <span className="text-fg-muted"> — Treatment with </span>
                <span className="text-accent-cyan-hover">{doctorDisplay(invoice.doctor.name)}</span>
              </>
            )}
          </DialogTitle>
          <span className="sr-only">{headerTitle}</span>
        </header>

        <div className="max-h-[75vh] overflow-y-auto px-5 py-4 space-y-4">
          {invoiceQuery.isLoading && (
            <div className="flex items-center gap-2 text-13 text-fg-muted">
              <Loader2 className="size-4 animate-spin" /> Loading invoice…
            </div>
          )}

          {errorMsg && (
            <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-13 text-danger ring-1 ring-inset ring-danger/20">
              {errorMsg}
            </div>
          )}

          {invoice && (
            <>
              <Branding invoice={invoice} />
              <DateBlock invoice={invoice} />

              {/* Empty state 1 — the service isn't on any of the
                  patient's plans at all. */}
              {notInAnyPlan && (
                <div role="alert" className="flex items-start gap-2 rounded-lg bg-warning-soft p-3 text-13 text-warning ring-1 ring-inset ring-warning/40">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <div>
                    <div className="font-semibold">This service isn't in any of the patient's plans.</div>
                    <p className="mt-0.5 text-12 text-warning/90">
                      {invoice.service?.name ?? 'This service'} isn't part of any active plan for this patient at this centre. Please add this service to a patient plan to consume it.
                    </p>
                  </div>
                </div>
              )}

              {/* Empty state 2 — the service IS on a plan, but every
                  session of it has already been consumed (no pending
                  session left in any plan). */}
              {allSessionsConsumed && (
                <div role="alert" className="flex items-start gap-2 rounded-lg bg-warning-soft p-3 text-13 text-warning ring-1 ring-inset ring-warning/40">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <div>
                    <div className="font-semibold">All sessions of this service are already consumed.</div>
                    <p className="mt-0.5 text-12 text-warning/90">
                      Every session of {invoice.service?.name ?? 'this service'} in the patient's plans has already been used. Please add the service again in any plan to consume it.
                    </p>
                  </div>
                </div>
              )}

              {!alreadyPaid && !blockedByPlan && Array.isArray(invoice.packages) && invoice.packages.length > 0 && (
                <PlanPicker
                  packages={invoice.packages}
                  value={selectedPlanId}
                  onChange={setSelectedPlanId}
                  disabled={saving || savedInvoiceId !== null}
                />
              )}

              {!alreadyPaid && !blockedByPlan && selectedPlanId !== null && (
                <BundleTable
                  loading={planQuery.isLoading || planQuery.isFetching}
                  data={planQuery.data}
                  selectedServiceId={selectedServiceId}
                  onSelectService={setSelectedServiceId}
                  disabled={saving || savedInvoiceId !== null}
                />
              )}

              {/* The picked service vanished (plan changed elsewhere) — the
                  price lookup 404'd. Prompt a reload instead of a dead panel. */}
              {!alreadyPaid && !blockedByPlan && serviceGone && (
                <div role="alert" className="flex items-start gap-2 rounded-lg bg-warning-soft p-3 text-13 text-warning ring-1 ring-inset ring-warning/40">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <div className="flex-1">
                    <div className="font-semibold">This service is no longer available.</div>
                    <p className="mt-0.5 text-12 text-warning/90">
                      The selected service was changed or removed — the plan may have been edited elsewhere. Refresh the plan and pick again.
                    </p>
                    <Button
                      variant="secondary"
                      size="sm"
                      className="mt-2"
                      onClick={handleRefreshPlan}
                      disabled={planQuery.isFetching}
                    >
                      {planQuery.isFetching && <Loader2 className="size-3.5 animate-spin" />}
                      Refresh plan
                    </Button>
                  </div>
                </div>
              )}

              {!alreadyPaid && !blockedByPlan && pickedService && lockReason && !serviceGone && (
                <div role="alert" className="flex items-start gap-2 rounded-lg bg-danger-soft p-3 text-13 text-danger ring-1 ring-inset ring-danger/20">
                  <Lock className="mt-0.5 size-4 shrink-0" />
                  <div>
                    <div className="font-semibold">Cannot consume this service yet.</div>
                    <p className="mt-0.5 text-12">{lockReason}</p>
                  </div>
                </div>
              )}

              {!alreadyPaid && !blockedByPlan && priceQuery.data && !lockReason && (
                <PriceSummary
                  price={priceQuery.data}
                  cashInput={cashInput}
                  onCashChange={setCashInput}
                  liveOutstanding={liveOutstanding}
                  liveSettle={liveSettle}
                  disabled={saving || savedInvoiceId !== null}
                />
              )}

              {!alreadyPaid && priceQuery.data && liveOutstanding > 0 && !lockReason && (
                <div role="alert" className="flex items-start gap-2 rounded-lg bg-warning-soft p-3 text-13 text-warning ring-1 ring-inset ring-warning/40">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <div>
                    <div className="font-semibold">Add the related payment to the plan to proceed.</div>
                    <p className="mt-0.5 text-12 text-warning/90">
                      Outstanding {fmt(liveOutstanding)} — collect cash or top up the plan balance before invoicing.
                    </p>
                  </div>
                </div>
              )}

              {saveError && (
                <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-12p5 text-danger ring-1 ring-inset ring-danger/20">
                  {saveError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <Button
                  variant="accent"
                  size="md"
                  onClick={handlePrintInvoice}
                  disabled={
                    // alreadyPaid is the reprint path — bypass every
                    // save-flow gate (plan picker, service picker,
                    // outstanding, lock) because the invoice already
                    // exists; the click just opens the print URL.
                    alreadyPaid
                      ? false
                      : (
                        saving
                        || savedInvoiceId !== null
                        || blockedByPlan
                        || !selectedPlanId
                        || !selectedServiceId
                        || !priceQuery.data
                        || !!lockReason
                        || liveOutstanding > 0
                      )
                  }
                  title={
                    alreadyPaid
                      ? 'Reprint the saved invoice.'
                      : allSessionsConsumed
                        ? 'All sessions of this service are already consumed.'
                        : notInAnyPlan
                          ? 'This service is not in any of the patient\'s plans.'
                          : !selectedPlanId
                          ? 'Pick a plan to consume from.'
                          : !selectedServiceId
                            ? 'Pick a service from the bundle table.'
                            : lockReason ?? (liveOutstanding > 0 ? 'Outstanding amount unresolved.' : undefined)
                  }
                >
                  {saving ? <Loader2 className="size-4 animate-spin" /> : <Printer className="size-4" />}
                  {alreadyPaid ? 'Print Invoice (Reprint)' : 'Print Invoice'}
                </Button>
              </div>

              {alreadyPaid && (
                <p className="pt-1 text-center text-12 text-fg-muted">
                  This treatment is already invoiced — Print Invoice reprints the saved invoice.
                </p>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ───────── Sub-components ───────── */

function Branding({ invoice }: { invoice: TreatmentInvoice }) {
  const loc = invoice.location_info;
  const acct = invoice.account;
  return (
    <div className="flex items-start justify-between gap-4 rounded-lg bg-surface/40 px-4 py-3 ring-1 ring-inset ring-hairline">
      <div className="min-w-0 flex-1">
        <div className="text-14 font-bold tracking-wider text-fg uppercase">
          {acct?.name ?? 'Cutera Aesthetics'}
        </div>
        {loc?.address && (
          <div className="mt-1 text-12 text-fg-muted">{loc.address}.</div>
        )}
        <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-11p5 text-fg-subtle nums-tabular">
          {loc?.fdo_phone && <span>Phone. {loc.fdo_phone}</span>}
          {acct?.email && <span>| Email. {acct.email}</span>}
          <span>| www.cuteraesthetics.com</span>
          {loc?.ntn && <span>| NTN. {loc.ntn}</span>}
          {loc?.stn && <span>| STN. {loc.stn}</span>}
        </div>
      </div>
      <div className="shrink-0 rounded-md bg-fg px-3 py-1.5 text-13 font-semibold tracking-[0.2em] text-elevated">
        INVOICE
      </div>
    </div>
  );
}

function DateBlock({ invoice }: { invoice: TreatmentInvoice }) {
  return (
    <div className="text-12p5 text-fg-muted nums-tabular">
      <div>{formatNow()}</div>
      {invoice.patient && (
        <div>
          {invoice.patient.name}, <span className="font-semibold text-fg">C-{invoice.patient.id}</span>
        </div>
      )}
    </div>
  );
}

function PlanPicker({
  packages,
  value,
  onChange,
  disabled,
}: {
  packages: Array<{ id: number; name: string }>;
  value: number | null;
  onChange: (next: number | null) => void;
  disabled: boolean;
}) {
  return (
    <label className="block text-12 font-medium text-fg-muted">
      Plan <span className="text-danger">*</span>
      <Select
        value={value ? String(value) : ''}
        onChange={(e) => onChange(Number(e.target.value) || null)}
        disabled={disabled}
        className="mt-1"
      >
        <option value="">Select a plan…</option>
        {packages.map((p) => (
          <option key={p.id} value={p.id}>{p.name}</option>
        ))}
      </Select>
    </label>
  );
}

/**
 * Bundle / service table — one parent row per `package_bundle`, with
 * its child services nested underneath. A radio selects exactly one
 * service. Already-consumed services render with a tick + struck-through
 * row; the picker disables them.
 */
function BundleTable({
  loading,
  data,
  selectedServiceId,
  onSelectService,
  disabled,
}: {
  loading: boolean;
  data: TreatmentInvoicePlanInfo | undefined;
  selectedServiceId: number | null;
  onSelectService: (id: number | null) => void;
  disabled: boolean;
}) {
  // Group services under their bundle.
  const bundleRows = useMemo(() => {
    if (!data) return [] as Array<{ bundle: TreatmentInvoiceBundle; services: TreatmentInvoiceService[] }>;
    const byBundleId = new Map<number, TreatmentInvoiceService[]>();
    for (const svc of data.package_services) {
      const arr = byBundleId.get(Number(svc.package_bundle_id ?? 0)) ?? [];
      arr.push(svc);
      byBundleId.set(Number(svc.package_bundle_id ?? 0), arr);
    }
    return data.package_bundles.map((b) => ({
      bundle: b,
      services: byBundleId.get(Number(b.id)) ?? [],
    }));
  }, [data]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-lg bg-surface/30 p-3 text-12p5 text-fg-muted ring-1 ring-inset ring-hairline">
        <Loader2 className="size-3.5 animate-spin" /> Loading plan details…
      </div>
    );
  }

  if (!data || bundleRows.length === 0) {
    return (
      <div className="rounded-lg bg-surface/30 p-3 text-center text-12p5 text-fg-subtle ring-1 ring-inset ring-hairline">
        No bundles configured for this plan.
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-lg ring-1 ring-inset ring-hairline">
      <table className="min-w-full text-12p5">
        <thead className="bg-surface/60 text-11 font-semibold uppercase tracking-wide text-fg-subtle">
          <tr>
            <th className="px-3 py-2 text-left" style={{ width: '40px' }}></th>
            <th className="px-3 py-2 text-left">Service</th>
            <th className="px-3 py-2 text-left">Discount</th>
            <th className="px-3 py-2 text-right">Price</th>
            <th className="px-3 py-2 text-right">Tax %</th>
            <th className="px-3 py-2 text-right">Total</th>
            <th className="px-3 py-2 text-center">Status</th>
          </tr>
        </thead>
        <tbody>
          {bundleRows.map(({ bundle, services }) => (
            <BundleRow
              key={bundle.id}
              bundle={bundle}
              services={services}
              selectedServiceId={selectedServiceId}
              onSelectService={onSelectService}
              disabled={disabled}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BundleRow({
  bundle,
  services,
  selectedServiceId,
  onSelectService,
  disabled,
}: {
  bundle: TreatmentInvoiceBundle;
  services: TreatmentInvoiceService[];
  selectedServiceId: number | null;
  onSelectService: (id: number | null) => void;
  disabled: boolean;
}) {
  return (
    <>
      <tr className="border-t border-hairline bg-surface/40">
        <td className="px-3 py-2" />
        <td className="px-3 py-2 font-semibold text-fg" colSpan={4}>
          {bundle.bundlename ?? `Bundle #${bundle.id}`}
          {bundle.discountname && (
            <span className="ml-2 inline-flex items-center rounded bg-accent-cyan/10 px-1.5 py-0.5 text-11 font-medium text-accent-cyan-hover">
              {bundle.discountname}
            </span>
          )}
        </td>
        <td className="px-3 py-2 text-right nums-tabular">{fmt(num(bundle.tax_including_price))}</td>
        <td className="px-3 py-2 text-center text-11 text-fg-subtle uppercase">Bundle</td>
      </tr>
      {services.map((svc) => {
        const consumed = !!svc.is_consumed;
        const checked = selectedServiceId === svc.id;
        return (
          <tr
            key={svc.id}
            className={cn(
              'border-t border-hairline-2/60',
              consumed && 'bg-surface/10 text-fg-subtle',
              checked && 'bg-accent-cyan/5',
            )}
          >
            <td className="px-3 py-2 text-center">
              <input
                type="radio"
                name="treatment-invoice-pick"
                checked={checked}
                onChange={() => onSelectService(svc.id)}
                disabled={disabled || consumed}
                aria-label={`Consume ${svc.servicename}`}
              />
            </td>
            <td className={cn('px-3 py-2 pl-8', consumed && 'line-through')}>
              {svc.servicename}
            </td>
            <td className="px-3 py-2 text-fg-subtle">—</td>
            <td className="px-3 py-2 text-right nums-tabular">{fmt(num(svc.tax_exclusive_price))}</td>
            <td className="px-3 py-2 text-right nums-tabular">{fmt(num(svc.tax_percentage), 2)}</td>
            <td className="px-3 py-2 text-right nums-tabular">{fmt(num(svc.tax_including_price))}</td>
            <td className="px-3 py-2 text-center text-11">
              {consumed
                ? <span className="rounded bg-success/10 px-1.5 py-0.5 font-medium text-success">Consumed</span>
                : <span className="rounded bg-elevated px-1.5 py-0.5 font-medium text-fg-muted ring-1 ring-inset ring-hairline">Available</span>
              }
            </td>
          </tr>
        );
      })}
    </>
  );
}

/**
 * Picked-service price summary + cash entry. The four tiles update
 * live as the operator types into the cash field — outstanding and
 * settle are the legacy `getinvoicecalculation` math (computed
 * client-side because it's just `outstanding - cash` / `price - cash`).
 */
function PriceSummary({
  price,
  cashInput,
  onCashChange,
  liveOutstanding,
  liveSettle,
  disabled,
}: {
  price: TreatmentInvoicePackagePrice;
  cashInput: string;
  onCashChange: (next: string) => void;
  liveOutstanding: number;
  liveSettle: number;
  disabled: boolean;
}) {
  // The cash input is only meaningful when the plan balance doesn't
  // already cover the service. If `outstanding === 0` the booking is
  // entirely settled from balance — surfacing a cash input there would
  // confuse the operator (and any non-zero cash they typed would be
  // recorded as a top-up the plan didn't need).
  //
  // Use the *original* outstanding from the API rather than the live
  // value so the field doesn't pop in/out as the operator types.
  const needsCash = price.outstanding > 0;

  return (
    <div className="space-y-3 rounded-lg bg-surface/30 p-3 ring-1 ring-inset ring-hairline">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile label="Service price" value={`Rs. ${fmt(price.service_price)}`} />
        <Tile label="Plan balance" value={`Rs. ${fmt(price.balance)}`} />
        <Tile
          label="Outstanding"
          value={`Rs. ${fmt(liveOutstanding)}`}
          tone={liveOutstanding > 0 ? 'warning' : 'success'}
        />
        <Tile label="Settle from balance" value={`Rs. ${fmt(liveSettle)}`} />
      </div>
      {needsCash && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-12 font-medium text-fg-muted">
            Cash received
            <input
              type="number"
              min="0"
              inputMode="decimal"
              value={cashInput}
              onChange={(e) => onCashChange(e.target.value)}
              disabled={disabled}
              placeholder="0"
              className="mt-1 h-9 w-full rounded-lg bg-elevated px-3 text-13 text-fg ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50 nums-tabular"
            />
          </label>
          {price.remaining > 0 && (
            <div className="block text-11 text-fg-subtle leading-snug pt-5">
              <span className="font-medium text-fg-muted">Remaining bundle:</span> Rs. {fmt(price.remaining)} — partial bundle consumption.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Tile({
  label,
  value,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  tone?: 'neutral' | 'warning' | 'success';
}) {
  const toneClass =
    tone === 'warning'
      ? 'bg-warning-soft text-warning ring-warning/20'
      : tone === 'success'
        ? 'bg-success/10 text-success ring-success/20'
        : 'bg-elevated text-fg ring-hairline';
  return (
    <div className={`rounded-lg px-3 py-2 ring-1 ring-inset ${toneClass}`}>
      <div className="text-11 font-medium uppercase tracking-wide opacity-70">{label}</div>
      <div className="text-14 font-semibold nums-tabular">{value}</div>
    </div>
  );
}
