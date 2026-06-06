import { afterEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/lib/api';
import { fetchDoctorCollectedLedger, fetchDoctorCollectedReport } from './upselling-api';

// Stub only the network surface; keep ApiError/downloadBlob real.
vi.mock('@/lib/api', async (importActual) => {
  const actual = await importActual<typeof import('@/lib/api')>();
  return {
    ...actual,
    api: { ...actual.api, get: vi.fn().mockResolvedValue({}), post: vi.fn().mockResolvedValue({ rows: [] }) },
  };
});

const post = vi.mocked(api.post);

afterEach(() => vi.clearAllMocks());

describe('upsell-collected api client', () => {
  it('posts month + centres to the collected endpoint', async () => {
    await fetchDoctorCollectedReport({ location_id: [1, 2], month: '2026-05' });

    expect(post).toHaveBeenCalledTimes(1);
    const [url, body] = post.mock.calls[0];
    expect(url).toBe('/api/reports/upselling/collected');
    expect(body).toEqual({ location_id: [1, 2], month: '2026-05' });
  });

  it('omits an empty centres array from the body', async () => {
    await fetchDoctorCollectedReport({ location_id: [], month: '2026-05' });

    expect(post.mock.calls[0][1]).toEqual({ month: '2026-05' });
  });

  it('hits the per-doctor ledger endpoint with the doctor id in the path', async () => {
    await fetchDoctorCollectedLedger(42, { location_id: [3], month: '2026-06' });

    const [url, body] = post.mock.calls[0];
    expect(url).toBe('/api/reports/upselling/collected/42/ledger');
    expect(body).toEqual({ location_id: [3], month: '2026-06' });
  });
});
