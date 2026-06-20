import { useEffect, useRef } from 'react';
import { Navigate, useLocation, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ApiError } from '@/lib/api';
import { treatmentsApi, type TreatmentInvoice } from '@/lib/treatments-api';
import { useDocumentTitle } from '@/lib/use-document-title';

/**
 * Printable treatment-invoice page. Mirrors `consultation-invoice-print.tsx`
 * and `plan-print.tsx` so the treatment receipt, consultation receipt,
 * and plan receipt share the same single Tailwind layout + the same
 * `invoice-logo.png` from `public/`.
 *
 * URL: `/treatments/:id/invoice/print` (registered outside Shell + outside
 * RequireAuth in main.tsx so the printable fills the page and a new tab
 * opened via `window.open` boots without the SPA chrome).
 *
 * `:id` is the APPOINTMENT id (same as the dialog's `treatmentId`) — the
 * `/api/treatment/invoice/{appointmentId}` endpoint returns the same
 * shape pre- and post-save, so reprints work without a separate fetch.
 *
 * `?auto=1` fires `window.print()` once the data + logo settle, then
 * closes the tab on `afterprint`.
 */

const num = (v: number | string | null | undefined): number => {
  if (v == null) return 0;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};

const fmt = (v: number | string | null | undefined): string =>
  num(v).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });

const fmtInt = (v: number | string | null | undefined): string =>
  num(v).toLocaleString(undefined, { maximumFractionDigits: 0 });

export default function TreatmentInvoicePrintPage() {
  const { id } = useParams<{ id: string }>();
  const [search] = useSearchParams();
  const location = useLocation();
  const auto = search.get('auto') === '1';
  const printedRef = useRef(false);

  const appointmentId = id ? Number(id) : NaN;

  const query = useQuery({
    queryKey: ['treatment', 'invoice', 'print', appointmentId],
    queryFn: () => treatmentsApi.invoice.show(appointmentId),
    enabled: Number.isFinite(appointmentId),
    retry: (count, err) => !(err instanceof ApiError && err.status === 401) && count < 1,
  });

  const invoice = query.data;

  useDocumentTitle(
    invoice?.patient?.id ? `Treatment Invoice · C-${invoice.patient.id}` : 'Treatment Invoice',
  );

  useEffect(() => {
    if (!auto || !invoice || printedRef.current) return;
    printedRef.current = true;

    const logo = document.querySelector<HTMLImageElement>('img[data-invoice-logo]');
    const ready =
      logo && !logo.complete
        ? new Promise<void>((r) => {
            logo.addEventListener('load', () => r(), { once: true });
            logo.addEventListener('error', () => r(), { once: true });
          })
        : Promise.resolve();

    const closeOnDone = () => window.close();
    window.addEventListener('afterprint', closeOnDone, { once: true });

    void ready.then(() => {
      requestAnimationFrame(() => requestAnimationFrame(() => window.print()));
    });

    return () => window.removeEventListener('afterprint', closeOnDone);
  }, [auto, invoice]);

  if (query.error instanceof ApiError && query.error.status === 401) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }
  if (query.isLoading) {
    return <div className="p-8 text-sm text-gray-600">Loading invoice…</div>;
  }
  if (query.isError || !invoice) {
    return (
      <div className="p-8 text-sm text-red-700">
        Failed to load invoice. {(query.error as Error | undefined)?.message ?? ''}
      </div>
    );
  }

  return <PrintBody invoice={invoice} />;
}

