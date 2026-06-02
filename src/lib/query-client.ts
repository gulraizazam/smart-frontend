import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './api';

export const queryClient = new QueryClient({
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
