import { useEffect, useMemo, useRef } from 'react';
import { Navigate, useLocation, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';
import { useDocumentTitle } from '@/lib/use-document-title';

/**
 * Printable plan/package invoice. Single-page Tailwind layout that
 * mirrors the legacy `admin/packages/packagepdf.blade.php` template
 * (the dompdf one) but lives entirely in the SPA — no Blade, no Chrome
 * binary on the server. Operators print straight from the browser and
 * use "Save as PDF" from the print dialog when they want a file.
 *
 * URL: `/plans/:id/print` (registered outside the Shell layout in main.tsx
 * so the page renders bare). Auth still enforced via RequireAuth wrapper;
 * the backend gates the data endpoint with `managePlans`.
 *
 * `?auto=1` fires `window.print()` once after the data + image settle.
 * Without it the page just renders — for "Save PDF" the operator opens
 * the browser's print dialog themselves.
 */

type Named = { id: number; name: string };

type PackageBundleRow = {
  id: number;
  source_type: string | null;
  service_price: number | string;
  discount_id?: number | null;
  discount_name?: string | null;
  discount_type?: string | null;
  discount_price?: number | string | null;
  tax_exclusive_net_amount?: number | string;
  tax_percentage?: number | string;
  tax_price?: number | string;
  tax_including_price?: number | string;
  qty?: number | string;
  // Bundle.services_price is the **catalog regular price** (sum of the
  // bundle's component services at full rate). Bundle.price is the
  // bundle's sold-at price. The regular price is what we want to surface
  // in the invoice's "Price" column so the customer sees the savings
  // baked into a multi-session pack.
  bundle?: (Named & {
    price?: number | string | null;
    services_price?: number | string | null;
  }) | null;
  service?: (Named & { price?: number | string | null }) | null;
  // Eloquent serializes relations as snake_case in JSON regardless of
  // the PHP method's camelCase. Verified against a real package_bundles
  // JSON dump.
  service_bundle?: {
    service?: (Named & { price?: number | string | null }) | null;
  } | null;
  // membership_type carries `period` (days of validity) so the print
  // page can compute a "Valid until …" line for membership rows.
  membership_type?: (Named & { period?: number | string | null }) | null;
  packageservice?: Array<{ service?: Named | null }> | null;
  discount?: Named | null;
};

type PackageAdvanceRow = {
  id: number;
  cash_flow: 'in' | 'out';
  cash_amount: number | string;
  created_at?: string | null;
  paymentmode?: { id: number; name: string } | null;
  /** Set on `out` rows that represent service settlement (consumption
   *  of a prepaid service against the plan's balance) — distinguishes
   *  them from real refunds. Comes back as 0/1 from the legacy API. */
  is_setteled?: boolean | number | string | null;
};

/** Truthy across the legacy 0/1/true/'true'/'1' boolean shapes. */
const truthy = (v: unknown): boolean =>
  v === true || v === 1 || v === '1';

type PrintData = {
  package: {
    id: number;
    name: string;
    created_at?: string | null;
    user?: Named | null;
  };
  packagebundles: PackageBundleRow[];
  packageadvances: PackageAdvanceRow[];
  grand_total: number | string;
  print_meta: {
    location_info: {
      name: string;
      address: string | null;
      fdo_phone: string | null;
      ntn: string | null;
      stn: string | null;
    } | null;
    account_info: { name: string; email: string | null } | null;
    company_phone: string | null;
  };
};

const EMDASH = '—';

const num = (v: number | string | null | undefined): number => {
  if (v == null) return 0;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};

const fmtInt = (v: number | string | null | undefined): string =>
  num(v).toLocaleString(undefined, { maximumFractionDigits: 0 });

const fmtDateTime = (iso: string | null | undefined): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const date = d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const time = d
    .toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })
    .toUpperCase();
  return `${date} ${time}`;
};

/**
 * Resolve the row's primary display name. Mirrors the legacy Blade's
 * source_type branch order — `service_bundle` shows qty as "2x Name"
 * because each row represents a single repeated service inside the bundle.
 */
