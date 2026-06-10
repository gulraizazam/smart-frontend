import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';

/**
 * The doctor feedback detail (clicked from the Doctor Ratings report) must
 * carry the report's date window (?from/&to) into the breakdown fetch and show
 * it in the subtitle — it used to be all-time and ignored the filter. The api
 * module is mocked so this stays a pure unit.
 */

const fetchByService = vi.fn();
vi.mock('@/lib/reports/doctor-ratings-api', () => ({
  fetchDoctorFeedbackByService: (...args: unknown[]) => fetchByService(...args),
}));

vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({ has: () => true, hasAny: () => true, list: [] }),
}));

import DoctorFeedbackDetailPage from './reports-doctor-feedback-detail';

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/reports/feedbacks/:doctorId" element={<DoctorFeedbackDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('DoctorFeedbackDetailPage', () => {
  beforeEach(() => {
    fetchByService.mockReset();
    fetchByService.mockResolvedValue({
      doctor_id: 42,
      doctor_name: 'Dr Test',
      overall_avg_rating: 8,
      total_feedbacks: 3,
      services: [],
    });
  });

  it('passes the ?from/&to range to the breakdown fetch and drops the all-time label', async () => {
    renderAt('/reports/feedbacks/42?from=2026-05-01&to=2026-05-31');

    await waitFor(() => expect(fetchByService).toHaveBeenCalled());
    expect(fetchByService).toHaveBeenCalledWith(
      42,
      { from: '2026-05-01', to: '2026-05-31' },
      expect.anything(),
    );
    expect(await screen.findByText(/Feedback breakdown/)).toBeInTheDocument();
    expect(screen.queryByText(/all-time/)).toBeNull();
  });

  it('falls back to all-time when no range is present', async () => {
    renderAt('/reports/feedbacks/42');

    await waitFor(() => expect(fetchByService).toHaveBeenCalled());
    expect(fetchByService).toHaveBeenCalledWith(42, { from: null, to: null }, expect.anything());
    expect(await screen.findByText(/all-time/)).toBeInTheDocument();
  });
});