function PrintBody({ invoice }: { invoice: TreatmentInvoice }) {
  const loc = invoice.location_info;
  const acc = invoice.account;

  // For saved invoices the `invoice_line` carries the per-row regular /
  // discount breakdown. Prefer it over the flat top-level price fields so
  // complimentary services print "Hydrafacial Platinum · Regular Rs.9,995 ·
  // Discount Rs.9,995 · Total Rs.0" instead of the all-zeros row that read
  // like a generic consultation receipt.
  const line = invoice.invoice_line ?? null;
  const regularPrice = line ? line.service_price : num(invoice.service?.price);
  const basePrice = line ? line.tax_exclusive_serviceprice : num(invoice.price_tax);
  const taxRate = line ? line.tax_percentage : num(invoice.tax);
  const total = line ? line.tax_including_price : (num(invoice.tax_amt) || basePrice);
  const taxAmt = line ? line.tax_price : Math.max(0, total - basePrice);
  const subtotal = Math.max(0, total - taxAmt);
  const discountName = line?.discount_name ?? null;
  const discountAmt = line ? Math.max(0, regularPrice - total) : 0;
  const hasDiscount = discountAmt > 0 || (discountName !== null && discountName !== '-');
  const isComplimentary = total === 0 && discountAmt > 0;

  const today = new Date();
  const dateLine = today.toLocaleDateString(undefined, {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
  const timeLine = today
    .toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: true })
    .toUpperCase();

  const patientName = invoice.patient?.name
    ? invoice.patient.name.charAt(0).toUpperCase() + invoice.patient.name.slice(1)
    : '—';

  // Backend already prefixes "Dr"/"Dr." — don't double-prefix.
  const doctorDisplay = invoice.doctor?.name
    ? (/^dr\.?\s/i.test(invoice.doctor.name) ? invoice.doctor.name : `Dr. ${invoice.doctor.name}`)
    : null;

  const locationLabel = loc
    ? `${loc.city?.name ? loc.city.name + ' · ' : ''}${loc.name ?? ''}`.trim()
    : '';

  const invoiceRef = invoice.invoice_id
    ? `INV-${invoice.invoice_id}`
    : `APT-${invoice.appointment_id ?? '—'}`;

  // Monochrome palette — single dark "accent" used for rules + the
  // Amount Paid band, neutral light fill for the patient card, and a
  // standard hairline border. No cyan/teal/coloured tints.
  const accent = '#111827';
  const accentSoft = '#f9fafb';
  const accentBorder = '#e5e7eb';

  return (
    <div className="min-h-screen bg-white text-13 text-black antialiased">
      <style>{`
        @page { size: A4; margin: 18mm 14mm 14mm 14mm; }
        @media print {
          html, body { background: #fff !important; }
          .avoid-break { break-inside: avoid; page-break-inside: avoid; }
        }
      `}</style>

      <div className="mx-auto max-w-[820px] px-8 py-6 print:px-0 print:py-0">
        {/* Brand strip — kept identical to other receipts so the company
            identity is consistent across consultation / treatment / plan. */}
        <header>
          {/* Dark band so the wordmark's white letters stay legible on
              white paper; print-color-adjust forces the band to print. */}
          <span
            className="mb-4 inline-flex rounded-md bg-[#0F1629] px-3 py-2"
            style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}
          >
            <img
              data-invoice-logo
              src={`${import.meta.env.BASE_URL}invoice-logo.png`}
              alt={acc?.name ?? 'Smart Aesthetics'}
              className="h-[22px] w-auto object-contain"
            />
          </span>
          <p className="text-12 font-semibold leading-snug">{loc?.address ?? ''}</p>
          <p className="mt-0.5 text-11 font-semibold leading-snug text-neutral-700">
            <span>Phone. {loc?.fdo_phone ?? ''}</span>
            <span className="px-2">|</span>
            <span>Email. {acc?.email ?? ''}</span>
            <span className="px-2">|</span>
            <span>NTN. {loc?.ntn ?? ''}</span>
            <span className="px-2">|</span>
            <span>STN. {loc?.stn ?? ''}</span>
          </p>
        </header>

        {/* Treatment-invoice banner — this is the visual that separates
            a treatment receipt from the plain consultation invoice.
            Document-type wordmark on the left, invoice meta on the right. */}
        <section
          className="mt-5 flex items-stretch justify-between gap-4 avoid-break"
          style={{ borderTop: `3px solid ${accent}`, borderBottom: '1px solid #e5e7eb' }}
        >
          <div className="flex-1 py-3">
            <div
              className="text-11 font-bold uppercase tracking-[0.2em]"
              style={{ color: accent }}
            >
              Treatment Receipt
            </div>
            <div className="mt-0.5 text-20 font-bold leading-tight text-black">
              {invoice.service?.name ?? 'Treatment'}
            </div>
            {isComplimentary && (
              <div
                className="mt-1 inline-block rounded px-2 py-0.5 text-11 font-bold uppercase tracking-wider"
                style={{ background: accentSoft, color: accent, border: `1px solid ${accentBorder}` }}
              >
                Complimentary
              </div>
            )}
          </div>
          <div className="flex flex-col items-end justify-center py-3 text-right text-11 tabular-nums">
            <div className="text-neutral-500 uppercase tracking-wider text-11">Reference</div>
            <div className="text-14 font-bold">{invoiceRef}</div>
            <div className="mt-1 text-neutral-500 uppercase tracking-wider text-11">Issued</div>
            <div className="text-11p5 font-semibold">{dateLine} · {timeLine}</div>
          </div>
        </section>

        {/* Two-card meta row — separates "who" (patient) from "what"
            (treatment + clinician + centre) so the receipt reads as
            structured information, not a wall of text. */}
        <section className="mt-4 grid grid-cols-2 gap-3 avoid-break">
          <div
            className="rounded-md p-3"
            style={{ background: accentSoft, border: `1px solid ${accentBorder}` }}
          >
            <div
              className="text-11 font-bold uppercase tracking-[0.18em]"
              style={{ color: accent }}
            >
              Patient
            </div>
            <div className="mt-1 text-14 font-semibold text-black leading-tight">
              {patientName}
            </div>
            {invoice.patient?.id ? (
              <div className="mt-0.5 text-11 text-neutral-600 tabular-nums">
                Patient ID · <strong className="text-black">C-{invoice.patient.id}</strong>
              </div>
            ) : null}
            {invoice.patient?.phone ? (
              <div className="text-11 text-neutral-600">{invoice.patient.phone}</div>
            ) : null}
          </div>
          <div
            className="rounded-md p-3"
            style={{ background: '#f8fafc', border: '1px solid #e5e7eb' }}
          >
            <div className="text-11 font-bold uppercase tracking-[0.18em] text-neutral-500">
              Treatment by
            </div>
            <div className="mt-1 text-14 font-semibold text-black leading-tight">
              {doctorDisplay ?? '—'}
            </div>
            {locationLabel ? (
              <div className="mt-0.5 text-11 text-neutral-600">{locationLabel}</div>
            ) : null}
            {invoice.appointment_type?.name ? (
              <div className="text-11 text-neutral-600">{invoice.appointment_type.name}</div>
            ) : null}
          </div>
        </section>

        {/* Itemised service line. Cyan-tinted header row + a single,
            roomier service row — this typography (vs. the consultation
            invoice's plain black-bordered table) is the second visual
            signal the operator and patient use to tell the two
            receipts apart at a glance. */}
        <section className="mt-5 avoid-break">
          <table className="w-full border-collapse text-12 tabular-nums">
            <thead>
              <tr style={{ background: accent, color: 'white' }}>
                {[
                  { label: '#', align: 'left', w: 'w-[36px]' },
                  { label: 'Service', align: 'left', w: '' },
                  { label: 'Service Price', align: 'right', w: 'w-[100px]' },
                  ...(hasDiscount
                    ? [
                        { label: 'Discount', align: 'left', w: 'w-[130px]' },
                        { label: 'Discount Price', align: 'right', w: 'w-[100px]' },
                      ]
                    : []),
                  ...(taxRate
                    ? [
                        { label: 'Tax %', align: 'right', w: 'w-[55px]' },
                        { label: 'Tax', align: 'right', w: 'w-[85px]' },
                      ]
                    : []),
                  { label: 'Total', align: 'right', w: 'w-[100px]' },
                ].map((h) => (
                  <th
                    key={h.label}
                    className={
                      'px-2.5 py-2 align-middle font-semibold text-11 uppercase tracking-wider ' +
                      (h.align === 'right' ? 'text-right ' : 'text-left ') +
                      h.w
                    }
                  >
                    {h.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
                <td className="px-2.5 py-2.5 align-top text-neutral-600">1</td>
                <td className="px-2.5 py-2.5 align-top">
                  <div className="font-semibold text-black">
                    {invoice.service?.name ?? 'Treatment'}
                  </div>
                  {invoice.appointment_type?.name ? (
                    <div className="mt-0.5 text-11 text-neutral-500">
                      {invoice.appointment_type.name} session
                    </div>
                  ) : null}
                </td>
                <td className="px-2.5 py-2.5 align-top text-right text-neutral-700">
                  {fmtInt(regularPrice)}
                </td>
                {hasDiscount ? (
                  <>
                    <td className="px-2.5 py-2.5 align-top">
                      <span
                        className="inline-block rounded px-1.5 py-0.5 text-11 font-semibold"
                        style={{ background: accentSoft, color: accent, border: `1px solid ${accentBorder}` }}
                      >
                        {discountName ?? 'Discount'}
                      </span>
                    </td>
                    <td className="px-2.5 py-2.5 align-top text-right" style={{ color: accent }}>
                      − {fmtInt(discountAmt)}
                    </td>
                  </>
                ) : null}
                {taxRate ? (
                  <>
                    <td className="px-2.5 py-2.5 align-top text-right text-neutral-700">
                      {fmt(taxRate)}%
                    </td>
                    <td className="px-2.5 py-2.5 align-top text-right text-neutral-700">
                      {fmt(taxAmt)}
                    </td>
                  </>
                ) : null}
                <td className="px-2.5 py-2.5 align-top text-right font-bold text-black">
                  {fmt(total)}
                </td>
              </tr>
            </tbody>
          </table>

          {/* Totals card, right-aligned. The Grand total band uses the
              same cyan as the header so the eye snaps to it. */}
          <div className="mt-4 flex justify-end">
            <div className="w-[300px] text-12 tabular-nums">
              <div className="flex justify-between px-3 py-1.5 text-neutral-600">
                <span>Service Price</span>
                <span className="text-black">Rs. {fmt(regularPrice)}</span>
              </div>
              {hasDiscount ? (
                <div className="flex justify-between px-3 py-1.5">
                  <span className="text-neutral-600">
                    Discount{discountName ? ` · ${discountName}` : ''}
                  </span>
                  <span style={{ color: accent }}>− Rs. {fmt(discountAmt)}</span>
                </div>
              ) : null}
              <div
                className="flex justify-between px-3 py-1.5 text-neutral-600"
                style={{ borderTop: '1px dashed #e5e7eb' }}
              >
                <span>Subtotal</span>
                <span className="text-black">Rs. {fmt(subtotal)}</span>
              </div>
              {taxRate ? (
                <div className="flex justify-between px-3 py-1.5 text-neutral-600">
                  <span>Tax ({fmt(taxRate)}%)</span>
                  <span className="text-black">Rs. {fmt(taxAmt)}</span>
                </div>
              ) : null}
              <div
                className="mt-1 flex justify-between rounded px-3 py-2 text-13p5 font-bold"
                style={{ background: accent, color: 'white' }}
              >
                <span>Amount Paid</span>
                <span>Rs. {fmt(total)}</span>
              </div>
            </div>
          </div>
        </section>

        {/* Signature blocks rendered as labeled boxes (not bare
            underlines) so the printed receipt has a cleaner, more
            clinical layout than the consultation invoice's text-line
            signatures. */}
        <section className="mt-10 grid grid-cols-2 gap-6 text-11 avoid-break">
          {[
            { label: 'Patient Signature', sub: patientName },
            { label: 'Treatment Doctor', sub: doctorDisplay ?? '—' },
          ].map((s) => (
            <div key={s.label}>
              <div
                className="h-[58px] rounded"
                style={{ border: '1px dashed #cbd5e1' }}
              />
              <div className="mt-1.5 flex items-baseline justify-between">
                <span className="font-semibold uppercase tracking-wider text-11 text-neutral-500">
                  {s.label}
                </span>
                <span className="text-11 text-neutral-700">{s.sub}</span>
              </div>
            </div>
          ))}
        </section>

        {/* Footer — accent rule + policy line. The cyan top border ties
            the bottom of the page back to the header banner so the
            document reads as a single branded artefact. */}
        <section
          className="mt-8 pt-3 text-11 text-neutral-700 avoid-break"
          style={{ borderTop: `2px solid ${accent}` }}
        >
          <div className="flex items-center justify-between gap-4">
            <span className="font-semibold text-black">
              Thank you for choosing {acc?.name ?? 'Smart Aesthetics'}.
            </span>
            <span className="text-neutral-500 tabular-nums">
              {invoiceRef} · {dateLine}
            </span>
          </div>
          <p className="mt-1 text-neutral-600">
            For Privacy, Cancellation, Late and Refund policies, please visit{' '}
            <a
              href="https://www.alluraesthetics.pk/"
              target="_blank"
              rel="noreferrer"
              className="underline"
              style={{ color: accent }}
            >
              www.alluraesthetics.pk
            </a>
            .
          </p>
        </section>
      </div>
    </div>
  );
}
