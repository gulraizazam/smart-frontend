import * as Sentry from '@sentry/react';
import { useEffect } from 'react';
import {
  createRoutesFromChildren,
  matchRoutes,
  useLocation,
  useNavigationType,
} from 'react-router';
import { ApiError } from '@/lib/api';

declare const __APP_COMMIT__: string;

const env = import.meta.env;
const DSN = env.VITE_SENTRY_DSN as string | undefined;

// PII that must NEVER leave the browser (medical/clinic data). Applied in order:
// CNIC (13 digits) first, then email, then PK phone — so a redacted CNIC can't
// be re-matched by the phone rule.
const PII_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b\d{13}\b/g, '[cnic]'],
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]'],
  [/(?<!\d)(?:\+?92|0)\d{9,10}(?!\d)/g, '[phone]'],
];

/** Replace CNIC / email / phone with a tag so PII never reaches Sentry. */
export function redactPii(value: string): string {
  return PII_PATTERNS.reduce((s, [re, tag]) => s.replace(re, tag), value);
}

/** True once init() has actually run with a DSN. */
export function isMonitoringActive(): boolean {
  return Boolean(Sentry.getClient());
}

/** Expected API outcomes, not bugs: 401 expiry, 403 authz, 419 CSRF/session expiry, 422 validation, 429 throttle. */
export function isExpectedApiError(error: unknown): boolean {
  return error instanceof ApiError && [401, 403, 419, 422, 429].includes(error.status);
}

function stripQuery(url: string | undefined): string | undefined {
  if (!url) return url;
  const i = url.indexOf('?');
  return i === -1 ? url : url.slice(0, i);
}

// The PII + noise gate. Exported (prefixed) for unit tests.
function scrubEvent(event: Sentry.ErrorEvent, hint: Sentry.EventHint): Sentry.ErrorEvent | null {
  // Expected outcomes, not bugs — pure noise.
  if (isExpectedApiError(hint.originalException)) return null;

  if (event.request) {
    event.request.url = stripQuery(event.request.url);
    delete event.request.cookies;
    delete event.request.data;
    const headers = event.request.headers;
    if (headers) {
      delete headers.Authorization;
      delete headers['X-XSRF-TOKEN'];
    }
  }
  if (event.message) event.message = redactPii(event.message);
  for (const ex of event.exception?.values ?? []) {
    if (ex.value) ex.value = redactPii(ex.value);
  }
  return event;
}

function scrubBreadcrumb(crumb: Sentry.Breadcrumb): Sentry.Breadcrumb | null {
  if (crumb.data && typeof crumb.data.url === 'string') {
    crumb.data.url = stripQuery(crumb.data.url) ?? crumb.data.url;
  }
  if (crumb.message) crumb.message = redactPii(crumb.message);
  return crumb;
}

// Test seams + the router wrapper used by main.tsx.
export { scrubEvent as __beforeSend, scrubBreadcrumb as __beforeBreadcrumb };
export const wrapCreateBrowserRouter = Sentry.wrapCreateBrowserRouterV7;

/**
 * Initialise error monitoring + light tracing. **NO-OP without VITE_SENTRY_DSN**,
 * so dev / local / test / CI and any pre-DSN production build all do nothing.
 * Call once before the React tree renders — it installs the global
 * `window.onerror` + `unhandledrejection` handlers, covering async/promise and
 * non-React errors the error boundary can't see.
 */
export function initMonitoring(): void {
  if (!DSN) return;
  Sentry.init({
    dsn: DSN,
    environment: (env.VITE_SENTRY_ENV as string | undefined) ?? env.MODE,
    release: __APP_COMMIT__,
    sendDefaultPii: false,
    integrations: [
      Sentry.reactRouterV7BrowserTracingIntegration({
        useEffect,
        useLocation,
        useNavigationType,
        createRoutesFromChildren,
        matchRoutes,
      }),
    ],
    tracesSampleRate: Number(env.VITE_SENTRY_TRACES_RATE ?? 0.1),
    // Session replay fully OFF — it would capture patient screens.
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
    ignoreErrors: [
      'ResizeObserver loop limit exceeded',
      'ResizeObserver loop completed with undelivered notifications',
    ],
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  });
}

/** Report a handled/swallowed error explicitly. No-op until init has run. */
export function captureError(error: unknown, context?: Record<string, unknown>): void {
  if (!isMonitoringActive()) return;
  Sentry.captureException(error, context ? { extra: context } : undefined);
}
