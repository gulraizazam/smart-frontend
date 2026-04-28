import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Printer } from 'lucide-react';
import { ApiError } from '@/lib/api';
import {
  consultationsApi,
  type CalculateInvoiceResult,
  type ConsultancyInvoice,
  type InvoiceDiscount,
} from '@/lib/consultations-api';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { DialogTitle } from '@radix-ui/react-dialog';

/**
 * Consultancy invoice dialog — preview-style, matching the legacy
 * `consultancyinvoice/fields.blade.php` modal.
 *
 * Flow (mirrors `public/assets/js/pages/appointment/invoice.js`
 * `#savepackageinformation` + `#savepackageinformation_form`):
 *
 *   1. Open → GET /api/consultancy/invoice/{id} loads the line item, tax
 *      treatment, discounts, payment modes, and account/centre branding.
 *   2. Operator optionally picks a discount (and, for the special
 *      "custom" discount, a Fixed/% value); each change re-runs
 *      /calculate or /calculate-custom so the preview line reflects the
 *      live numbers.
 *   3. "Print Invoice" → POST /api/consultancy/invoice (which also flips
 *      the appointment to "Arrived" via the existing service hook),
 *      `window.open` the legacy print URL in a new tab, then enables
 *      "Print Consultation Form".
 *   4. "Print Consultation Form" → opens the consultation-form print URL
 *      in a new tab, closes the modal.
 *
 * Print URLs use the legacy Laravel routes (relative paths so the Vite
 * dev proxy and the same-origin prod deploy both work):
 *   /admin/invoices/pdf/{invoice_id}/print/1   ← invoice
 *   /admin/invoices/pdf/{invoice_id}            ← consultation form
 *
 * "Already invoiced" branch: the backend response includes the existing
 * `invoice_id`; we render a slim header + both reprint buttons enabled
 * so operators can re-issue without round-tripping again.
 */

interface Props {
  consultancyId: number | null;
  onOpenChange: (open: boolean) => void;
}

type DiscountType = 'Fixed' | 'Percentage';

type CalcState = {
  /** Net (post-discount, pre-tax) line price. */
  amount: number;
  /** Tax rate applied (informational, %). */
  taxRate: number;
  /** Tax-inclusive total — what the patient owes. */
  total: number;
  /** Discount amount actually applied (for the table's "Discount Price" cell). */
  discountAmount: number;
};

function num(v: unknown, fallback = 0): number {
  if (v === null || v === undefined || v === '') return fallback;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function fmt(v: number, fractionDigits = 0): string {
  return v.toLocaleString(undefined, { maximumFractionDigits: fractionDigits });
}

function discountList(invoice: ConsultancyInvoice | undefined): InvoiceDiscount[] {
  const raw = invoice?.discounts;
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === 'object') {
    return Object.entries(raw as Record<string, unknown>)
      .map(([id, name]) => ({ id: Number(id), name: String(name ?? '') }))
      .filter((x) => x.id && x.name);
  }
  return [];
}

function paymentModeEntries(map: Record<string, string> | null | undefined): Array<[string, string]> {
  if (!map) return [];
  return Object.entries(map);
}

function printInvoiceUrl(id: number): string {
  return `/admin/invoices/pdf/${id}/print/1`;
}

function printFormUrl(id: number): string {
  return `/admin/invoices/pdf/${id}`;
}

/** "April 27, 2026, 11:10 am" — matches the legacy Carbon format. */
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

