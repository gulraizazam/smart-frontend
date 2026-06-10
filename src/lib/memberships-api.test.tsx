import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Pins the membership consumption hook: it hits
 * GET /api/memberships/{id}/consumption, and stays disabled (no fetch) for a
 * null id (closed dialog).
 */

const apiGet = vi.fn();
vi.mock('@/lib/api', () => ({
  api: { get: (...args: unknown[]) => apiGet(...args) },
}));

import { useMembershipConsumption } from './memberships-api';

function wrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

describe('useMembershipConsumption', () => {
  beforeEach(() => {
    apiGet.mockReset();
  });

  it('fetches the consumption endpoint for a membership id', async () => {
    apiGet.mockResolvedValue({ membership_code: 'G1', services: [] });

    const { result } = renderHook(() => useMembershipConsumption(7), { wrapper: wrapper() });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(apiGet).toHaveBeenCalledWith('/api/memberships/7/consumption');
  });

  it('does not fetch when the id is null (dialog closed)', () => {
    renderHook(() => useMembershipConsumption(null), { wrapper: wrapper() });
    expect(apiGet).not.toHaveBeenCalled();
  });
});