function rowName(b: PackageBundleRow): string {
  const t = b.source_type;
  if (t === 'service' && b.service?.name) return b.service.name;
  if (t === 'bundle' && b.bundle?.name) return b.bundle.name;
  if (t === 'service_bundle' && b.service_bundle?.service?.name) {
    return `${b.qty ?? 1}x ${b.service_bundle.service.name}`;
  }
  if (t === 'membership' && b.membership_type?.name) return b.membership_type.name;
  return (
    b.service?.name ??
    b.bundle?.name ??
    b.membership_type?.name ??
    '-'
  );
}

function rowDiscountName(b: PackageBundleRow): string {
  if (b.discount_id == null) return '-';
  // Prefer the eager-loaded `discount.name` — that's the clean discount
  // name from the `discounts` table. The denormalized
  // `package_bundles.discount_name` column historically baked the
  // discount's category into the string (e.g. "Gold Membership (Treatment)"),
  // which leaks an internal taxonomy onto customer-facing invoices.
  return b.discount?.name ?? b.discount_name ?? '-';
}

/**
 * Catalog regular price for a row, in pre-tax terms. Branches on
 * `source_type` because `package_bundles.bundle_id` is a polymorphic
 * FK — the same id may resolve to a row in `services` AND a row in
 * `bundles`, and a naive "first non-zero wins" lookup grabs the wrong
 * one. Mirrors the source-type branching that `rowName` already does.
 */
function regularPretax(b: PackageBundleRow): number {
  const sessions = b.packageservice?.length ?? 1;
  switch (b.source_type) {
    case 'service':
      return num(b.service?.price) * sessions;
    case 'bundle':
      return num(b.bundle?.services_price);
    case 'service_bundle':
      return num(b.service_bundle?.service?.price) * sessions;
  }
  // `source_type` is NULL on legacy configurable Buy/Get rows — the
  // group-create path historically didn't tag the rows. Fall through
  // to whichever relation actually carries a catalog price; service
  // is preferred because most configurable groups apply to services.
  return (
    num(b.service?.price) * sessions ||
    num(b.bundle?.services_price) ||
    num(b.service_bundle?.service?.price) * sessions
  );
}

/**
 * Render the discount cell. Per-row discounts (coupons, vouchers,
 * configurable Buy/Get rules) win — surface their name with the
 * effective percent off so the customer sees both *what* was applied
 * and *how much* it was worth (e.g. "Gold Membership · 35% off").
 * When no per-row discount applies but the package itself ships with a
 * built-in catalog markdown (e.g. Regular 29,985 / Net 20,990), surface
 * that as "Package savings · 8,995" instead. Falls back to em-dash
 * when the row was sold at the catalog rate.
 */
function compactDiscount(b: PackageBundleRow): string {
  const name = rowDiscountName(b);
  // `regularPretax` may return 0 for rows with neither a service nor a
  // bundle relation populated; fall back to `service_price` so the
  // downstream comparisons still work on those edge rows.
  const regular = regularPretax(b) || num(b.service_price);
  const taxInc = num(b.tax_including_price);

  // ── Per-row discount applied ─────────────────────────────────────
  if (name !== '-') {
    if (regular <= 0) return name;

    // BUY anchor in a Buy/Get group: row was charged at full price.
    // Em-dash mirrors the no-value signal already in those columns.
    if (Math.abs(taxInc - regular) < 0.01) return EMDASH;

    // GET row at 100% off (or any fully complimentary row). Lead with
    // "Free" so the customer sees the outcome first; name trails for
    // brand/programme context (e.g. "Free · Buy 1 Get 1").
    if (taxInc <= 0) return `Free · ${name}`;

    // Partial discount: lead with the saved amount in currency, name
    // trails — e.g. "Saved 1,398 · Gold Membership". Single number is
    // easier for the customer than mental-math'ing a percentage.
    if (taxInc < regular) {
      const savings = regular - taxInc;
      if (savings > 0) return `Saved ${fmtInt(savings)} · ${name}`;
    }

    // Defensive fallback: surface the bare name when we can't compute
    // a meaningful figure (taxInc > regular, missing data, etc.).
    return name;
  }

  // ── No per-row discount — package-level catalog markdown ────────
  // No discount-name to surface; show just the saved amount.
  const sold = num(b.service_price);
  const savings = regular - sold;
  if (savings <= 0) return EMDASH;
  return `Saved ${fmtInt(savings)}`;
}

