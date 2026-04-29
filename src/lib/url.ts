/**
 * URL safety helpers for rendering server-supplied links.
 *
 * Background: an `<a href={server.value}>` or `window.location.href = …`
 * with an unvalidated value can carry a `javascript:` or `data:` scheme,
 * yielding XSS on click. The Laravel backend is the authority on stored
 * data, but treating its responses as untrusted at the render boundary is
 * cheap insurance — a single misconfigured admin tool, a third-party drive
 * integration, or an S3 metadata mishap, and the SPA is the last line.
 */

const SAFE_SCHEMES = new Set(['http:', 'https:', 'mailto:', 'tel:']);

/**
 * Returns the input URL if its scheme is on the allow-list, otherwise
 * `undefined`. Use as `<a href={safeHref(server.url)}>`; React drops the
 * attribute when href is undefined, so a blocked URL renders as plain text.
 *
 * Relative paths (`/foo`, `foo/bar`) and protocol-relative (`//host/...`)
 * are passed through — same-origin-or-better, no scheme to filter.
 */
export function safeHref(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (trimmed === '') return undefined;
  // Relative or root-relative — no scheme, no risk.
  if (trimmed.startsWith('/') || trimmed.startsWith('?') || trimmed.startsWith('#')) {
    return trimmed;
  }
  // Protocol-relative — inherits page scheme (http/https only on the web).
  if (trimmed.startsWith('//')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    return SAFE_SCHEMES.has(parsed.protocol) ? trimmed : undefined;
  } catch {
    // Not parseable as absolute URL — treat as a relative path.
    return trimmed;
  }
}

/**
 * Strict E.164-ish phone normalizer for messaging deep-links (WhatsApp,
 * tel:, sms:). Strips everything but digits and an optional leading `+`.
 * Returns `null` if no digits remain — caller should bail in that case
 * rather than build a malformed URL.
 */
export function safePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');
  return /\d/.test(cleaned) ? cleaned : null;
}
