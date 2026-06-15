import { QueryClient, QueryCache, MutationCache } from '@tanstack/react-query';
import { ApiError } from './api';
import { captureError, isExpectedApiError } from './monitoring';

// Report a failed query/mutation to monitoring. React Query catches these
// errors internally — they never surface as an "unhandled rejection" — so
// without this hook every failed save/load is invisible to Sentry. Context is
// kept PII-free: the feature name + status only, NEVER the params (a query key
// can carry patient ids / search terms). Expected outcomes (401/403/422/429)
// are skipped as noise.
export function reportQueryError(
  error: unknown,
  source: { kind: 'query' | 'mutation'; feature: unknown },
): void {
  if (isExpectedApiError(error)) return;
  captureError(error, {
    kind: source.kind,
    feature: typeof source.feature === 'string' ? source.feature : undefined,
    status: error instanceof ApiError ? error.status : undefined,
  });
}

// Statuses that won't change on a retry, so retrying only wastes a round-trip:
// auth (401), authz (403), not-found (404), validation (422), and throttle (429
// — the server is explicitly asking us to back off, so we never hammer it).
const NON_RETRIABLE_STATUSES = new Set([401, 403, 404, 422, 429]);

/** Up to 3 retries (4 attempts total) for a transient failure. */
export const MAX_QUERY_RETRIES = 3;

// The crm3 ↔ api path from Pakistan stalls intermittently (TLS / transit
// jitter — see project_crm3_prod_slowness). A read that would have succeeded on
// a second try otherwise surfaces as a hard "Failed to fetch", a broken screen,
// AND a Sentry alert. So retry transient failures — a network drop (fetch
// rejects: not an ApiError) or a 5xx/408 — a few times before giving up.
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && NON_RETRIABLE_STATUSES.has(error.status)) return false;
  return failureCount <= MAX_QUERY_RETRIES;
}

// Jittered exponential backoff: ~0.7s, ~1.4s, ~2.8s (±25%), capped at 6s. The
// first retry is quick so a one-off blip recovers before the operator notices;
// later retries stretch the window to ~5s to ride out the common 1–4s stalls.
// Jitter spreads the retries when a single network event trips many tabs at
// once, so they don't all re-hit the saturated link in lockstep.
export function queryRetryDelay(failureCount: number): number {
  const base = Math.min(700 * 2 ** (failureCount - 1), 6000);
  return Math.round(base * (0.75 + Math.random() * 0.5));
}

// A query may declare API statuses it treats as an expected outcome — not a bug
// — via `meta.expectedStatuses` (e.g. the treatment-invoice price lookup 404ing
// because the picked service was deleted out from under it). Those are handled
// in the UI, so they're kept out of monitoring instead of reading as crashes.
export function isMetaExpected(
  error: unknown,
  meta: Record<string, unknown> | undefined,
): boolean {
  const expected = meta?.expectedStatuses;
  return (
    Array.isArray(expected) &&
    error instanceof ApiError &&
    expected.includes(error.status)
  );
}

export const queryClient = new QueryClient({
  // Global error reporting for EVERY failed query/mutation (see reportQueryError).
  queryCache: new QueryCache({
    onError: (error, query) => {
      if (isMetaExpected(error, query.meta)) return;
      reportQueryError(error, { kind: 'query', feature: query.queryKey?.[0] });
    },
  }),
  mutationCache: new MutationCache({
    onError: (error, _vars, _ctx, mutation) =>
      reportQueryError(error, { kind: 'mutation', feature: mutation.options.mutationKey?.[0] }),
  }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      retry: shouldRetryQuery,
      retryDelay: queryRetryDelay,
      refetchOnWindowFocus: false,
    },
    // Writes are never auto-retried — a network failure mid-POST may have
    // already committed server-side; a blind retry risks a double-charge.
    mutations: {
      retry: false,
    },
  },
});

// Management Dashboard metrics barely move minute-to-minute, and the Overview
// tab fires ~10 of them at once. A 5-min freshness window keeps tab round-trips
// instant instead of triggering a refetch storm. Keyed on the shared ['md', …]
// prefix every dashboard query uses; panels needing fresher data still override.
queryClient.setQueryDefaults(['md'], {
  staleTime: 5 * 60_000,
  gcTime: 30 * 60_000,
});
