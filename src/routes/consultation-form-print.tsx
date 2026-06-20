import { useEffect, useRef } from 'react';
import { Navigate, useLocation, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ApiError } from '@/lib/api';
import { consultationsApi, type ConsultancyInvoice } from '@/lib/consultations-api';
import { useDocumentTitle } from '@/lib/use-document-title';

/**
 * Printable consultation form. Mirrors `consultation-invoice-print.tsx`
 * — the SPA renders the page, `?auto=1` triggers `window.print()`
 * once the data + logo settle, and the tab closes itself on
 * `afterprint`. Same data endpoint as the invoice print page so the
 * header values (patient, doctor, clinic, NTN/STN, address) match
 * exactly across both prints.
 *
 * URL: `/consultations/:id/form/print` (registered outside Shell + outside
 * RequireAuth in main.tsx so the printable fills the page and a new tab
 * opened via `window.open` boots without the SPA chrome).
 */

const num = (v: number | string | null | undefined): number => {
  if (v == null) return 0;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};

const fmt = (v: number | string | null | undefined): string =>
  num(v).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });

/** Health-history grid copied from the legacy `InvoiceMedicalHistorypdf.blade.php`
 *  layout — 3 columns × 9 rows, order preserved so a printed form matches the
 *  paper forms operators have already trained on. */
