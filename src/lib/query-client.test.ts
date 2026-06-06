import { describe, expect, it, vi, beforeEach } from 'vitest';

// Spy on captureError; keep the real isExpectedApiError so the filter is genuinely exercised.
const captureError = vi.hoisted(() => vi.fn());
vi.mock('@/lib/monitoring', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/monitoring')>()),
  captureError,
}));

import { MutationObserver } from '@tanstack/react-query';
import { queryClient, reportQueryError } from './query-client';
import { ApiError } from './api';

const apiError = (status: number) =>
  Object.assign(Object.create(ApiError.prototype), { status }) as InstanceType<typeof ApiError>;

beforeEach(() => captureError.mockClear());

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
});
