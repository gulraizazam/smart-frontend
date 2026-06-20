import { useEffect, useRef } from 'react';
import { Navigate, useLocation, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ApiError, api } from '@/lib/api';
import { useDocumentTitle } from '@/lib/use-document-title';

/**
 * Printable order invoice. Shares its layout primitives — brand strip,
 * dark accent rule, totals block — with `consultation-invoice-print.tsx`
 * and `treatment-invoice-print.tsx` so the three receipts feel like one
 * family.
 *
 * URL: `/orders/:id/invoice/print` (registered outside Shell + outside
 * RequireAuth in main.tsx so the printable fills the page and a new tab
 * opened via `window.open` boots without the SPA chrome).
 *
 * Payload comes from `GET /api/orders/{id}/invoice/json` — the shape is
 * deliberately mirrored on the consultation/treatment payloads so the
 * layout can be a 1:1 visual twin (line items table, totals block,
 * buyer card, location strip).
 *
 * Lines reflect the FIFO split — multi-batch consumption renders as
 * multiple rows, each at the actual batch price the buyer paid.
 */

interface OrderInvoicePayload {
  invoice: {
    id: number;
    created_at: string | null;
    payment_mode: number | null;
    buyer_type: 'patient' | 'employee';
    auto_discount_type: 'none' | 'employee' | 'membership';
    auto_discount_percent: number;
    subtotal: number;
    discount_total: number;
    total: number;
    is_refunded: number;
  };
  buyer: {
    type: 'patient' | 'employee';
    id: number;
    name: string;
    phone: string | null;
  } | null;
  lines: Array<{
    product_id: number;
    product_name: string;
    quantity: number;
    sale_price: number;
    discount_price: number;
    sale_price_after_discount: number;
    line_total: number;
  }>;
  location: {
    id: number;
    name: string | null;
    address: string | null;
    phone: string | null;
  } | null;
  account: { id: number; name: string | null } | null;
  branding: { head_office_phone: string | null };
}

const fmt = (v: number): string =>
  v.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });

export default function OrderInvoicePrintPage() {
  const { id } = useParams<{ id: string }>();
  const [search] = useSearchParams();
  const location = useLocation();
  const auto = search.get('auto') === '1';
  const printedRef = useRef(false);

  const orderId = id ? Number(id) : NaN;

  const query = useQuery({
    queryKey: ['order', 'invoice', 'print', orderId],
    queryFn: () => api.get<OrderInvoicePayload>(`/api/orders/${orderId}/invoice/json`),
    enabled: Number.isFinite(orderId),
    retry: (count, err) => !(err instanceof ApiError && err.status === 401) && count < 1,
  });

  const invoice = query.data;

  useDocumentTitle(invoice ? `Order Invoice · #${invoice.invoice.id}` : 'Order Invoice');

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

  return <PrintBody payload={invoice} />;
}

