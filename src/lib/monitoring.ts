import { ApiError } from '@/lib/api';

/**
 * Error-monitoring shim — the @sentry/* packages were removed. This module
 * keeps the same public surface (initMonitoring, captureError, redactPii,
 * isExpectedApiError, wrapCreateBrowserRouter, isMonitoringActive) so callers
 * (main.tsx, error boundaries, query-client) don't have to change, but nothing
 * is sent anywhere. Reintroducing monitoring later means swapping this file's
 * implementations back in — no callsite changes.
 */

// PII that must NEVER leave the browser (medical/clinic data). Applied in order:
// CNIC (13 digits) first, then email, then PK phone — so a redacted CNIC can't
// be re-matched by the phone rule.
const PII_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b\d{13}\b/g, '[cnic]'],
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]'],
  [/(?<!\d)(?:\+?92|0)\d{9,10}(?!\d)/g, '[phone]'],
];

/** Replace CNIC / email / phone with a tag. Kept useful for local logging. */
export function redactPii(value: string): string {
  return PII_PATTERNS.reduce((s, [re, tag]) => s.replace(re, tag), value);
}

/** Always false — no client is configured. */
export function isMonitoringActive(): boolean {
  return false;
}

/** Expected API outcomes, not bugs: 401 expiry, 403 authz, 419 CSRF/session expiry, 422 validation, 429 throttle. */
export function isExpectedApiError(error: unknown): boolean {
  return error instanceof ApiError && [401, 403, 419, 422, 429].includes(error.status);
}

// Test seams — kept as identity/no-op so existing tests still import them.
export const __beforeSend = <T>(event: T, _hint: unknown): T | null => event;
export const __beforeBreadcrumb = <T>(crumb: T): T | null => crumb;

// Router wrapper — no-op identity so main.tsx can keep the same call shape.
export const wrapCreateBrowserRouter = <T>(fn: T): T => fn;

/** No-op. Kept for API compatibility with the previous Sentry-backed version. */
export function initMonitoring(): void {
  // intentionally empty
}

/** No-op. Kept for API compatibility. */
export function captureError(_error: unknown, _context?: Record<string, unknown>): void {
  // intentionally empty
}
