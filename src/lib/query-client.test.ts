import { describe, expect, it, vi, beforeEach } from 'vitest';

// Spy on captureError; keep the real isExpectedApiError so the filter is genuinely exercised.
const captureError = vi.hoisted(() => vi.fn());
vi.mock('@/lib/monitoring', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/monitoring')>()),
  captureError,
}));

import { MutationObserver } from '@tanstack/react-query';
import {
  queryClient,
  reportQueryError,
  shouldRetryQuery,
  queryRetryDelay,
  MAX_QUERY_RETRIES,
} from './query-client';
import { ApiError } from './api';

const apiError = (status: number) =>
  Object.assign(Object.create(ApiError.prototype), { status }) as InstanceType<typeof ApiError>;

beforeEach(() => captureError.mockClear());

describe('shouldRetryQuery — transient failures retry, deterministic ones do not', () => {
  // A network drop rejects with a plain Error/TypeError (no ApiError status),
  // which is exactly the "Failed to fetch" flood we want to ride out.
  it('retries a network failure up to the cap, then stops', () => {
    const netErr = new TypeError('Failed to fetch');
    expect(shouldRetryQuery(1, netErr)).toBe(true);
    expect(shouldRetryQuery(MAX_QUERY_RETRIES, netErr)).toBe(true);
    expect(shouldRetryQuery(MAX_QUERY_RETRIES + 1, netErr)).toBe(false);
  });

  it('retries transient server errors (5xx / 408)', () => {
    for (const s of [500, 502, 503, 408]) {
      expect(shouldRetryQuery(1, apiError(s))).toBe(true);
    }
  });

  it('never retries auth / authz / not-found / validation / throttle', () => {
    for (const s of [401, 403, 404, 422, 429]) {
      expect(shouldRetryQuery(1, apiError(s))).toBe(false);
    }
  });
});

describe('queryRetryDelay — jittered exponential backoff', () => {
  it('grows the window each attempt and caps it, staying within the jitter band', () => {
    // base = min(700 * 2^(n-1), 6000); returned value is base × [0.75, 1.25].
    const within = (n: number, base: number) => {
      const d = queryRetryDelay(n);
      expect(d).toBeGreaterThanOrEqual(Math.round(base * 0.75));
      expect(d).toBeLessThanOrEqual(Math.round(base * 1.25));
    };
    within(1, 700);
    within(2, 1400);
    within(3, 2800);
    within(10, 6000); // capped — never grows unbounded
  });
});

describe('queryClient management-dashboard defaults', () => {
  // The Overview tab fires ~10 ['md', …] queries; a 5-min freshness window
  // stops a refetch storm on every tab round-trip. Pin it so the default
  // can't silently regress to the global 30s.
  it('keeps md/* queries fresh for 5min (gc 30min)', () => {
    const defaults = queryClient.getQueryDefaults(['md']);
    expect(defaults.staleTime).toBe(5 * 60_000);
    expect(defaults.gcTime).toBe(30 * 60_000);
  });
});

describe('reportQueryError → monitoring', () => {
  it('skips expected ApiError statuses (no noise)', () => {
    for (const s of [401, 403, 422, 429]) {
      reportQueryError(apiError(s), { kind: 'query', feature: 'patients' });
    }
    expect(captureError).not.toHaveBeenCalled();
  });

  it('reports unexpected errors with PII-free context (feature + status only)', () => {
    reportQueryError(apiError(500), { kind: 'mutation', feature: 'plans' });
    expect(captureError).toHaveBeenCalledWith(expect.anything(), {
      kind: 'mutation',
      feature: 'plans',
      status: 500,
    });
    captureError.mockClear();
    reportQueryError(new Error('network down'), { kind: 'query', feature: 'leads' });
    expect(captureError).toHaveBeenCalledWith(expect.any(Error), {
      kind: 'query',
      feature: 'leads',
      status: undefined,
    });
  });

  it('drops a non-string feature so a PII-bearing query key never leaks', () => {
    reportQueryError(new Error('x'), { kind: 'query', feature: { search: 'John Doe' } });
    expect(captureError).toHaveBeenCalledWith(expect.any(Error), {
      kind: 'query',
      feature: undefined,
      status: undefined,
    });
  });
});

describe('global cache hooks fire reportQueryError', () => {
  it('captures a failed query via the QueryCache', async () => {
    await expect(
      queryClient.fetchQuery({
        queryKey: ['patients', 'list'],
        queryFn: () => {
          throw new Error('boom');
        },
        retry: false,
      }),
    ).rejects.toThrow('boom');
    expect(captureError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ kind: 'query', feature: 'patients' }),
    );
  });

  it('captures a failed mutation via the MutationCache', async () => {
    const observer = new MutationObserver(queryClient, {
      mutationKey: ['plans', 'save'],
      mutationFn: async () => {
        throw new Error('save failed');
      },
      retry: false,
    });
    await expect(observer.mutate()).rejects.toThrow('save failed');
    expect(captureError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ kind: 'mutation', feature: 'plans' }),
    );
  });

  // A query whose picked record can vanish (the treatment-invoice price lookup)
  // marks 404 as expected via meta.expectedStatuses — it's handled in the UI, so
  // it must NOT flood Sentry, while a 404 on a query WITHOUT that meta still does.
  it('skips a meta-expected status but still reports an un-flagged one', async () => {
    await expect(
      queryClient.fetchQuery({
        queryKey: ['treatments', 'price'],
        queryFn: () => Promise.reject(new ApiError('Package service not found.', 404)),
        meta: { expectedStatuses: [404] },
        retry: false,
      }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(captureError).not.toHaveBeenCalled();

    await expect(
      queryClient.fetchQuery({
        queryKey: ['treatments', 'other'],
        queryFn: () => Promise.reject(new ApiError('Gone', 404)),
        retry: false,
      }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(captureError).toHaveBeenCalledTimes(1);
  });
});
