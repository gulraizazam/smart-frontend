/**
 * Shared brand header used by every printable page (invoices, plan,
 * consultation form). Ships the Smart Aesthetics visual identity in one
 * place so a rebrand or address change is one edit, and so all six
 * print templates read as the same document family.
 *
 * Distinctive touches vs the older plain-wordmark header:
 *   - Decorative indigo top strip (edge-to-edge gradient) — the single
 *     most identifying element on the page.
 *   - Rounded indigo "SA" badge left of the wordmark — matches the
 *     app sidebar mark so the printed page reads as the same product.
 *   - Contact strip below the header row uses middle dots as separators
 *     for a cleaner scan than the previous pipe (|) style.
 *
 * Inline styles (not Tailwind classes) so the block renders identically
 * in PDF/print engines that don't rehydrate Tailwind's utility CSS.
 */

interface Location {
  address?: string | null;
  fdo_phone?: string | null;
  ntn?: string | null;
  stn?: string | null;
  name?: string | null;
}

interface Account {
  email?: string | null;
}

export function PrintBrandHeader({
  location,
  account,
  tagline = 'Aesthetic Care',
  extraContact,
}: {
  location: Location | null | undefined;
  account: Account | null | undefined;
  tagline?: string;
  /** Optional extra contact items appended to the strip (e.g. head-office
   *  phone on order invoices where the location shape differs). */
  extraContact?: Array<string | null | undefined>;
}) {
  const strip = 'linear-gradient(90deg, #5145CD 0%, #8579E0 50%, #5145CD 100%)';
  return (
    <>
      {/* Decorative top strip — 3mm on paper, 4px on screen. */}
      <div
        style={{
          height: '4px',
          background: strip,
        }}
        aria-hidden
      />

      <header
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '16px',
          marginTop: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '10px',
              display: 'grid',
              placeItems: 'center',
              color: '#ffffff',
              fontSize: '13px',
              fontWeight: 700,
              letterSpacing: '0.05em',
              background: 'linear-gradient(135deg, #5145CD 0%, #6455E0 100%)',
              boxShadow: '0 2px 6px rgba(81,69,205,0.25)',
            }}
            aria-hidden
          >
            SA
          </div>
          <div>
            <div
              style={{
                fontSize: '17px',
                fontWeight: 700,
                letterSpacing: '-0.01em',
                color: '#111827',
                lineHeight: 1.15,
              }}
            >
              Smart Aesthetics
            </div>
            <div
              style={{
                marginTop: '2px',
                fontSize: '10px',
                fontWeight: 600,
                textTransform: 'uppercase',
                letterSpacing: '0.14em',
                color: '#5145CD',
              }}
            >
              {tagline}
            </div>
          </div>
        </div>

        {location ? (
          <div
            style={{
              textAlign: 'right',
              fontSize: '11px',
              lineHeight: 1.4,
              color: '#4b5563',
              maxWidth: '46%',
            }}
          >
            {location.address ? (
              <div style={{ fontWeight: 600, color: '#111827' }}>{location.address}</div>
            ) : null}
            {location.name ? <div>{location.name}</div> : null}
          </div>
        ) : null}
      </header>

      <div
        style={{
          marginTop: '12px',
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'center',
          gap: '4px 10px',
          borderTop: '1px solid #e5e7eb',
          borderBottom: '1px solid #e5e7eb',
          padding: '6px 0',
          fontSize: '10.5px',
          fontWeight: 500,
          color: '#4b5563',
        }}
      >
        {joinPill([
          location?.fdo_phone ? `Phone ${location.fdo_phone}` : null,
          account?.email || null,
          location?.ntn ? `NTN ${location.ntn}` : null,
          location?.stn ? `STN ${location.stn}` : null,
          ...(extraContact ?? []),
        ])}
      </div>
    </>
  );
}

/** Render the contact fragments with a middle-dot separator between each. */
function joinPill(parts: Array<string | null | undefined>) {
  const shown = parts.filter((p): p is string => typeof p === 'string' && p.length > 0);
  return shown.flatMap((s, i) => {
    const el = <span key={`s-${i}`}>{s}</span>;
    if (i === shown.length - 1) return [el];
    return [
      el,
      <span key={`d-${i}`} style={{ color: '#cbd5e1', padding: '0 4px' }}>·</span>,
    ];
  });
}
