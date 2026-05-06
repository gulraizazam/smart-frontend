import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, FileText, Loader2, Printer, Receipt } from 'lucide-react';
import { ApiError } from '@/lib/api';
import {
  consultationsApi,
  type ConsultancyInvoice,
} from '@/lib/consultations-api';
import { useAllAppointmentStatuses } from '@/lib/lookups';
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

  const statusesQuery = useAllAppointmentStatuses({ enabled: open });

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

  const arrivedStatusId = useMemo(() => {
    const list = statusesQuery.data ?? [];
    return list.find((s) => s.is_arrived === true)?.id ?? null;
  }, [statusesQuery.data]);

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
    setPrintingInvoice(true);
    try {
      // Flip status to Arrived first — only if we haven't already.
      // The legacy save-invoice path triggers the same flip server-side,
      // so callers reopening an already-paid invoice skip this step.
      if (!isArrived) {
        if (!arrivedStatusId) {
          toast.error('Could not resolve the Arrived status. Please try again.');
          return;
        }
        await consultationsApi.updateStatus(consultancyId, {
          appointment_status_id: arrivedStatusId,
        });
        setArrivedNow(true);
        // Refresh list/detail caches so the Arrived state lands in the
        // datatable and any open drawer immediately.
        qc.invalidateQueries({ queryKey: ['consultations'] });
        qc.invalidateQueries({ queryKey: ['leads'] });
      }
      printInvoice(invoice);
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : 'Could not update consultation status.';
      toast.error(msg);
    } finally {
      setPrintingInvoice(false);
    }
  };

  const handlePrintForm = () => {
    if (!invoice) return;
    printConsultationForm(invoice);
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
                disabled={printingInvoice || statusesQuery.isLoading}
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

/* ───────── Print helpers ─────────
 *
 * Both helpers open a fresh window, write a self-contained HTML
 * document, and trigger `window.print()`. The popup closes itself
 * after the user closes the print preview (or cancels). Inline CSS
 * keeps the dependency surface zero — no print library, no Blade.
 */

function escapeHtml(s: string | null | undefined): string {
  if (s == null) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function openPrintWindow(title: string, body: string, css: string) {
  const win = window.open('', '_blank', 'width=900,height=1000');
  if (!win) {
    toast.error('Popup blocked. Allow popups for this site to print.');
    return;
  }
  win.document.open();
  win.document.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(title)}</title>
    <style>${css}</style>
  </head>
  <body>
    <div class="doc">${body}</div>
    <script>
      window.addEventListener('load', function () {
        window.focus();
        setTimeout(function () { window.print(); }, 50);
      });
      window.addEventListener('afterprint', function () { window.close(); });
    </script>
  </body>
</html>`);
  win.document.close();
}

/* Invoice CSS — original spacing, kept comfortable. Don't compress this
 * stylesheet to fit a single page; the invoice print is already happy
 * the way it is. The compact layout lives in `FORM_CSS` below. */
const INVOICE_CSS = `
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: arial, sans-serif; color: #111; margin: 0; padding: 0; font-size: 12px; line-height: 1.45; }
  .doc { max-width: 760px; margin: 0 auto; padding: 0 4px; }
  table { width: 100%; border-collapse: collapse; }
  td, th { padding: 8px 10px; font-size: 12px; vertical-align: top; }
  .brand-row td { padding: 0 0 6px 0; vertical-align: top; }
  .brand { font-size: 22px; font-weight: 700; letter-spacing: 1px; color: #1d1d1b; }
  .brand-sub { font-size: 11px; color: #555; margin-top: 2px; }
  .badge { display: inline-block; background: #1d1d1b; color: #fff; padding: 6px 22px; font-size: 16px; letter-spacing: 4px; text-transform: uppercase; }
  .meta-row td { padding: 4px 0; font-size: 13px; }
  .meta-row strong { font-weight: 700; font-size: 13px; }
  .lines-table { border: 1px solid #ddd; margin-top: 14px; }
  .lines-table th { background: #f5f5f5; border: 1px solid #ddd; font-weight: 700; font-size: 11px; }
  .lines-table td { border: 1px solid #ddd; }
  .right { text-align: right; }
  .totals { margin-top: 8px; }
  .totals td { padding: 4px 10px; }
  .totals .label { color: #555; text-align: right; }
  .totals .grand td { border-top: 2px solid #111; font-weight: 700; font-size: 14px; padding-top: 8px; }
  .footer { margin-top: 36px; }
  .footer .row { display: flex; justify-content: space-between; align-items: flex-end; gap: 24px; }
  .footer .sign { font-weight: 700; font-size: 12.5px; }
  .footer .sign .line { display: inline-block; min-width: 220px; border-bottom: 1px solid #444; margin-left: 6px; }
  .footer .right-col { text-align: right; font-size: 11.5px; color: #333; }
`;

/* Form CSS — compressed to keep the consultation form on a single A4
 * page (smaller margins, tighter padding, smaller fonts, lower row
 * heights). Intentionally separate from INVOICE_CSS so the invoice
 * print can stay roomy without dragging the form to two pages. */
const FORM_CSS = `
  @page { size: A4; margin: 8mm 10mm; }
  * { box-sizing: border-box; }
  html, body { height: auto; }
  body { font-family: arial, sans-serif; color: #111; margin: 0; padding: 0; font-size: 11px; line-height: 1.3; }
  .doc { max-width: 760px; margin: 0 auto; padding: 0 2px; }
  table { width: 100%; border-collapse: collapse; }
  td, th { padding: 4px 6px; font-size: 11px; vertical-align: top; }
  .brand-row td { padding: 0 0 4px 0; vertical-align: top; }
  .brand { font-size: 18px; font-weight: 700; letter-spacing: 1px; color: #1d1d1b; }
  .brand-sub { font-size: 10px; color: #555; margin-top: 1px; }
  .badge { display: inline-block; background: #1d1d1b; color: #fff; padding: 4px 18px; font-size: 13px; letter-spacing: 3px; text-transform: uppercase; }
  .meta-row td { padding: 1px 0; font-size: 11.5px; }
  .meta-row strong { font-weight: 700; font-size: 11.5px; }
  .info { margin-top: 6px; }
  .info td { padding: 2px 0; font-size: 11px; }
  .info .label { font-weight: 700; min-width: 78px; display: inline-block; }
  .blank-line { display: inline-block; min-width: 110px; border-bottom: 1px solid #999; }
  .lines-table { border: 1px solid #ddd; margin-top: 8px; }
  .lines-table th { background: #f5f5f5; border: 1px solid #ddd; font-weight: 700; font-size: 10.5px; padding: 4px 6px; }
  .lines-table td { border: 1px solid #ddd; padding: 4px 6px; }
  .right { text-align: right; }
  .section-title { background: #f5f5f5; padding: 4px 8px; text-align: center; font-weight: 700; font-size: 11px; margin-top: 4px; border: 1px solid #e2e2e2; }
  .checklist { margin-top: 0; border: 1px solid #ddd; border-top: 0; }
  .checklist td { border: 1px solid #f0f0f0; padding: 2px 6px; font-size: 10.5px; }
  .checkbox { display: inline-block; width: 10px; height: 10px; border: 1px solid #444; margin-right: 5px; vertical-align: middle; }
  .free-text td { border: 1px solid #ddd; height: 30px; padding: 2px 6px; }
  .recommend { border: 1px solid #ddd; margin-top: 0; }
  .recommend th { background: #f5f5f5; border: 1px solid #ddd; font-weight: 700; font-size: 10.5px; padding: 4px 6px; }
  .recommend td { border: 1px solid #ddd; height: 28px; padding: 2px 6px; }
  .footer { margin-top: 6px; }
  .footer .row { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; }
  .footer .sign { font-weight: 700; font-size: 11.5px; }
  .footer .sign .line { display: inline-block; min-width: 200px; border-bottom: 1px solid #444; margin-left: 6px; }
  .footer .right-col { text-align: right; font-size: 10.5px; color: #333; }
`;

function buildBrandHeader(invoice: ConsultancyInvoice, badgeText: string): string {
  const loc = invoice.location_info;
  const account = invoice.account?.name ?? 'Cutera Aesthetics';
  const accountEmail = invoice.account?.email ?? '';
  const captionParts: string[] = [];
  if (loc?.fdo_phone) captionParts.push(`Phone. ${escapeHtml(loc.fdo_phone)}`);
  if (accountEmail) captionParts.push(`Email. ${escapeHtml(accountEmail)}`);
  captionParts.push('www.cuteraesthetics.com');
  if (loc?.ntn) captionParts.push(`NTN. ${escapeHtml(String(loc.ntn))}`);
  if (loc?.stn) captionParts.push(`STN. ${escapeHtml(String(loc.stn))}`);

  return `
    <table class="brand-row">
      <tr>
        <td>
          <div class="brand">${escapeHtml(account)}</div>
          ${loc?.address ? `<div class="brand-sub">${escapeHtml(loc.address)}.</div>` : ''}
          <div class="brand-sub">${captionParts.join(' &nbsp;|&nbsp; ')}</div>
        </td>
        <td style="text-align:right; width:140px;">
          <div class="badge">${escapeHtml(badgeText)}</div>
        </td>
      </tr>
    </table>`;
}

function printInvoice(invoice: ConsultancyInvoice) {
  const basePrice = num(invoice.price_tax);
  const taxRate = num(invoice.tax);
  const total = num(invoice.tax_amt) || basePrice;
  const taxAmt = Math.max(0, total - basePrice);
  const subtotal = Math.max(0, total - taxAmt);

  const today = new Date();
  const dateLine = today.toLocaleDateString(undefined, {
    month: 'long', day: 'numeric', year: 'numeric',
  });
  const timeLine = today.toLocaleTimeString(undefined, {
    hour: 'numeric', minute: '2-digit', hour12: true,
  });
  const patientName = (invoice.patient?.name ?? '').replace(/\b\w/g, (c) => c.toUpperCase());

  const body = `
    ${buildBrandHeader(invoice, 'Invoice')}

    <table class="meta-row" style="margin-top:14px;">
      <tr><td>${escapeHtml(dateLine)}, ${escapeHtml(timeLine)}</td></tr>
      <tr><td>Consultancy Invoice</td></tr>
      <tr><td><strong>${escapeHtml(patientName || '—')}</strong>${invoice.patient?.id ? `, <strong>C-${invoice.patient.id}</strong>` : ''}</td></tr>
    </table>

    <table class="lines-table">
      <thead>
        <tr>
          <th style="width:32px;">#</th>
          <th>Service</th>
          <th class="right" style="width:110px;">Price</th>
          ${taxRate ? `<th class="right" style="width:60px;">Tax %</th><th class="right" style="width:90px;">Tax</th>` : ''}
          <th class="right" style="width:110px;">Total</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>1</td>
          <td>${escapeHtml(invoice.service?.name ?? 'Consultation')}</td>
          <td class="right">${fmt(subtotal)}</td>
          ${taxRate ? `<td class="right">${fmt(taxRate)}</td><td class="right">${fmt(taxAmt)}</td>` : ''}
          <td class="right">${fmt(total)}</td>
        </tr>
      </tbody>
    </table>

    <table class="totals">
      <tr><td class="label">Subtotal</td><td class="right" style="width:120px;">Rs. ${fmt(subtotal)}</td></tr>
      ${taxRate ? `<tr><td class="label">Tax (${fmt(taxRate)}%)</td><td class="right">Rs. ${fmt(taxAmt)}</td></tr>` : ''}
      <tr class="grand"><td class="label">Grand total</td><td class="right">Rs. ${fmt(total)}</td></tr>
    </table>

    <div class="footer">
      <div class="row">
        <div class="sign">Patient signature: <span class="line"></span></div>
        <div class="sign">Doctor signature: <span class="line"></span></div>
      </div>
    </div>`;

  openPrintWindow('Consultancy Invoice', body, INVOICE_CSS);
}

function printConsultationForm(invoice: ConsultancyInvoice) {
  const today = new Date();
  const dateLine = today.toLocaleDateString(undefined, {
    month: 'long', day: 'numeric', year: 'numeric',
  });

  const subtotal = (() => {
    const total = num(invoice.tax_amt) || num(invoice.price_tax);
    const taxRate = num(invoice.tax);
    if (!taxRate) return total;
    // Approximate exclusive subtotal using inclusive total + rate.
    return total / (1 + taxRate / 100);
  })();
  const total = num(invoice.tax_amt) || num(invoice.price_tax);

  // Mirrors the legacy `InvoiceMedicalHistorypdf.blade.php` health-history
  // grid (3 columns × 9 rows). Order preserved so a printed form matches
  // forms operators have already trained on.
  const HEALTH_HISTORY: Array<[string, string, string]> = [
    ['Illness or injury within 5 years', 'History of heart disease', 'History of seizures or epilepsy'],
    ['Any surgeries done', 'Heart surgery / prosthesis / stents', 'Skin disease'],
    ['History of cardiovascular problems', 'Dental implants / bridge / Ti plates', 'High blood pressure'],
    ['Anaemia', 'History of hernia / hernia surgery', 'Hormonal disorders / hormonal therapy'],
    ['Kidney disease or dialysis', 'Psychiatric disorders / depression', 'Polycystic ovaries'],
    ['Nervous disorders', 'HIV / AIDS', 'Fibroids'],
    ['Thyroid disorders', 'Hepatitis', 'Pregnancy'],
    ['Liver disease', "Cushing's Syndrome", 'Cancer'],
    ['History of drug or alcohol use', 'Diabetes', 'Other'],
  ];
  const checklistRows = HEALTH_HISTORY.map(
    ([a, b, c]) => `
        <tr>
          <td><span class="checkbox"></span> ${escapeHtml(a)}</td>
          <td><span class="checkbox"></span> ${escapeHtml(b)}</td>
          <td><span class="checkbox"></span> ${escapeHtml(c)}</td>
        </tr>`,
  ).join('');

  const patientName = invoice.patient?.name ?? '';
  const patientId = invoice.patient?.id ? `C-${invoice.patient.id}` : '';
  const consultant = invoice.doctor?.name ?? '';
  const clinic = invoice.location_info?.name ?? '';
  const clinicPhone = invoice.location_info?.fdo_phone ?? '';

  const body = `
    ${buildBrandHeader(invoice, 'Form')}

    <table class="meta-row" style="margin-top:8px;">
      <tr><td>${escapeHtml(dateLine)}</td></tr>
      <tr><td>Consultation Form</td></tr>
    </table>

    <table class="info">
      <tr>
        <td><span class="label">Name:</span> ${escapeHtml(patientName)}</td>
        <td><span class="label">Height:</span> <span class="blank-line"></span></td>
        <td><span class="label">Consultant:</span> ${escapeHtml(consultant)}</td>
      </tr>
      <tr>
        <td><span class="label">Patient ID:</span> ${escapeHtml(patientId)}</td>
        <td><span class="label">Weight:</span> <span class="blank-line"></span></td>
        <td><span class="label">Clinic:</span> ${escapeHtml(clinic)}</td>
      </tr>
      <tr>
        <td><span class="label">Age:</span> <span class="blank-line"></span></td>
        <td><span class="label">BMI:</span> <span class="blank-line"></span></td>
        <td><span class="label">Clinic contact:</span> ${escapeHtml(clinicPhone)}</td>
      </tr>
    </table>

    <table class="lines-table" style="margin-top:8px;">
      <thead>
        <tr>
          <th style="width:32px;">#</th>
          <th>Consultancy / Service</th>
          <th class="right" style="width:120px;">Service price</th>
          <th class="right" style="width:120px;">Amount</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>1</td>
          <td>${escapeHtml(invoice.service?.name ?? '')}</td>
          <td class="right">${fmt(subtotal)}</td>
          <td class="right">${fmt(total)}</td>
        </tr>
      </tbody>
    </table>

    <div class="section-title">Health History (Please check all that apply.)</div>
    <table class="checklist">
      <tbody>${checklistRows}</tbody>
    </table>

    <div class="section-title" style="margin-top:8px;">
      Please explain any marked answer. Fully describe diagnosis, physician, treatment, medication, and so on. In addition, please list all medications that you currently take, or have recently used.
    </div>
    <table class="free-text">
      <tbody>
        <tr><td></td></tr>
        <tr><td></td></tr>
      </tbody>
    </table>

    <div class="section-title" style="margin-top:8px;">Treatment Recommended</div>
    <table class="recommend">
      <thead>
        <tr>
          <th>Treatment Advised</th>
          <th>No. of Sessions</th>
          <th>Retail Price</th>
          <th>Discount %</th>
          <th>Price Offered</th>
          <th>What is the customer willing to pay?</th>
          <th>Was Client Converted?</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td></td><td></td><td></td><td></td><td></td><td></td><td></td>
        </tr>
      </tbody>
    </table>

    <div class="footer">
      <div class="row">
        <div class="sign">Consultant Signature: <span class="line"></span></div>
        <div class="right-col">
          ${invoice.location_info?.address ? `${escapeHtml(invoice.location_info.address)}<br />` : ''}
          ${invoice.location_info?.ntn ? `<strong>NTN:</strong> ${escapeHtml(String(invoice.location_info.ntn))} ` : ''}
          ${invoice.location_info?.stn ? `<strong>STN:</strong> ${escapeHtml(String(invoice.location_info.stn))}` : ''}
        </div>
      </div>
    </div>`;

  openPrintWindow('Consultation Form', body, FORM_CSS);
}
