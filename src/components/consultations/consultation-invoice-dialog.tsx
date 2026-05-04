import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CheckCircle2,
  Loader2,
  Receipt,
  Wallet,
} from 'lucide-react';
import { ApiError } from '@/lib/api';
import {
  consultationsApi,
  type CalculateInvoiceResult,
  type ConsultancyInvoice,
  type InvoiceDiscount,
} from '@/lib/consultations-api';
import { toast } from '@/lib/toast';
import { useFormDialogMutation } from '@/lib/use-form-dialog-mutation';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Dialog, DialogContent, DialogFooter, DialogHero } from '@/components/ui/dialog';

/**
 * Consultancy invoice dialog.
 *
 * Drives a single screen that mirrors the legacy Bootstrap modal:
 *   1) GET /api/consultancy/invoice/{id}  → loads service price, tax
 *      treatment, discounts list, payment modes.
 *      If `invoice_status === true` → render the "already invoiced" state.
 *   2) Operator picks a discount → POST /calculate (or /calculate-custom
 *      for the special "custom" discount) returns net + tax + total.
 *   3) Operator enters cash → POST /calculate-final returns outstanding +
 *      settle for the live numbers strip.
 *   4) Save → POST /api/consultancy/invoice with the full computed bundle;
 *      cache invalidations refresh the list and detail dialog so the
 *      "Arrived" status flip surfaces immediately.
 *
 * The dialog deliberately keeps "settle from balance" at zero — package
 * advance balances are out of scope here, and the SaveInvoice request
 * accepts settle=0 cleanly. Add a balance picker if/when packages land.
 */

interface Props {
  consultancyId: number | null;
  onOpenChange: (open: boolean) => void;
}

type DiscountType = 'Fixed' | 'Percentage';

type CalcState = {
  /** Net (post-discount, pre-tax) line price. */
  amount: number;
  /** Tax rate applied (informational). */
  taxRate: number;
  /** Tax-inclusive total — what the patient owes. */
  total: number;
};