function PrintBody({ payload }: { payload: OrderInvoicePayload }) {
  const { invoice, buyer, lines, location: loc, account, branding } = payload;

  const issuedAt = invoice.created_at ? new Date(invoice.created_at) : new Date();
  const dateLine = issuedAt.toLocaleDateString(undefined, {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
  const timeLine = issuedAt
    .toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: true })
    .toUpperCase();

  const invoiceRef = `ORD-${invoice.id}`;
  const buyerName = buyer?.name ?? '—';
  const buyerLabel = invoice.buyer_type === 'employee' ? 'Employee' : 'Patient';

  const discountLabel =
    invoice.auto_discount_type === 'employee'
      ? `Employee discount (${invoice.auto_discount_percent}%)`
      : invoice.auto_discount_type === 'membership'
        ? `Membership discount (${invoice.auto_discount_percent}%)`
        : null;

  // Monochrome palette — kept consistent with treatment + consultation
  // receipts so the three documents feel like one family.
  const accent = '#111827';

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
        {/* Brand strip — same as the sibling receipts. */}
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
              alt={account?.name ?? 'Smart Aesthetics'}
              className="h-[22px] w-auto object-contain"
            />
          </span>
          <p className="text-12 font-semibold leading-snug">{loc?.address ?? ''}</p>
          <p className="mt-0.5 text-11 font-semibold leading-snug text-neutral-700">
            {loc?.phone && <><span>Phone. {loc.phone}</span><span className="px-2">|</span></>}
            <span>{loc?.name ?? ''}</span>
            {branding.head_office_phone && (
              <>
                <span className="px-2">|</span>
                <span>Head office. {branding.head_office_phone}</span>
              </>
            )}
          </p>
        </header>

        {/* Banner */}
        <section
          className="mt-5 flex items-stretch justify-between gap-4 avoid-break"
          style={{ borderTop: `3px solid ${accent}`, borderBottom: '1px solid #e5e7eb' }}
        >
          <div className="flex-1 py-3">
            <div
              className="text-11 font-bold uppercase tracking-[0.2em]"
              style={{ color: accent }}
            >
              Order Receipt
            </div>
            <div className="mt-0.5 text-20 font-bold leading-tight text-black">
              Product sale
            </div>
            {invoice.is_refunded ? (
              <div
                className="mt-1 inline-block rounded px-2 py-0.5 text-11 font-bold uppercase tracking-wider"
                style={{ background: '#f9fafb', color: accent, border: '1px solid #e5e7eb' }}
              >
                Refunded
              </div>
            ) : null}
          </div>
          <div className="flex flex-col items-end justify-center py-3 text-right text-11 tabular-nums">
            <div className="text-neutral-500 uppercase tracking-wider text-11">Reference</div>
            <div className="text-14 font-bold">{invoiceRef}</div>
            <div className="mt-1 text-neutral-500 uppercase tracking-wider text-11">Issued</div>
            <div className="text-11p5 font-semibold">{dateLine} · {timeLine}</div>
          </div>
        </section>

        {/* Buyer card */}
        <section
          className="mt-4 rounded p-3 avoid-break"
          style={{ background: '#f9fafb', border: '1px solid #e5e7eb' }}
        >
          <div className="text-11 font-bold uppercase tracking-wider text-neutral-500">
            {buyerLabel}
          </div>
          <div className="mt-0.5 text-14 font-semibold leading-tight">{buyerName}</div>
          {buyer?.phone && (
            <div className="mt-0.5 text-11p5 text-neutral-700">{buyer.phone}</div>
          )}
        </section>

        {/* Line items */}
        <section className="mt-5 avoid-break">
          <table className="w-full border-collapse text-12 tabular-nums">
            <thead>
              <tr style={{ borderBottom: `2px solid ${accent}` }}>
                <th className="py-1.5 pr-2 text-left text-11 font-bold uppercase tracking-wider text-neutral-600">
                  Item
                </th>
                <th className="px-2 py-1.5 text-right text-11 font-bold uppercase tracking-wider text-neutral-600">
                  Qty
                </th>
                <th className="px-2 py-1.5 text-right text-11 font-bold uppercase tracking-wider text-neutral-600">
                  Unit
                </th>
                <th className="px-2 py-1.5 text-right text-11 font-bold uppercase tracking-wider text-neutral-600">
                  Disc.
                </th>
                <th className="pl-2 py-1.5 text-right text-11 font-bold uppercase tracking-wider text-neutral-600">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td className="py-1.5 pr-2 text-12">{l.product_name}</td>
                  <td className="px-2 py-1.5 text-right">{l.quantity}</td>
                  <td className="px-2 py-1.5 text-right">{fmt(l.sale_price)}</td>
                  <td className="px-2 py-1.5 text-right text-neutral-600">
                    {l.discount_price > 0 ? `− ${fmt(l.discount_price)}` : '—'}
                  </td>
                  <td className="pl-2 py-1.5 text-right font-semibold">{fmt(l.line_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {/* Totals */}
        <section className="mt-4 flex justify-end avoid-break">
          <div className="w-[280px] text-12 tabular-nums">
            <div className="flex justify-between py-1">
              <span className="text-neutral-600">Subtotal</span>
              <span>{fmt(invoice.subtotal)}</span>
            </div>
            {discountLabel && invoice.discount_total > 0 && (
              <div className="flex justify-between py-1">
                <span className="text-neutral-600">{discountLabel}</span>
                <span>− {fmt(invoice.discount_total)}</span>
              </div>
            )}
            <div
              className="mt-1 flex justify-between py-1.5 text-13p5 font-bold"
              style={{ borderTop: `2px solid ${accent}` }}
            >
              <span>Total</span>
              <span>{fmt(invoice.total)}</span>
            </div>
          </div>
        </section>

        {/* Footer */}
        <footer className="mt-8 text-center text-11 text-neutral-500">
          Thank you for your purchase.
        </footer>
      </div>
    </div>
  );
}
