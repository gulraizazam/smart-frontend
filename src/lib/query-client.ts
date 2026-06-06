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

export const queryClient = new QueryClient({
  // Global error reporting for EVERY failed query/mutation (see reportQueryError).
  queryCache: new QueryCache({
    onError: (error, query) =>
      reportQueryError(error, { kind: 'query', feature: query.queryKey?.[0] }),
  }),
  mutationCache: new MutationCache({
    onError: (error, _vars, _ctx, mutation) =>
      reportQueryError(error, { kind: 'mutation', feature: mutation.options.mutationKey?.[0] }),
  }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      retry: (failureCount, error) => {
        if (error instanceof ApiError) {
          // Don't retry auth, validation, or not-found.
          if ([401, 403, 404, 422].includes(error.status)) return false;
        }
        return failureCount < 2;
      },
      refetchOnWindowFocus: false,
    },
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