/**
 * For membership rows, derive "May 1, 2027" from the package issue date
 * + the membership_type.period (days). Returns null for non-membership
 * rows so the caller can skip rendering the line entirely.
 */
function membershipValidUntil(
  b: PackageBundleRow,
  issuedAtIso: string | null | undefined,
): string | null {
  const period = num(b.membership_type?.period);
  if (period <= 0 || !issuedAtIso) return null;
  const start = new Date(issuedAtIso);
  if (Number.isNaN(start.getTime())) return null;
  const end = new Date(start.getTime() + period * 24 * 60 * 60 * 1000);
  return end.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}


export default function PlanPrintPage() {
  const { id } = useParams<{ id: string }>();
  const [search] = useSearchParams();
  const location = useLocation();
  const auto = search.get('auto') === '1';
  const printedRef = useRef(false);

  const planId = id ? Number(id) : NaN;

  const query = useQuery({
    queryKey: ['plans', 'print-data', planId],
    queryFn: () => api.get<PrintData>(`/api/plans/${planId}/print-data`),
    enabled: Number.isFinite(planId),
    // No retry on 401 — bouncing the user to login immediately is what
    // we want.
    retry: (count, err) => !(err instanceof ApiError && err.status === 401) && count < 1,
  });

  const data = query.data;
  const meta = data?.print_meta;

  // Tab title: "Invoice #47441 · Smart Admin" once the data lands;
  // generic "Invoice" while the fetch is in flight.
  useDocumentTitle(data?.package.name ? `Invoice #${data.package.name}` : 'Invoice');
  // Plan activity = real money received PLUS service consumption (cash_flow='out'
  // with is_setteled=1, i.e. a prepaid service was applied against the plan
  // balance). Excludes adjustments, cancellations, and pure refunds — those
  // belong on a separate ledger view, not the patient-facing invoice.
  const activityRows = useMemo(
    () =>
      (data?.packageadvances ?? [])
        .filter((a) => {
          if (num(a.cash_amount) === 0) return false;
          if (a.cash_flow === 'in') return true;
          return a.cash_flow === 'out' && truthy(a.is_setteled);
        })
        .sort((a, b) => {
          const aT = a.created_at ? new Date(a.created_at).getTime() : 0;
          const bT = b.created_at ? new Date(b.created_at).getTime() : 0;
          return aT - bT;
        }),
    [data?.packageadvances],
  );

  const receivedTotal = useMemo(
    () =>
      activityRows
        .filter((a) => a.cash_flow === 'in')
        .reduce((s, a) => s + num(a.cash_amount), 0),
    [activityRows],
  );
  const consumedTotal = useMemo(
    () =>
      activityRows
        .filter((a) => a.cash_flow === 'out')
        .reduce((s, a) => s + num(a.cash_amount), 0),
    [activityRows],
  );


  // Auto-print once data + logo settle. Ref guard keeps StrictMode's
  // double-effect from firing the print dialog twice in dev. We wait for
  // the next paint after data lands, plus an `<img>` load promise so the
  // logo is in the layout before the dialog opens. Double-RAF means we're
  // past one full paint cycle — single RAF can fire mid-paint on slow
  // machines. After print, close the auto-opened tab so the user lands
  // back on the dialog they came from.
  useEffect(() => {
    if (!auto || !data || printedRef.current) return;
    printedRef.current = true;

    const logo = document.querySelector<HTMLImageElement>('img[data-invoice-logo]');
    const ready =
      logo && !logo.complete
        ? new Promise<void>((r) => {
            logo.addEventListener('load', () => r(), { once: true });
            // 404 / decode error: don't hang forever — `complete` flips
            // true on error too but the load event won't fire, so listen
            // for `error` as a parallel resolution.
            logo.addEventListener('error', () => r(), { once: true });
          })
        : Promise.resolve();

    const closeOnDone = () => window.close();
    window.addEventListener('afterprint', closeOnDone, { once: true });

    void ready.then(() => {
      requestAnimationFrame(() => requestAnimationFrame(() => window.print()));
    });

    return () => window.removeEventListener('afterprint', closeOnDone);
  }, [auto, data]);

  // Unauthenticated → bounce to /login. The print route is intentionally
  // outside RequireAuth (sessionStorage doesn't survive `window.open`),
  // so we reuse the api wrapper's 401 detection here instead.
  if (query.error instanceof ApiError && query.error.status === 401) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }
  if (query.isLoading) {
    return <div className="p-8 text-sm text-gray-600">Loading invoice…</div>;
  }
  if (query.isError || !data) {
    return (
      <div className="p-8 text-sm text-red-700">
        Failed to load invoice. {(query.error as Error | undefined)?.message ?? ''}
      </div>
    );
  }

  const loc = meta?.location_info;
  const acc = meta?.account_info;

  // Patient display name with initial-cap parity to the legacy
  // (`ucfirst` in Blade). Avoids losing capitalisation for entries the
  // operator typed in lowercase.
  const patientName = data.package.user?.name
    ? data.package.user.name.charAt(0).toUpperCase() + data.package.user.name.slice(1)
    : '—';

  return (
    <div className="min-h-screen bg-white text-13 text-black antialiased">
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
          {/* Dark band so the wordmark's white letters stay legible on
              white paper; print-color-adjust forces the band to print. */}
          <span
            className="mb-4 inline-flex rounded-md bg-[#0F1629] px-3 py-2"
            style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}
          >
            <img
              data-invoice-logo
              src={`${import.meta.env.BASE_URL}invoice-logo.png`}
              alt="Smart Aesthetics"
              className="h-[22px] w-auto object-contain"
            />
          </span>
          <p className="text-12 font-semibold leading-snug">
            {loc?.address ?? ''}
          </p>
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

        {/* ── Customer / Plan# ──────────────────────────────────── */}
        <section className="mt-6 space-y-0.5 text-15">
          <p>
            {patientName}, <strong>C-{data.package.user?.id ?? ''}</strong>
          </p>
          <p>
            Plan# <strong>{data.package.name}</strong>
          </p>
        </section>

        {/* ── Services table ────────────────────────────────────── */}
        <section className="mt-6 avoid-break">
          <table className="w-full border-collapse text-12 tabular-nums">
            <thead>
              <tr>
                {[
                  { label: 'Services', align: 'left' },
                  { label: 'Sessions', align: 'right' },
                  { label: 'Price', align: 'right' },
                  { label: 'Discount', align: 'left' },
                  { label: 'Subtotal', align: 'right' },
                  { label: 'Tax', align: 'right' },
                  { label: 'Total', align: 'right' },
                ].map((h) => (
                  <th
                    key={h.label}
                    className={
                      'border border-[#ddd] bg-white px-2 py-2 align-top font-bold ' +
                      (h.align === 'right' ? 'text-right' : 'text-left')
                    }
                  >
                    {h.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.packagebundles.map((b, i) => {
                const sessions = b.packageservice?.length ?? 0;
                const validUntil = membershipValidUntil(b, data.package.created_at);
                const discount = compactDiscount(b);
                const taxAmt = num(b.tax_price);
                return (
                  <tr key={b.id} className={i % 2 === 1 ? 'bg-[#f7f7f7]' : ''}>
                    <td className="px-2 py-2 align-top">
                      <div className="font-medium text-black">{rowName(b)}</div>
                      {validUntil ? (
                        <div className="text-11 text-neutral-600">
                          Valid until {validUntil}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-2 py-2 align-top text-right">
                      {sessions > 0 ? sessions : EMDASH}
                    </td>
                    <td className="px-2 py-2 align-top text-right">
                      {(() => {
                        // Customer-facing **regular** price — catalog list
                        // value if there is one, otherwise the operator's
                        // sold price (so rows without a separate list price
                        // still render a number instead of an em-dash).
                        const regular = regularPretax(b);
                        const value = regular > 0 ? regular : num(b.service_price);
                        return value === 0 ? EMDASH : fmtInt(value);
                      })()}
                    </td>
                    <td className="px-2 py-2 align-top">{discount}</td>
                    <td className="px-2 py-2 align-top text-right">
                      {fmtInt(b.tax_exclusive_net_amount)}
                    </td>
                    <td className="px-2 py-2 align-top text-right">
                      {taxAmt > 0 ? fmtInt(taxAmt) : EMDASH}
                    </td>
                    <td className="px-2 py-2 align-top text-right font-semibold">
                      {fmtInt(b.tax_including_price)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div className="mt-1.5 flex justify-end text-12">
            <p>
              <strong>Total:</strong> PKR {fmtInt(data.grand_total)}
            </p>
          </div>
        </section>

        {/* ── Plan Activity ─────────────────────────────────────── */}
        {activityRows.length > 0 ? (
          <section className="mt-7 avoid-break">
            <h2 className="mb-2 text-20 font-bold">Plan Activity</h2>
            <table className="w-full border-collapse text-12 tabular-nums">
              <thead>
                <tr>
                  {[
                    { label: 'Date', align: 'left' },
                    { label: 'Activity', align: 'left' },
                    { label: 'Amount', align: 'right' },
                  ].map((h) => (
                    <th
                      key={h.label}
                      className={
                        'border border-[#ddd] bg-white px-2 py-2 font-bold ' +
                        (h.align === 'right' ? 'text-right' : 'text-left')
                      }
                    >
                      {h.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {activityRows.map((a, i) => {
                  const isReceived = a.cash_flow === 'in';
                  const label = isReceived ? 'Received' : 'Consumed';
                  return (
                    <tr key={a.id} className={i % 2 === 1 ? 'bg-[#f7f7f7]' : ''}>
                      <td className="px-2 py-2">{fmtDateTime(a.created_at)}</td>
                      <td className="px-2 py-2">
                        <span className="font-medium">{label}</span>
                        {isReceived && a.paymentmode?.name ? (
                          <span className="text-neutral-500">
                            {' '}· {a.paymentmode.name}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-2 py-2 text-right">
                        {isReceived ? '' : '−'}
                        {fmtInt(a.cash_amount)}
                      </td>
                    </tr>
                  );
                })}
                <tr className="bg-[#f7f7f7]">
                  <td className="px-2 py-2 font-bold">Total received</td>
                  <td className="px-2 py-2"></td>
                  <td className="px-2 py-2 text-right font-bold">{fmtInt(receivedTotal)}</td>
                </tr>
                {consumedTotal > 0 ? (
                  <tr>
                    <td className="px-2 py-2 font-bold">Total consumed</td>
                    <td className="px-2 py-2"></td>
                    <td className="px-2 py-2 text-right font-bold">−{fmtInt(consumedTotal)}</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </section>
        ) : null}

        {/* ── Footer ────────────────────────────────────────────── */}
        <section className="mt-7 space-y-2.5 text-14 avoid-break">
          <p>Thank you for your business with Smart Aesthetics.</p>
          <p>
            <strong>Note: </strong>For Privacy, Cancellation, Late and Refund policies,
            please visit{' '}
            <a
              href="https://www.alluraesthetics.pk/"
              target="_blank"
              rel="noreferrer"
              className="text-blue-700 underline"
            >
              www.alluraesthetics.pk
            </a>
          </p>
        </section>
      </div>
    </div>
  );
}