const HEALTH_HISTORY: ReadonlyArray<readonly [string, string, string]> = [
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

export default function ConsultationFormPrintPage() {
  const { id } = useParams<{ id: string }>();
  const [search] = useSearchParams();
  const location = useLocation();
  const auto = search.get('auto') === '1';
  const printedRef = useRef(false);

  const consultancyId = id ? Number(id) : NaN;

  // The form pulls from the same invoice-load endpoint the print-invoice
  // page uses — the payload already carries patient + doctor + service +
  // location_info + account, which is the entire header block of the
  // form. Cheaper than a second show-consultancy call and guarantees
  // both prints render identical headers.
  const query = useQuery({
    queryKey: ['consultancy', 'form', 'print', consultancyId],
    queryFn: () => consultationsApi.invoice.show(consultancyId),
    enabled: Number.isFinite(consultancyId),
    retry: (count, err) => !(err instanceof ApiError && err.status === 401) && count < 1,
  });

  const invoice = query.data;

  useDocumentTitle(
    invoice?.patient?.id ? `Consultation Form · C-${invoice.patient.id}` : 'Consultation Form',
  );

  useEffect(() => {
    if (!auto || !invoice || printedRef.current) return;
    printedRef.current = true;

    const logo = document.querySelector<HTMLImageElement>('img[data-form-logo]');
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
    return <div className="p-8 text-sm text-gray-600">Loading consultation form…</div>;
  }
  if (query.isError || !invoice) {
    return (
      <div className="p-8 text-sm text-red-700">
        Failed to load consultation form. {(query.error as Error | undefined)?.message ?? ''}
      </div>
    );
  }

  return <PrintBody invoice={invoice} />;
}

function PrintBody({ invoice }: { invoice: ConsultancyInvoice }) {
  const loc = invoice.location_info;
  const acc = invoice.account;

  const total = num(invoice.tax_amt) || num(invoice.price_tax);
  const taxRate = num(invoice.tax);
  const subtotal = taxRate ? total / (1 + taxRate / 100) : total;

  const today = new Date();
  const dateLine = today.toLocaleDateString(undefined, {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  const patientName = invoice.patient?.name
    ? invoice.patient.name.charAt(0).toUpperCase() + invoice.patient.name.slice(1)
    : '—';
  const patientId = invoice.patient?.id ? `C-${invoice.patient.id}` : '—';
  const consultant = invoice.doctor?.name ?? '—';
  const clinic = loc?.name ?? '—';
  const clinicPhone = loc?.fdo_phone ?? '—';

  return (
    <div className="min-h-screen bg-white text-12 text-black antialiased">
      <style>{`
        @page { size: A4; margin: 14mm 12mm 12mm 12mm; }
        @media print {
          html, body { background: #fff !important; }
          .avoid-break { break-inside: avoid; page-break-inside: avoid; }
        }
      `}</style>

      <div className="mx-auto max-w-[820px] px-8 py-6 print:px-0 print:py-0">
        {/* ── Header: brand + contact strip ─────────────────────── */}
        <header>
          {/* Dark band so the wordmark's white letters stay legible on
              white paper; print-color-adjust forces the band to print. */}
          <span
            className="mb-3 inline-flex rounded-md bg-[#0F1629] px-3 py-2"
            style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}
          >
            <img
              data-form-logo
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

        <section className="mt-4 space-y-0.5 text-13">
          <p>{dateLine}</p>
          <p className="font-semibold">Consultation Form</p>
        </section>

        {/* ── Patient + clinic meta grid ────────────────────────── */}
        <section className="mt-4 avoid-break">
          <table className="w-full border-collapse text-11p5">
            <tbody>
              <tr>
                <td className="py-1 align-top">
                  <span className="font-semibold">Name:</span> {patientName}
                </td>
                <td className="py-1 align-top">
                  <span className="font-semibold">Height:</span>{' '}
                  <span className="ml-1 inline-block min-w-[120px] border-b border-neutral-500 align-bottom" />
                </td>
                <td className="py-1 align-top">
                  <span className="font-semibold">Consultant:</span> {consultant}
                </td>
              </tr>
              <tr>
                <td className="py-1 align-top">
                  <span className="font-semibold">Patient ID:</span> {patientId}
                </td>
                <td className="py-1 align-top">
                  <span className="font-semibold">Weight:</span>{' '}
                  <span className="ml-1 inline-block min-w-[120px] border-b border-neutral-500 align-bottom" />
                </td>
                <td className="py-1 align-top">
                  <span className="font-semibold">Clinic:</span> {clinic}
                </td>
              </tr>
              <tr>
                <td className="py-1 align-top">
                  <span className="font-semibold">Age:</span>{' '}
                  <span className="ml-1 inline-block min-w-[120px] border-b border-neutral-500 align-bottom" />
                </td>
                <td className="py-1 align-top">
                  <span className="font-semibold">BMI:</span>{' '}
                  <span className="ml-1 inline-block min-w-[120px] border-b border-neutral-500 align-bottom" />
                </td>
                <td className="py-1 align-top">
                  <span className="font-semibold">Clinic contact:</span> {clinicPhone}
                </td>
              </tr>
            </tbody>
          </table>
        </section>

        {/* ── Service line ──────────────────────────────────────── */}
        <section className="mt-3 avoid-break">
          <table className="w-full border-collapse text-11p5 tabular-nums">
            <thead>
              <tr>
                {[
                  { label: '#', align: 'left', w: 'w-[36px]' },
                  { label: 'Consultancy / Service', align: 'left', w: '' },
                  { label: 'Service price', align: 'right', w: 'w-[120px]' },
                  { label: 'Amount', align: 'right', w: 'w-[120px]' },
                ].map((h) => (
                  <th
                    key={h.label}
                    className={
                      'border border-[#ddd] bg-[#f5f5f5] px-2 py-1.5 align-top font-bold ' +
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
                <td className="border border-[#ddd] px-2 py-1.5 align-top">1</td>
                <td className="border border-[#ddd] px-2 py-1.5 align-top">
                  {invoice.service?.name ?? ''}
                </td>
                <td className="border border-[#ddd] px-2 py-1.5 align-top text-right">
                  {fmt(subtotal)}
                </td>
                <td className="border border-[#ddd] px-2 py-1.5 align-top text-right">
                  {fmt(total)}
                </td>
              </tr>
            </tbody>
          </table>
        </section>

        {/* ── Health history checklist ─────────────────────────── */}
        <section className="mt-4 avoid-break">
          <div className="border border-[#e2e2e2] bg-[#f5f5f5] px-3 py-1.5 text-center text-11p5 font-bold">
            Health History (Please check all that apply.)
          </div>
          <table className="w-full border-collapse border border-t-0 border-[#ddd] text-11">
            <tbody>
              {HEALTH_HISTORY.map((row, idx) => (
                <tr key={idx}>
                  {row.map((cell) => (
                    <td
                      key={cell}
                      className="w-1/3 border border-[#f0f0f0] px-2 py-1 align-top"
                    >
                      <span
                        aria-hidden
                        className="mr-1.5 inline-block size-[10px] border border-[#444] align-middle"
                      />
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {/* ── Free-text explanation ────────────────────────────── */}
        <section className="mt-3 avoid-break">
          <div className="border border-[#e2e2e2] bg-[#f5f5f5] px-3 py-1.5 text-center text-11p5 font-bold">
            Please explain any marked answer. Fully describe diagnosis, physician, treatment,
            medication, and so on. In addition, please list all medications that you currently
            take, or have recently used.
          </div>
          <table className="w-full border-collapse text-11">
            <tbody>
              <tr>
                <td className="h-[34px] border border-[#ddd]" />
              </tr>
              <tr>
                <td className="h-[34px] border border-[#ddd]" />
              </tr>
            </tbody>
          </table>
        </section>

        {/* ── Treatment recommended grid ───────────────────────── */}
        <section className="mt-3 avoid-break">
          <div className="border border-[#e2e2e2] bg-[#f5f5f5] px-3 py-1.5 text-center text-11p5 font-bold">
            Treatment Recommended
          </div>
          <table className="w-full border-collapse border border-t-0 border-[#ddd] text-11">
            <thead>
              <tr>
                {[
                  'Treatment Advised',
                  'No. of Sessions',
                  'Retail Price',
                  'Discount %',
                  'Price Offered',
                  'What is the customer willing to pay?',
                  'Was Client Converted?',
                ].map((h) => (
                  <th
                    key={h}
                    className="border border-[#ddd] bg-[#f5f5f5] px-2 py-1.5 align-top font-bold"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                {Array.from({ length: 7 }).map((_, idx) => (
                  <td key={idx} className="h-[28px] border border-[#ddd]" />
                ))}
              </tr>
            </tbody>
          </table>
        </section>

        {/* ── Signature + clinic footer ─────────────────────────── */}
        <section className="mt-6 flex items-end justify-between gap-6 text-11p5 avoid-break">
          <div>
            <span className="font-semibold">Consultant Signature:</span>{' '}
            <span className="ml-2 inline-block min-w-[200px] border-b border-neutral-700 align-bottom" />
          </div>
          <div className="text-right text-11 text-neutral-700">
            {loc?.address ? <div>{loc.address}</div> : null}
            <div>
              {loc?.ntn ? (
                <>
                  <strong>NTN:</strong> {loc.ntn}{' '}
                </>
              ) : null}
              {loc?.stn ? (
                <>
                  <strong>STN:</strong> {loc.stn}
                </>
              ) : null}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
