import { afterEach, describe, expect, it, vi } from 'vitest';

import { fetchCashFlowSnapshot, fetchFdmBranches } from './cashflow-api';
import { api } from './api';

// cashflow-api.ts does `import { api } from './api'`. Mock only the network
// surface (api.get); everything else in the module stays real.
vi.mock('./api', async (importActual) => {
  const actual = await importActual<typeof import('./api')>();
  return { ...actual, api: { ...actual.api, get: vi.fn() } };
});

const mockGet = vi.mocked(api.get);
const emptyVendors = { total_outstanding: 0, count_outstanding: 0, top: [] };

afterEach(() => vi.clearAllMocks());

describe('fetchCashFlowSnapshot', () => {
  it('degrades a null envelope to an empty snapshot (no crash on data.summary)', async () => {
    // Regression: the slim endpoint can return an empty/null body for a window
    // (or an upstream strips it). The panel guards `summary?.`, so a null
    // summary must render blank rather than throw on `data.summary` of null.
    mockGet.mockResolvedValueOnce(null as never);

    const snap = await fetchCashFlowSnapshot();

    expect(snap).toEqual({
      summary: null,
      pools: [],
      daily_trend: [],
      vendors: emptyVendors,
    });
  });

  it('defaults every missing section when the payload is a partial object', async () => {
    mockGet.mockResolvedValueOnce({} as never);

    const snap = await fetchCashFlowSnapshot();

    expect(snap.summary).toBeNull();
    expect(snap.pools).toEqual([]);
    expect(snap.daily_trend).toEqual([]);
    expect(snap.vendors).toEqual(emptyVendors);
  });

  it('passes a populated snapshot through unchanged', async () => {
    const payload = {
      summary: { sentinel: 'summary' },
      pools: [{ sentinel: 'pool' }],
      daily_trend: [{ sentinel: 'day' }],
      vendors: { total_outstanding: 5, count_outstanding: 1, top: [] },
    };
    mockGet.mockResolvedValueOnce(payload as never);

    // Cast to a loose record: this test pins pass-through identity/shape, not
    // the full CashFlow* types (which the populated payload only stubs).
    const snap = (await fetchCashFlowSnapshot()) as Record<string, unknown>;

    expect(snap.summary).toBe(payload.summary);
    expect(snap.pools).toBe(payload.pools);
    expect(snap.daily_trend).toBe(payload.daily_trend);
    expect(snap.vendors).toBe(payload.vendors);
  });

  it('forwards the AbortSignal to the api layer', async () => {
    mockGet.mockResolvedValueOnce(null as never);
    const controller = new AbortController();

    await fetchCashFlowSnapshot(controller.signal);

    expect(mockGet).toHaveBeenCalledWith('/api/cashflow/dashboard/snapshot', {
      signal: controller.signal,
    });
  });
});

describe('fetchFdmBranches', () => {
  it('reads the dashboard filter-branches endpoint, NOT the cash-gated one', async () => {
    // The branch list is self-scoped user data (your own assigned centres).
    // It must be gated by dashboard access, not `cashflow.fdm.view` — else
    // turning the FDM cash panel off blanks the whole dashboard as
    // "No branches assigned". Pin the endpoint: reverting to
    // `/api/cashflow/fdm/data?branches_only=1` fails this test.
    mockGet.mockResolvedValueOnce({ branches: [{ id: 3, name: 'Bahadurabad' }] } as never);
    const controller = new AbortController();

    const branches = await fetchFdmBranches(controller.signal);

    expect(mockGet).toHaveBeenCalledWith('/api/management-dashboard/filter-branches', {
      signal: controller.signal,
    });
    expect(branches).toEqual([{ id: 3, name: 'Bahadurabad' }]);
  });

  it('degrades a missing branches array to an empty list', async () => {
    mockGet.mockResolvedValueOnce({} as never);

    await expect(fetchFdmBranches()).resolves.toEqual([]);
  });
});