export function ConsultationInvoiceDialog({ consultancyId, onOpenChange }: Props) {
  const open = consultancyId !== null;
  const qc = useQueryClient();

  const invoiceQuery = useQuery({
    queryKey: ['consultations', 'invoice', consultancyId],
    queryFn: () => consultationsApi.invoice.show(consultancyId!),
    enabled: open,
    staleTime: 0,
  });

  const invoice = invoiceQuery.data;
  const alreadyPaid = invoice?.invoice_status === true;

  /* ───────── Form state ───────── */

  const basePrice = useMemo(() => num(invoice?.price_tax), [invoice?.price_tax]);
  const taxTreatmentTypeId = invoice?.service?.tax_treatment_type_id ?? null;
  const locationId = invoice?.location_info?.id ?? null;

  const [discountId, setDiscountId] = useState<string>('');
  const [discountType, setDiscountType] = useState<DiscountType>('Percentage');
  const [discountValue, setDiscountValue] = useState<string>('');
  const [paymentModeId, setPaymentModeId] = useState<string>('');

  const [calc, setCalc] = useState<CalcState>({ amount: 0, taxRate: 0, total: 0, discountAmount: 0 });

  /** Set after a successful save → toggles "Print Consultation Form" on
   * and disables "Print Invoice" so the operator can't double-charge. */
  const [savedInvoiceId, setSavedInvoiceId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  /* Reset transient state whenever the dialog opens for a new id, or a
   * fresh invoice payload arrives. */
  useEffect(() => {
    if (!invoice) return;
    if (alreadyPaid) {
      setSavedInvoiceId(invoice.invoice_id ?? null);
      return;
    }
    setSavedInvoiceId(null);
    setCalc({
      amount: num(invoice.price),
      taxRate: num(invoice.tax),
      total: num(invoice.tax_amt),
      discountAmount: 0,
    });
    setDiscountId('');
    setDiscountType('Percentage');
    setDiscountValue('');
    const firstReal = paymentModeEntries(invoice.payment_modes).find(([k]) => k !== '0');
    setPaymentModeId(firstReal?.[0] ?? '');
  }, [invoice, alreadyPaid]);

  /* ───────── Discount calculation (race-guarded) ───────── */
  const calcSeq = useRef(0);

  const selectedDiscount: InvoiceDiscount | null = useMemo(() => {
    const id = Number(discountId);
    if (!id) return null;
    return discountList(invoice).find((d) => d.id === id) ?? null;
  }, [discountId, invoice]);

  const isCustomDiscount = selectedDiscount?.slug === 'custom' || selectedDiscount?.is_custom === true;

  useEffect(() => {
    if (!invoice || alreadyPaid || !locationId || basePrice <= 0) return;

    const mySeq = ++calcSeq.current;
    const exclusive = (taxTreatmentTypeId === 2 ? '1' : '0') as '1' | '0';

    const apply = (r: CalculateInvoiceResult, fallbackDiscountAmount = 0) => {
      if (mySeq !== calcSeq.current) return;
      const net = num(r.price ?? basePrice);
      setCalc({
        amount: net,
        taxRate: num(r.tax),
        total: num(r.tax_amt ?? basePrice),
        discountAmount: num(r.discount_price ?? fallbackDiscountAmount),
      });
    };

    if (isCustomDiscount) {
      const value = num(discountValue);
      if (!selectedDiscount || value <= 0) {
        consultationsApi.invoice
          .calculate({
            appointment_id: consultancyId!,
            location_id: locationId,
            price_for_calculation: basePrice,
            discount_id: null,
            tax_treatment_type_id: taxTreatmentTypeId ?? undefined,
            is_exclusive_consultancy: exclusive,
          })
          .then((r) => apply(r, 0))
          .catch(() => {/* keep previous calc */});
        return;
      }
      consultationsApi.invoice
        .calculateCustom({
          location_id: locationId,
          discount_id: selectedDiscount.id,
          price: basePrice,
          discount_value: value,
          discount_type: discountType,
          tax_treatment_type_id: taxTreatmentTypeId ?? undefined,
          is_exclusive_consultancy: exclusive,
        })
        .then((r) => {
          if (r.status === false) {
            toast.error('Discount exceeds the maximum allowed for this rule.');
            return;
          }
          apply(r, value);
        })
        .catch(() => {/* keep previous calc */});
    } else {
      consultationsApi.invoice
        .calculate({
          appointment_id: consultancyId!,
          location_id: locationId,
          price_for_calculation: basePrice,
          discount_id: selectedDiscount?.id ?? null,
          tax_treatment_type_id: taxTreatmentTypeId ?? undefined,
          is_exclusive_consultancy: exclusive,
        })
        .then((r) => apply(r, num(selectedDiscount?.amount)))
        .catch(() => {/* keep previous calc */});
    }
  }, [
    invoice,
    alreadyPaid,
    locationId,
    basePrice,
    selectedDiscount,
    isCustomDiscount,
    discountType,
    discountValue,
    taxTreatmentTypeId,
    consultancyId,
  ]);

  /* ───────── Save + print ───────── */

  const handlePrintInvoice = async () => {
    if (!invoice || !consultancyId || saving) return;

    if (basePrice > 0 && !paymentModeId) {
      toast.error('Kindly define payment mode.');
      return;
    }

    setSaving(true);
    try {
      const tax = Math.max(0, calc.total - calc.amount);
      const result = await consultationsApi.invoice.save({
        appointment_id: consultancyId,
        price: calc.total,
        amount_create: calc.amount,
        tax_create: tax,
        cash: basePrice > 0 ? calc.total : 0,
        settle: 0,
        payment_mode_id: paymentModeId || 0,
        discount_id: selectedDiscount?.id ?? null,
        discount_type: selectedDiscount && isCustomDiscount
          ? discountType
          : (selectedDiscount?.type as DiscountType | undefined) ?? null,
        discount_value: isCustomDiscount
          ? num(discountValue)
          : selectedDiscount?.amount !== undefined
            ? num(selectedDiscount.amount)
            : null,
        tax_treatment_type_id: taxTreatmentTypeId ?? null,
        is_exclusive: taxTreatmentTypeId === 2 ? 1 : 0,
      });

      const newId = result.invoice_id;
      setSavedInvoiceId(newId);
      toast.success('Invoice successfully created.');

      // Refresh the consultations list — saving an invoice flips the
      // appointment to Arrived in the same DB transaction.
      qc.invalidateQueries({ queryKey: ['consultations'] });
      qc.invalidateQueries({ queryKey: ['calendar', 'scheduled'] });

      // Open the print preview in a new tab. Slight delay matches the
      // legacy 100ms setTimeout — gives the UI a tick to settle so the
      // popup blocker treats the open as user-triggered.
      window.setTimeout(() => {
        window.open(printInvoiceUrl(newId), '_blank', 'noopener');
      }, 100);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : (err as Error).message;
      toast.error(msg || 'Could not create invoice.');
    } finally {
      setSaving(false);
    }
  };

  const handlePrintConsultationForm = () => {
    if (!savedInvoiceId) return;
    window.open(printFormUrl(savedInvoiceId), '_blank', 'noopener');
    onOpenChange(false);
  };

  /* ───────── Render ───────── */

  const errorMsg =
    invoiceQuery.error instanceof ApiError
      ? invoiceQuery.error.message
      : invoiceQuery.error
        ? (invoiceQuery.error as Error).message
        : null;

  const discounts = discountList(invoice);
  const paymentModes = paymentModeEntries(invoice?.payment_modes);
  const taxPercent = num(invoice?.location_info?.tax_percentage);
  const headerTitle = invoice?.patient?.name
    ? `${invoice.patient.name}${invoice.doctor?.name ? ` — Consultation with Dr. ${invoice.doctor.name}` : ''}`
    : 'Consultancy invoice';

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !saving && onOpenChange(false)}>
      <DialogContent className="max-w-3xl p-0 overflow-hidden">
        <header className="flex items-start justify-between gap-3 border-b border-hairline px-5 py-3">
          <DialogTitle className="text-[15px] font-semibold leading-snug">
            {invoice?.patient?.name ?? 'Consultancy invoice'}
            {invoice?.doctor?.name && (
              <>
                <span className="text-fg-muted"> — Consultation with </span>
                <span className="text-accent-cyan-hover">Dr. {invoice.doctor.name}</span>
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
              <LineTable invoice={invoice} basePrice={basePrice} calc={calc} taxPercent={taxPercent} />

              {!alreadyPaid && basePrice > 0 && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block text-[12px] font-medium text-fg-muted">
                    Consultation Fee
                    <input
                      type="number"
                      readOnly
                      value={basePrice}
                      className="mt-1 h-9 w-full rounded-lg bg-surface/60 px-3 text-[13px] text-fg ring-1 ring-inset ring-hairline nums-tabular"
                    />
                  </label>
                  <label className="block text-[12px] font-medium text-fg-muted">
                    Payment Mode <span className="text-danger">*</span>
                    <Select
                      value={paymentModeId}
                      onChange={(e) => setPaymentModeId(e.target.value)}
                      className="mt-1"
                      disabled={saving || savedInvoiceId !== null}
                    >
                      {paymentModes.map(([id, name]) => (
                        <option key={id} value={id}>{name}</option>
                      ))}
                    </Select>
                  </label>
                </div>
              )}

              {!alreadyPaid && discounts.length > 0 && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block text-[12px] font-medium text-fg-muted">
                    Discount
                    <Select
                      value={discountId}
                      onChange={(e) => setDiscountId(e.target.value)}
                      className="mt-1"
                      disabled={saving || savedInvoiceId !== null}
                    >
                      <option value="">Select Discount</option>
                      {discounts.map((d) => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </Select>
                  </label>

                  {isCustomDiscount && (
                    <div className="grid grid-cols-[120px_1fr] gap-2">
                      <label className="block text-[12px] font-medium text-fg-muted">
                        Type
                        <Select
                          value={discountType}
                          onChange={(e) => setDiscountType(e.target.value as DiscountType)}
                          className="mt-1"
                          disabled={saving || savedInvoiceId !== null}
                        >
                          <option value="Percentage">Percentage</option>
                          <option value="Fixed">Fixed</option>
                        </Select>
                      </label>
                      <label className="block text-[12px] font-medium text-fg-muted">
                        Value
                        <input
                          type="number"
                          min="0"
                          inputMode="decimal"
                          value={discountValue}
                          onChange={(e) => setDiscountValue(e.target.value)}
                          disabled={saving || savedInvoiceId !== null}
                          className="mt-1 h-9 w-full rounded-lg bg-elevated px-3 text-[13px] text-fg ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                        />
                      </label>
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <Button
                  variant="accent"
                  size="md"
                  onClick={handlePrintInvoice}
                  disabled={saving || savedInvoiceId !== null}
                >
                  {saving ? <Loader2 className="size-4 animate-spin" /> : <Printer className="size-4" />}
                  Print Invoice
                </Button>
                <Button
                  size="md"
                  onClick={handlePrintConsultationForm}
                  disabled={savedInvoiceId === null}
                  className={cn(
                    savedInvoiceId === null && 'opacity-60',
                  )}
                >
                  <Printer className="size-4" />
                  Print Consultation Form
                </Button>
              </div>

              {alreadyPaid && (
                <p className="pt-1 text-center text-[12px] text-fg-muted">
                  This consultancy is already invoiced — both buttons reprint the saved invoice.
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

function LineTable({
  invoice,
  basePrice,
  calc,
  taxPercent,
}: {
  invoice: ConsultancyInvoice;
  basePrice: number;
  calc: CalcState;
  taxPercent: number;
}) {
  const serviceName = invoice.service?.name ?? 'N/A';
  const subtotal = calc.amount > 0 ? calc.amount : basePrice;
  const tax = Math.max(0, calc.total - calc.amount);
  const total = calc.total > 0 ? calc.total : basePrice;
  return (
    <div className="overflow-x-auto rounded-lg ring-1 ring-inset ring-hairline">
      <table className="min-w-full text-[12.5px]">
        <thead className="bg-surface/60 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
          <tr>
            <th className="px-3 py-2 text-left">#</th>
            <th className="px-3 py-2 text-left">Consultancy\Service</th>
            <th className="px-3 py-2 text-right">Service Price</th>
            <th className="px-3 py-2 text-left">Discount Name</th>
            <th className="px-3 py-2 text-right">Discount Price</th>
            <th className="px-3 py-2 text-right">Subtotal</th>
            <th className="px-3 py-2 text-right">Tax %</th>
            <th className="px-3 py-2 text-right">Tax</th>
            <th className="px-3 py-2 text-right">Total</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-t border-hairline">
            <td className="px-3 py-2 text-fg-muted">1</td>
            <td className="px-3 py-2 text-fg">{serviceName}</td>
            <td className="px-3 py-2 text-right nums-tabular">{fmt(basePrice)}</td>
            <td className="px-3 py-2 text-fg-muted">—</td>
            <td className="px-3 py-2 text-right nums-tabular">{fmt(calc.discountAmount)}</td>
            <td className="px-3 py-2 text-right nums-tabular">{fmt(subtotal)}</td>
            <td className="px-3 py-2 text-right nums-tabular">{fmt(taxPercent, 2)}</td>
            <td className="px-3 py-2 text-right nums-tabular">{fmt(tax)}</td>
            <td className="px-3 py-2 text-right font-semibold nums-tabular">{fmt(total)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
