import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, FileText, Loader2, Printer } from 'lucide-react';
import { ApiError } from '@/lib/api';
import {
  consultationsApi,
  type ConsultancyInvoice,
} from '@/lib/consultations-api';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { DialogTitle } from '@radix-ui/react-dialog';

/**
 * Consultancy invoice dialog (slim version).
 *
 * Two actions only:
 *   • Print Invoice — flips the consultation to the Arrived status
 *     (server-side `updateStatus` against the status flagged
 *     `is_arrived`), then opens a print window with the invoice
 *     receipt and triggers `window.print()`. If the consultation is
 *     already Arrived (e.g. an invoice has already been generated),
 *     the print runs immediately without re-flipping the status.
 *   • Print Consultation Form — disabled until the consultation is
 *     Arrived. Opens a print window with a blank consultation form
 *     pre-filled with the patient/doctor/service/date header.
 *
 * Discount, cash-received, payment-mode, and the final stats card
 * have been removed. We don't go through the legacy
 * `/api/consultancy/invoice` save path either — printing is fully
 * client-side via `window.print()`. No third-party libs.
 */

interface Props {
  consultancyId: number | null;
  onOpenChange: (open: boolean) => void;
}

function num(v: unknown, fallback = 0): number {
  if (v === null || v === undefined || v === '') return fallback;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function fmt(v: number): string {
  return v.toLocaleString(undefined, { maximumFractionDigits: 2 });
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
 * Backend stores doctor names already prefixed with "Dr"/"Dr." in some
 * tenants — detect an existing prefix so we don't render
 * "Dr. Dr Arooj Mustafa".
 */
const doctorDisplay = (name: string) =>
  /^dr\.?\s/i.test(name) ? name : `Dr. ${name}`;

export function ConsultationInvoiceDialog({ consultancyId, onOpenChange }: Props) {
  const open = consultancyId !== null;
  const qc = useQueryClient();

  const invoiceQuery = useQuery({
    queryKey: ['consultations', 'invoice', consultancyId],
    queryFn: () => consultationsApi.invoice.show(consultancyId!),
    enabled: open,
    staleTime: 0,
  });

  // Fetch the consultation itself so we can read its current status
  // flags. The Print Consultation Form button is enabled by default
  // when the consultation is already Arrived or Converted, not just
  // when the legacy invoice row exists. The list-row's status would
  // also work, but querying here keeps the dialog self-contained.
  const consultationQuery = useQuery({
    queryKey: ['consultations', 'detail', consultancyId],
    queryFn: () => consultationsApi.show(consultancyId!),
    enabled: open,
    staleTime: 0,
  });

  const invoice = invoiceQuery.data;
  // `invoice_status === true` means a paid invoice already exists in
  // the legacy table — we treat that as "already Arrived" because the
  // legacy save-invoice flow flips the appointment status as a side
  // effect.
  const alreadyInvoiced = invoice?.invoice_status === true;

  const consultationStatusFlags = consultationQuery.data?.appointment_status;
  // Consultation is treated as "arrived" for the form-button gate when
  // its current status carries `is_arrived` or `is_converted` (Converted
  // is a downstream state of Arrived in the lifecycle, so a converted
  // consultation has implicitly already arrived).
  const statusArrivedOrConverted = !!(
    consultationStatusFlags?.is_arrived || consultationStatusFlags?.is_converted
  );

  const [arrivedNow, setArrivedNow] = useState(false);
  const [printingInvoice, setPrintingInvoice] = useState(false);

  // The dialog stays mounted in the parent tree (open is driven by
  // `consultancyId !== null`), so component state survives close/reopen.
  // Reset the local "arrived in this session" flag whenever the target
  // consultation changes — otherwise a Pending consultation opened
  // right after an Arrived one inherits the previous session's `true`
  // and shows Print consultation form as enabled by mistake.
  useEffect(() => {
    setArrivedNow(false);
  }, [consultancyId]);

  const isArrived = alreadyInvoiced || statusArrivedOrConverted || arrivedNow;

  const basePrice = num(invoice?.price_tax);
  const tax = num(invoice?.tax);
  const total = num(invoice?.tax_amt) || basePrice;

  const errorMsg =
    invoiceQuery.error instanceof ApiError
      ? invoiceQuery.error.message
      : invoiceQuery.error
        ? (invoiceQuery.error as Error).message
        : null;

  const handlePrintInvoice = async () => {
    if (!invoice || !consultancyId) return;

    const printUrl = `${import.meta.env.BASE_URL}consultations/${consultancyId}/invoice/print?auto=1`;

    // For a fresh consultation we open a BLANK tab synchronously on the
    // click, save the invoice, refresh the datatable, THEN navigate the
    // tab to the printable page. Two reasons for this order:
    //   1. Opening the tab up-front (still inside the click handler) keeps
    //      the browser treating it as a user-initiated popup — an async
    //      `window.open` after an `await` is flagged programmatic and
    //      blocked.
    //   2. The print page calls `window.print()`, whose modal blocks the
    //      thread. A fire-and-forget list refetch fired right before that
    //      got starved, so the row kept showing the pre-invoice status
    //      until a manual reload. Awaiting the refetch before we hand the
    //      thread to the print window guarantees it flips to Arrived.
    // Re-prints (alreadyInvoiced) skip the save and open print directly.
    let popup: Window | null = null;
    if (!isArrived) {
      popup = window.open('', '_blank');
    }

    setPrintingInvoice(true);
    try {
      // First click on a fresh consultation: persist the invoice via the
      // legacy save-invoice path. That endpoint atomically creates the
      // Invoice + PackageAdvance rows AND flips the appointment to
      // Arrived inside the same transaction (bypassing the manual-Arrived
      // guard on /status, which exists to enforce exactly this funnel).
      // Re-prints (alreadyInvoiced) skip the save and just open the print
      // window with the cached invoice payload.
      if (!isArrived) {
        // Backend `saveInvoice` field semantics (see ConsultancyInvoiceService):
        //   price          → InvoiceDetails.tax_including_price (TOTAL inc tax)
        //   amount_create  → InvoiceDetails.tax_exclusive_serviceprice (pre-tax base)
        //   tax_create     → InvoiceDetails.tax_price (tax amount)
        // `invoice.price` from the calculator is the pre-tax base; the
        // SummaryGrid in the dialog already treats `tax_amt` as the total.
        const basePriceNum = num(invoice.price);
        const taxAmount = Math.max(0, total - basePriceNum);
        // Default payment mode = first non-"Select" entry (typically Cash).
        const paymentModeId = (() => {
          const entries = Object.entries(invoice.payment_modes ?? {});
          const real = entries.find(([id]) => id !== '0' && id !== '');
          return real ? Number(real[0]) : 0;
        })();

        await consultationsApi.invoice.save({
          appointment_id: consultancyId,
          price: total,
          amount_create: basePriceNum,
          tax_create: taxAmount,
          cash: total,
          settle: total,
          payment_mode_id: paymentModeId,
          tax_treatment_type_id: invoice.service?.tax_treatment_type_id ?? null,
        });
        setArrivedNow(true);
        toast.success('Invoice saved successfully.');
        // Refresh the datatable and AWAIT it before the print window
        // grabs the thread — otherwise the row's status stays stale
        // until a manual reload (see the handler-level note above).
        await qc.invalidateQueries({ queryKey: ['consultations', 'list'] });
        // Secondary refreshes — fire and forget; these back open drawers
        // and cross-entity surfaces, not the datatable the user is on.
        qc.invalidateQueries({ queryKey: ['consultations', 'detail', consultancyId] });
        qc.invalidateQueries({ queryKey: ['consultations', 'activities', consultancyId] });
        qc.invalidateQueries({ queryKey: ['consultations', 'invoice', consultancyId] });
        qc.invalidateQueries({ queryKey: ['calendar', 'scheduled-consultations'], refetchType: 'all' });
        qc.invalidateQueries({ queryKey: ['leads'] });
      }
      // Hand the (already-open) tab to the SPA's printable page. `?auto=1`
      // makes it fire window.print() once data + logo settle, then close
      // on afterprint. BASE_URL handles the prod `/` basename. Re-prints
      // open the tab here since they skipped the blank-tab pre-open.
      if (popup) {
        popup.location.href = printUrl;
      } else {
        popup = window.open(printUrl, '_blank', 'noopener');
      }
      if (!popup) {
        toast.error('Popup blocked. Allow popups for this site to print.');
      }
    } catch (e) {
      // Tear down the blank tab we pre-opened so a failed save doesn't
      // leave an orphaned about:blank window behind.
      popup?.close();
      const msg = e instanceof ApiError ? e.message : 'Could not save consultation invoice.';
      toast.error(msg);
    } finally {
      setPrintingInvoice(false);
    }
  };

  const handlePrintForm = () => {
    if (!consultancyId) return;
    // Same pattern as Print Invoice: open the SPA's printable route in a
    // new tab and let `?auto=1` fire window.print() once the data + logo
    // settle, then close on `afterprint`. Keeps the form and invoice
    // prints rendered by React (not raw HTML strings) so they share the
    // same logo, header strip, and styling source-of-truth.
    const popup = window.open(
      `${import.meta.env.BASE_URL}consultations/${consultancyId}/form/print?auto=1`,
      '_blank',
      'noopener',
    );
    if (!popup) {
      toast.error('Popup blocked. Allow popups for this site to print.');
    }
  };

  const headerTitle = invoice?.patient?.name
    ? `${invoice.patient.name}${invoice.doctor?.name ? ` — Consultation with ${doctorDisplay(invoice.doctor.name)}` : ''}`
    : 'Consultation invoice';

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !printingInvoice && onOpenChange(false)}>
      <DialogContent className="max-w-3xl p-0 overflow-hidden">
        <header className="flex items-start justify-between gap-3 border-b border-hairline px-5 py-3">
          <DialogTitle className="text-[15px] font-semibold leading-snug">
            {invoice?.patient?.name ?? 'Consultation invoice'}
            {invoice?.doctor?.name && (
              <>
                <span className="text-fg-muted"> — Consultation with </span>
                <span className="text-accent-cyan-hover">{doctorDisplay(invoice.doctor.name)}</span>
              </>
            )}
          </DialogTitle>
          <span className="sr-only">{headerTitle}</span>
        </header>

        <div className="max-h-[75vh] overflow-y-auto px-5 py-4 space-y-4">
          {invoiceQuery.isLoading && (
            <div className="flex items-center gap-2 text-[13px] text-fg-muted">
              <Loader2 className="size-4 animate-spin" /> Loading invoice…
            </div>
          )}

          {errorMsg && (
            <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger ring-1 ring-inset ring-danger/20">
              {errorMsg}
            </div>
          )}

          {invoice && (
            <>
              <Branding invoice={invoice} />
              <DateBlock invoice={invoice} />

              {alreadyInvoiced && (
                <div className="flex items-start gap-3 rounded-lg bg-success/10 px-3 py-3 text-[13px] text-success ring-1 ring-inset ring-success/20">
                  <CheckCircle2 className="mt-0.5 size-4" />
                  <div>
                    <div className="font-medium">Invoice already generated</div>
                    <p className="mt-0.5 text-success/80">
                      Reprint the invoice or print the consultation form below.
                    </p>
                  </div>
                </div>
              )}

              <PriceSummary basePrice={basePrice} tax={tax} total={total} />

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <Button
                  variant="secondary"
                  size="md"
                  onClick={handlePrintForm}
                  disabled={!isArrived || printingInvoice}
                  title={!isArrived ? 'Click "Print Invoice" first to mark the consultation as arrived.' : undefined}
                >
                  <FileText className="size-4" />
                  Print consultation form
                </Button>
                <Button
                  variant="accent"
                  size="md"
                  onClick={handlePrintInvoice}
                  // Permission gating happens at the row-icon level
                  // (parent only renders the trigger if the user holds
                  // `consultations.invoice.create`), so the button only
                  // needs to guard the transient printing state here.
                  disabled={printingInvoice}
                  title={alreadyInvoiced ? 'Reprint the saved invoice.' : undefined}
                >
                  {printingInvoice ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Printer className="size-4" />
                  )}
                  {alreadyInvoiced ? 'Print Invoice (Reprint)' : 'Print Invoice'}
                </Button>
              </div>

              {alreadyInvoiced && (
                <p className="pt-1 text-center text-[12px] text-fg-muted">
                  This consultation is already invoiced — Print Invoice reprints the saved invoice.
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

function Branding({ invoice }: { invoice: ConsultancyInvoice }) {
  const loc = invoice.location_info;
  const acct = invoice.account;
  return (
    <div className="flex items-start justify-between gap-4 rounded-lg bg-surface/40 px-4 py-3 ring-1 ring-inset ring-hairline">
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-bold tracking-wider text-fg uppercase">
          {acct?.name ?? 'Cutera Aesthetics'}
        </div>
        {loc?.address && (
          <div className="mt-1 text-[12px] text-fg-muted">{loc.address}.</div>
        )}
        <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[11.5px] text-fg-subtle nums-tabular">
          {loc?.fdo_phone && <span>Phone. {loc.fdo_phone}</span>}
          {acct?.email && <span>| Email. {acct.email}</span>}
          <span>| www.cuteraesthetics.com</span>
          {loc?.ntn && <span>| NTN. {loc.ntn}</span>}
          {loc?.stn && <span>| STN. {loc.stn}</span>}
        </div>
      </div>
      <div className="shrink-0 rounded-md bg-fg px-3 py-1.5 text-[13px] font-semibold tracking-[0.2em] text-elevated">
        INVOICE
      </div>
    </div>
  );
}

function DateBlock({ invoice }: { invoice: ConsultancyInvoice }) {
  return (
    <div className="text-[12.5px] text-fg-muted nums-tabular">
      <div>{formatNow()}</div>
      {invoice.patient && (
        <div>
          {invoice.patient.name}, <span className="font-semibold text-fg">C-{invoice.patient.id}</span>
        </div>
      )}
    </div>
  );
}

function PriceSummary({
  basePrice,
  tax,
  total,
}: {
  basePrice: number;
  tax: number;
  total: number;
}) {
  return (
    <div className="space-y-3 rounded-lg bg-surface/30 p-3 ring-1 ring-inset ring-hairline">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Tile label="Base price" value={`Rs. ${fmt(basePrice)}`} />
        <Tile label="Tax" value={tax ? `${fmt(tax)}%` : '—'} />
        <Tile label="Total (incl. tax)" value={`Rs. ${fmt(total)}`} tone="success" />
      </div>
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
      <div className="text-[10.5px] font-medium uppercase tracking-wide opacity-70">{label}</div>
      <div className="text-[14px] font-semibold nums-tabular">{value}</div>
    </div>
  );
}

