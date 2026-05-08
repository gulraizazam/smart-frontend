import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, FileText, Loader2, Printer, Receipt } from 'lucide-react';
import { ApiError } from '@/lib/api';
import {
  consultationsApi,
  type ConsultancyInvoice,
} from '@/lib/consultations-api';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHero } from '@/components/ui/dialog';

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

  // First-print saves the invoice (write-side) and needs `appointments_manage`.
  // A re-print (alreadyInvoiced) only opens the print page (read-side) and is
  // allowed for users with `appointments_view`.
  const { has } = usePermissions();
  const canSaveInvoice = has('appointments_manage');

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
        // Refresh caches so the new invoice + Arrived state land in the
        // datatable / open drawers immediately.
        qc.invalidateQueries({ queryKey: ['consultations'] });
        qc.invalidateQueries({ queryKey: ['consultations', 'detail', consultancyId] });
        qc.invalidateQueries({ queryKey: ['consultations', 'activities', consultancyId] });
        qc.invalidateQueries({ queryKey: ['consultancy', 'invoice', consultancyId] });
        qc.invalidateQueries({ queryKey: ['leads'] });
      }
      // Open the SPA's printable page in a new tab — same pattern the
      // plans module uses (see plan-print.tsx). `?auto=1` makes the new
      // tab fire window.print() once data + logo settle, then close on
      // afterprint. BASE_URL handles the prod `/admin-v2/` basename.
      const popup = window.open(
        `${import.meta.env.BASE_URL}consultations/${consultancyId}/invoice/print?auto=1`,
        '_blank',
        'noopener',
      );
      if (!popup) {
        toast.error('Popup blocked. Allow popups for this site to print.');
      }
    } catch (e) {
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

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !printingInvoice && onOpenChange(false)}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <DialogHero
          icon={Receipt}
          title="Consultancy invoice"
          description={invoice?.service?.name ?? 'Generate the consultancy invoice'}
        />

        <div className="space-y-4 px-5 py-4">
          {invoiceQuery.isLoading && (
            <div className="flex items-center gap-2 text-[13px] text-fg-muted">
              <Loader2 className="size-4 animate-spin" /> Loading…
            </div>
          )}

          {errorMsg && (
            <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger ring-1 ring-inset ring-danger/20">
              {errorMsg}
            </div>
          )}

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

          {invoice && (
            <SummaryGrid invoice={invoice} basePrice={basePrice} tax={tax} total={total} />
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={printingInvoice}>
            Close
          </Button>
          {invoice && (
            <>
              <Button
                variant="secondary"
                size="sm"
                onClick={handlePrintForm}
                disabled={!isArrived || printingInvoice}
                title={!isArrived ? 'Click "Print Invoice" first to mark the consultation as arrived.' : undefined}
              >
                <FileText className="size-3.5" />
                Print consultation form
              </Button>
              <Button
                size="sm"
                onClick={handlePrintInvoice}
                // Re-prints (alreadyInvoiced) just open the print page —
                // safe for read-only users. First-print writes the
                // invoice + flips the appointment to Arrived, so it
                // requires the manage permission.
                disabled={printingInvoice || (!alreadyInvoiced && !canSaveInvoice)}
                title={
                  !alreadyInvoiced && !canSaveInvoice
                    ? "You don't have permission to generate this invoice."
                    : undefined
                }
              >
                {printingInvoice ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Printer className="size-3.5" />
                )}
                Print invoice
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SummaryGrid({
  invoice,
  basePrice,
  tax,
  total,
}: {
  invoice: ConsultancyInvoice;
  basePrice: number;
  tax: number;
  total: number;
}) {
  return (
    <div className="rounded-lg ring-1 ring-inset ring-hairline overflow-hidden">
      <div className="grid grid-cols-2 gap-x-4 gap-y-2 px-3 py-3 text-[12.5px]">
        <Field label="Patient" value={invoice.patient?.name ?? '—'} />
        <Field label="Doctor" value={invoice.doctor?.name ?? '—'} />
        <Field label="Service" value={invoice.service?.name ?? '—'} />
        <Field label="Centre" value={invoice.location_info?.name ?? '—'} />
        <Field label="Base price" value={`Rs. ${fmt(basePrice)}`} />
        <Field label="Tax" value={tax ? `${fmt(tax)}%` : '—'} />
        <Field label="Total (incl. tax)" value={`Rs. ${fmt(total)}`} accent />
      </div>
    </div>
  );
}

function Field({ label, value, accent }: { label: string; value: React.ReactNode; accent?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="text-[10.5px] font-medium uppercase tracking-wide text-fg-subtle">{label}</div>
      <div className={accent ? 'text-fg font-semibold nums-tabular' : 'text-fg-muted nums-tabular'}>{value}</div>
    </div>
  );
}