function num(v: unknown, fallback = 0): number {
  if (v === null || v === undefined || v === '') return fallback;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function fmt(v: number): string {
  return v.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function discountList(invoice: ConsultancyInvoice | undefined): InvoiceDiscount[] {
  const raw = invoice?.discounts;
  if (Array.isArray(raw)) return raw;
  // Legacy controllers occasionally returned a `{id: name}` map; normalise.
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

export function ConsultationInvoiceDialog({ consultancyId, onOpenChange }: Props) {
  const open = consultancyId !== null;

  const invoiceQuery = useQuery({
    queryKey: ['consultations', 'invoice', consultancyId],
    queryFn: () => consultationsApi.invoice.show(consultancyId!),
    enabled: open,
    staleTime: 0,
  });

  const invoice = invoiceQuery.data;
  const alreadyInvoiced = invoice?.invoice_status === true;

  /* ───────── Form state ───────── */

  const basePrice = useMemo(() => num(invoice?.price_tax), [invoice?.price_tax]);
  const taxTreatmentTypeId = invoice?.service?.tax_treatment_type_id ?? null;
  const locationId = invoice?.location_info?.id ?? null;

  const [discountId, setDiscountId] = useState<string>('');
  const [discountType, setDiscountType] = useState<DiscountType>('Percentage');
  const [discountValue, setDiscountValue] = useState<string>('');
  const [paymentModeId, setPaymentModeId] = useState<string>('');
  const [cash, setCash] = useState<string>('');

  const [calc, setCalc] = useState<CalcState>({ amount: 0, taxRate: 0, total: 0 });
  const [outstanding, setOutstanding] = useState<number>(0);
  const [settle, setSettle] = useState<number>(0);

  /* Hydrate defaults whenever a fresh invoice payload arrives. */
  useEffect(() => {
    if (!invoice || alreadyInvoiced) return;
    setCalc({
      amount: num(invoice.price),
      taxRate: num(invoice.tax),
      total: num(invoice.tax_amt),
    });
    setOutstanding(num(invoice.outstanding));
    setSettle(num(invoice.settle_amount));
    setDiscountId('');
    setDiscountType('Percentage');
    setDiscountValue('');
    setCash('');
    // Default payment mode to the first non-zero entry (the placeholder
    // is keyed "0" and labelled "Select").
    const firstReal = paymentModeEntries(invoice.payment_modes).find(([k]) => k !== '0');
    setPaymentModeId(firstReal?.[0] ?? '');
  }, [invoice, alreadyInvoiced]);

  /* ───────── Discount calculation ─────────
   *
   * Race-guarded: the user can change discount + custom value rapidly
   * before any single round-trip resolves. We tag each request with a
   * monotonic counter and ignore stale responses so the displayed numbers
   * always reflect the most-recent input. */
  const calcSeq = useRef(0);

  const selectedDiscount: InvoiceDiscount | null = useMemo(() => {
    const id = Number(discountId);
    if (!id) return null;
    return discountList(invoice).find((d) => d.id === id) ?? null;
  }, [discountId, invoice]);

  const isCustomDiscount = selectedDiscount?.slug === 'custom' || selectedDiscount?.is_custom === true;

  useEffect(() => {
    if (!invoice || alreadyInvoiced || !locationId) return;
    if (basePrice <= 0) return;

    const mySeq = ++calcSeq.current;

    const apply = (r: CalculateInvoiceResult) => {
      if (mySeq !== calcSeq.current) return;
      setCalc({
        amount: num(r.price ?? basePrice),
        taxRate: num(r.tax),
        total: num(r.tax_amt ?? basePrice),
      });
    };

    const exclusive = (taxTreatmentTypeId === 2 ? '1' : '0') as '1' | '0';

    if (isCustomDiscount) {
      const value = num(discountValue);
      if (!selectedDiscount || value <= 0) {
        // No usable custom value yet — fall back to base calc.
        consultationsApi.invoice
          .calculate({
            appointment_id: consultancyId!,
            location_id: locationId,
            price_for_calculation: basePrice,
            discount_id: null,
            tax_treatment_type_id: taxTreatmentTypeId ?? undefined,
            is_exclusive_consultancy: exclusive,
          })
          .then(apply)
          .catch(() => {/* leave previous calc in place */});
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
            // Server rejected the custom amount (exceeds maximum).
            toast.error('Discount exceeds the maximum allowed for this rule.');
            return;
          }
          apply(r);
        })
        .catch(() => {/* keep previous numbers; toast on save instead */});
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
        .then(apply)
        .catch(() => {/* keep previous numbers */});
    }
  }, [
    invoice,
    alreadyInvoiced,
    locationId,
    basePrice,
    selectedDiscount,
    isCustomDiscount,
    discountType,
    discountValue,
    taxTreatmentTypeId,
    consultancyId,
  ]);

  /* ───────── Final (outstanding + settle) ─────────
   *
   * Debounced because the operator is typing into a number field; we
   * don't need a roundtrip per keystroke. */
  useEffect(() => {
    if (!invoice || alreadyInvoiced) return;
    const cashNum = num(cash);
    const handle = setTimeout(() => {
      consultationsApi.invoice
        .calculateFinal({
          amount_type: 0,
          cash: cashNum,
          price: calc.total,
          balance: 0,
          outstanding: 0,
          settleamount: 0,
        })
        .then((r) => {
          setOutstanding(num(r.outstanding));
          setSettle(num(r.settle_amount));
        })
        .catch(() => {/* leave previous values */});
    }, 250);
    return () => clearTimeout(handle);
  }, [cash, calc.total, invoice, alreadyInvoiced]);

  /* ───────── Save ───────── */

  const saveMut = useFormDialogMutation<unknown, void>({
    mutationFn: () => {
      if (!invoice || !consultancyId) throw new Error('Missing invoice context.');
      const cashNum = num(cash);
      const tax = Math.max(0, calc.total - calc.amount);
      return consultationsApi.invoice.save({
        appointment_id: consultancyId,
        price: calc.total,
        amount_create: calc.amount,
        tax_create: tax,
        cash: cashNum,
        settle: settle,
        payment_mode_id: paymentModeId || 0,
        discount_id: selectedDiscount?.id ?? null,
        discount_type: selectedDiscount && isCustomDiscount ? discountType : (selectedDiscount?.type as DiscountType | undefined) ?? null,
        discount_value: isCustomDiscount ? num(discountValue) : selectedDiscount?.amount !== undefined ? num(selectedDiscount.amount) : null,
        tax_treatment_type_id: taxTreatmentTypeId ?? null,
        is_exclusive: taxTreatmentTypeId === 2 ? 1 : 0,
      });
    },
    // `['leads']` — paying a consultation invoice flips the lead to
    // Arrived (and may flip to Converted on first payment). Refresh
    // the lead drawer/list so they show fresh state.
    invalidateKeys: [['consultations'], ['calendar', 'scheduled'], ['leads']],
    successMessage: 'Invoice saved.',
    errorFallback: 'Could not save invoice.',
    onClose: () => onOpenChange(false),
  });

  /* ───────── Render ───────── */

  const errorMsg =
    invoiceQuery.error instanceof ApiError
      ? invoiceQuery.error.message
      : invoiceQuery.error
        ? (invoiceQuery.error as Error).message
        : null;

  const discounts = discountList(invoice);
  const paymentModes = paymentModeEntries(invoice?.payment_modes);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !saveMut.isPending && onOpenChange(false)}>
      <DialogContent className="max-w-xl p-0 overflow-hidden">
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
                  This consultancy has been settled. Open the patient ledger to review or refund.
                </p>
              </div>
            </div>
          )}

          {invoice && !alreadyInvoiced && (
            <>
              <SummaryGrid invoice={invoice} basePrice={basePrice} calc={calc} />

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-[12px] font-medium text-fg-muted">
                  Discount
                  <Select
                    value={discountId}
                    onChange={(e) => setDiscountId(e.target.value)}
                    className="mt-1"
                  >
                    <option value="">No discount</option>
                    {discounts.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </Select>
                </label>

                {isCustomDiscount && (
                  <div className="grid grid-cols-[100px_1fr] gap-2">
                    <label className="block text-[12px] font-medium text-fg-muted">
                      Type
                      <Select
                        value={discountType}
                        onChange={(e) => setDiscountType(e.target.value as DiscountType)}
                        className="mt-1"
                      >
                        <option value="Percentage">%</option>
                        <option value="Fixed">Rs.</option>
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
                        className="mt-1 h-9 w-full rounded-lg bg-elevated px-3 text-[13px] text-fg ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                      />
                    </label>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-[12px] font-medium text-fg-muted">
                  Cash received
                  <input
                    type="number"
                    min="0"
                    inputMode="decimal"
                    value={cash}
                    onChange={(e) => setCash(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg bg-elevated px-3 text-[13px] text-fg ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50 nums-tabular"
                  />
                </label>
                <label className="block text-[12px] font-medium text-fg-muted">
                  Payment mode
                  <Select
                    value={paymentModeId}
                    onChange={(e) => setPaymentModeId(e.target.value)}
                    className="mt-1"
                  >
                    {paymentModes.map(([id, name]) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </Select>
                </label>
              </div>

              <FinalStrip total={calc.total} cash={num(cash)} settle={settle} outstanding={outstanding} />

              {saveMut.error && (
                <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
                  {(saveMut.error as Error).message}
                </div>
              )}
            </>
          )}
        </div>

        {/* Custom footer: Close-only when invoiced, Close+Save otherwise.
            FormDialogFooter doesn't support a conditional submit, so this
            stays hand-rolled. */}
        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={saveMut.isPending}>
            Close
          </Button>
          {invoice && !alreadyInvoiced && (
            <Button
              size="sm"
              onClick={() => saveMut.mutate()}
              disabled={saveMut.isPending || calc.total <= 0}
            >
              {saveMut.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Wallet className="size-3.5" />}
              Save invoice
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SummaryGrid({
  invoice,
  basePrice,
  calc,
}: {
  invoice: ConsultancyInvoice;
  basePrice: number;
  calc: CalcState;
}) {
  return (
    <div className="rounded-lg ring-1 ring-inset ring-hairline overflow-hidden">
      <div className="grid grid-cols-2 gap-x-4 gap-y-2 px-3 py-3 text-[12.5px]">
        <Field label="Patient" value={invoice.patient?.name ?? '—'} />
        <Field label="Doctor" value={invoice.doctor?.name ?? '—'} />
        <Field label="Service" value={invoice.service?.name ?? '—'} />
        <Field label="Centre" value={invoice.location_info?.name ?? '—'} />
        <Field label="Base price" value={`Rs. ${fmt(basePrice)}`} />
        <Field label="Tax rate" value={calc.taxRate ? `${fmt(calc.taxRate)}%` : '—'} />
        <Field label="Net (after discount)" value={`Rs. ${fmt(calc.amount)}`} />
        <Field label="Total (incl. tax)" value={`Rs. ${fmt(calc.total)}`} accent />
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

function FinalStrip({
  total,
  cash,
  settle,
  outstanding,
}: {
  total: number;
  cash: number;
  settle: number;
  outstanding: number;
}) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <Tile label="Total" value={`Rs. ${fmt(total)}`} />
      <Tile label="Cash" value={`Rs. ${fmt(cash)}`} />
      <Tile label="Settle" value={`Rs. ${fmt(settle)}`} />
      <Tile label="Outstanding" value={`Rs. ${fmt(outstanding)}`} tone={outstanding > 0 ? 'warning' : 'success'} />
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
