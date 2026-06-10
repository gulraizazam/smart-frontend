import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiGet = vi.fn();
vi.mock('@/lib/api', () => ({
  api: { get: (...args: unknown[]) => apiGet(...args) },
}));

import { fetchDoctorFeedbackByService } from './doctor-ratings-api';

/**
 * The doctor feedback breakdown must carry the report's date window so the
 * detail page is scoped to the same range (it used to be all-time). Pin the
 * exact query string: both bounds present → date_from/date_to appended;
 * missing or partial → no params (server treats that as all-time).
 */
describe('fetchDoctorFeedbackByService', () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiGet.mockResolvedValue({ doctor_id: 42, services: [] });
  });

  it('appends the date range when both bounds are present', async () => {
    await fetchDoctorFeedbackByService(42, { from: '2026-05-01', to: '2026-05-31' });

    expect(apiGet).toHaveBeenCalledWith(
      '/api/reports/doctor-ratings/42/by-service?date_from=2026-05-01&date_to=2026-05-31',
      expect.anything(),
    );
  });

  it('omits the range when no dates are given (all-time)', async () => {
    await fetchDoctorFeedbackByService(42);

    expect(apiGet).toHaveBeenCalledWith(
      '/api/reports/doctor-ratings/42/by-service',
      expect.anything(),
    );
  });

  it('omits the range when only one bound is present', async () => {
    await fetchDoctorFeedbackByService(42, { from: '2026-05-01', to: null });

    expect(apiGet).toHaveBeenCalledWith(
      '/api/reports/doctor-ratings/42/by-service',
      expect.anything(),
    );
  });
});
