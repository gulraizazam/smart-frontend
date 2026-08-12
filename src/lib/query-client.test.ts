import { describe, expect, it } from 'vitest';
import {
  queryClient,
  shouldRetryQuery,
  queryRetryDelay,
  MAX_QUERY_RETRIES,
} from './query-client';
import { ApiError } from './api';

const apiError = (status: number) =>
  Object.assign(Object.create(ApiError.prototype), { status }) as InstanceType<typeof ApiError>;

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
