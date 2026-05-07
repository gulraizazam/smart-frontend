import { useEffect, useRef } from 'react';
import { Navigate, useLocation, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ApiError } from '@/lib/api';
import { consultationsApi, type ConsultancyInvoice } from '@/lib/consultations-api';
import { useDocumentTitle } from '@/lib/use-document-title';

/**
 * Printable consultancy-invoice page. Mirrors `plan-print.tsx` — single
 * Tailwind layout, no Blade, no server-side dompdf — so the consultancy
 * invoice and the plan invoice read as one family.
 *
 * URL: `/consultations/:id/invoice/print` (registered outside Shell + outside
 * RequireAuth in main.tsx so the printable fills the page and a new tab
 * opened via `window.open` boots without the SPA chrome).
 *
 * `?auto=1` fires `window.print()` once the data + logo settle, then
 * closes the tab on `afterprint`. Without it the page just renders.
 *
 * The data endpoint is the same `/api/consultancy/invoice/{id}` that
 * the dialog already uses; auth is enforced by the API gate
 * (`appointments_manage` / `appointments_view`). On 401 we bounce to /login.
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

export default function ConsultationInvoicePrintPage() {
  const { id } = useParams<{ id: string }>();
  const [search] = useSearchParams();
  const location = useLocation();
  const auto = search.get('auto') === '1';
  const printedRef = useRef(false);

  const consultancyId = id ? Number(id) : NaN;

  const query = useQuery({
    queryKey: ['consultancy', 'invoice', 'print', consultancyId],
    queryFn: () => consultationsApi.invoice.show(consultancyId),
    enabled: Number.isFinite(consultancyId),
    retry: (count, err) => !(err instanceof ApiError && err.status === 401) && count < 1,
  });

  const invoice = query.data;

  useDocumentTitle(
    invoice?.patient?.id ? `Consultancy Invoice · C-${invoice.patient.id}` : 'Consultancy Invoice',
  );

  // Auto-print after the data + logo land. Same double-RAF pattern as
  // plan-print so we're past one full paint cycle before the dialog
  // opens. Closes the tab on `afterprint`.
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

function PrintBody({ invoice }: { invoice: ConsultancyInvoice }) {
  const loc = invoice.location_info;
  const acc = invoice.account;

  const basePrice = num(invoice.price_tax);
  const taxRate = num(invoice.tax);
  const total = num(invoice.tax_amt) || basePrice;
  const taxAmt = Math.max(0, total - basePrice);
  const subtotal = Math.max(0, total - taxAmt);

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

  return (
    <div className="min-h-screen bg-white text-[13px] text-black antialiased">
      <style>{`
        @page { size: A4; margin: 21mm 14mm 14mm 14mm; }
        @media print {
          html, body { background: #fff !important; }
          .avoid-break { break-inside: avoid; page-break-inside: avoid; }
        }
      `}</style>

      <div className="mx-auto max-w-[820px] px-8 py-6 print:px-0 print:py-0">
        {/* ── Header: brand + contact strip ─────────────────────── */}
        <header>
          <img
            data-invoice-logo
            src={`${import.meta.env.BASE_URL}invoice-logo.png`}
            alt={acc?.name ?? 'Cutera Aesthetics'}
            className="mb-4 h-[22px] w-auto object-contain"
          />
          <p className="text-[12px] font-semibold leading-snug">{loc?.address ?? ''}</p>
          <p className="mt-0.5 text-[10.5px] font-semibold leading-snug text-neutral-700">
            <span>Phone. {loc?.fdo_phone ?? ''}</span>
            <span className="px-2">|</span>
            <span>Email. {acc?.email ?? ''}</span>
            <span className="px-2">|</span>
            <span>NTN. {loc?.ntn ?? ''}</span>
            <span className="px-2">|</span>
            <span>STN. {loc?.stn ?? ''}</span>
          </p>
        </header>

        {/* ── Customer + invoice meta ───────────────────────────── */}
        <section className="mt-6 space-y-0.5 text-[15px]">
          <p>
            {patientName}
            {invoice.patient?.id ? (
              <>
                , <strong>C-{invoice.patient.id}</strong>
              </>
            ) : null}
          </p>
          <p className="text-[12px] text-neutral-700">
            Consultancy Invoice · {dateLine} {timeLine}
          </p>
          {invoice.doctor?.name ? (
            <p className="text-[12px] text-neutral-700">Doctor: {invoice.doctor.name}</p>
          ) : null}
        </section>

        {/* ── Service table ─────────────────────────────────────── */}
        <section className="mt-6 avoid-break">
          <table className="w-full border-collapse text-[12px] tabular-nums">
            <thead>
              <tr>
                {[
                  { label: '#', align: 'left', w: 'w-[36px]' },
                  { label: 'Service', align: 'left', w: '' },
                  { label: 'Price', align: 'right', w: 'w-[110px]' },
                  ...(taxRate
                    ? [
                        { label: 'Tax %', align: 'right', w: 'w-[60px]' },
                        { label: 'Tax', align: 'right', w: 'w-[90px]' },
                      ]
                    : []),
                  { label: 'Total', align: 'right', w: 'w-[110px]' },
                ].map((h) => (
                  <th
                    key={h.label}
                    className={
                      'border border-[#ddd] bg-white px-2 py-2 align-top font-bold ' +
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
              <tr>
                <td className="border border-[#ddd] px-2 py-2 align-top">1</td>
                <td className="border border-[#ddd] px-2 py-2 align-top">
                  <div className="font-medium text-black">
                    {invoice.service?.name ?? 'Consultation'}
                  </div>
                </td>
                <td className="border border-[#ddd] px-2 py-2 align-top text-right">
                  {fmtInt(subtotal)}
                </td>
                {taxRate ? (
                  <>
                    <td className="border border-[#ddd] px-2 py-2 align-top text-right">
                      {fmt(taxRate)}
                    </td>
                    <td className="border border-[#ddd] px-2 py-2 align-top text-right">
                      {fmt(taxAmt)}
                    </td>
                  </>
                ) : null}
                <td className="border border-[#ddd] px-2 py-2 align-top text-right font-semibold">
                  {fmt(total)}
                </td>
              </tr>
            </tbody>
          </table>

          {/* ── Totals block ──────────────────────────────────── */}
          <div className="mt-3 flex justify-end">
            <table className="text-[12px] tabular-nums">
              <tbody>
                <tr>
                  <td className="px-3 py-1 text-right text-neutral-600">Subtotal</td>
                  <td className="px-3 py-1 text-right">Rs. {fmt(subtotal)}</td>
                </tr>
                {taxRate ? (
                  <tr>
                    <td className="px-3 py-1 text-right text-neutral-600">
                      Tax ({fmt(taxRate)}%)
                    </td>
                    <td className="px-3 py-1 text-right">Rs. {fmt(taxAmt)}</td>
                  </tr>
                ) : null}
                <tr>
                  <td className="border-t-2 border-black px-3 pt-2 text-right font-bold">
                    Grand total
                  </td>
                  <td className="border-t-2 border-black px-3 pt-2 text-right font-bold">
                    Rs. {fmt(total)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* ── Signatures ────────────────────────────────────────── */}
        <section className="mt-12 grid grid-cols-2 gap-8 text-[12.5px] avoid-break">
          <div>
            Patient signature:{' '}
            <span className="ml-2 inline-block min-w-[200px] border-b border-neutral-700 align-bottom" />
          </div>
          <div className="text-right">
            Doctor signature:{' '}
            <span className="ml-2 inline-block min-w-[200px] border-b border-neutral-700 align-bottom" />
          </div>
        </section>

        {/* ── Footer ────────────────────────────────────────────── */}
        <section className="mt-8 space-y-2 text-[12px] avoid-break">
          <p>Thank you for choosing {acc?.name ?? 'Cutera Aesthetics'}.</p>
          <p>
            <strong>Note: </strong>For Privacy, Cancellation, Late and Refund policies, please
            visit{' '}
            <a
              href="https://cuteraesthetics.com/"
              target="_blank"
              rel="noreferrer"
              className="text-blue-700 underline"
            >
              www.cuteraesthetics.com
            </a>
          </p>
        </section>
      </div>
    </div>
  );
}
