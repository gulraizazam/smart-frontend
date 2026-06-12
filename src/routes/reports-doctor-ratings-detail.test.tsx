// Asia/Karachi (UTC+5) so the local-vs-UTC day boundary is exercised.
process.env.TZ = 'Asia/Karachi';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';

/**
 * The Doctor Ratings Report (the routed `/reports/feedback-detail` page) must
 * (1) default to a window that INCLUDES today, and (2) render each doctor name
 * as a link into the breakdown, carrying the report's date range so the detail
 * page is scoped to the same window. The api + cross-cutting hooks are mocked
 * so this stays a unit test.
 */

const fetchReport = vi.fn();
vi.mock('@/lib/reports/doctor-ratings-detail-api', () => ({
  fetchDoctorRatingsDetailFilters: vi.fn().mockResolvedValue({ locations: [], doctors: [], services: [] }),
  fetchDoctorsForCentres: vi.fn().mockResolvedValue([]),
  fetchDoctorRatingsDetailReport: (...args: unknown[]) => fetchReport(...args),
  buildDateRange: (from: string, to: string) => `${from} - ${to}`,
  buildDoctorRatingsDetailExportBody: (p: unknown) => p,
}));
vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({ has: () => true, hasAny: () => true, list: [] }),
}));
vi.mock('@/lib/use-centre-filter-state', () => ({
  useCentreFilterState: () => ({ centreIds: [], setCentreIds: vi.fn(), centresLocked: false }),
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const downloadBlob = vi.fn().mockResolvedValue(undefined);
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  downloadBlob: (...args: unknown[]) => downloadBlob(...args),
}));

import DoctorRatingsDetailPage, { defaultDateRange } from './reports-doctor-ratings-detail';

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <DoctorRatingsDetailPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('defaultDateRange (Asia/Karachi, UTC+5)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('ends on the local today (window includes today)', () => {
    vi.useFakeTimers();
    // 2026-06-08 21:00 UTC == 2026-06-09 02:00 Karachi → local today = 2026-06-09.
    vi.setSystemTime(new Date('2026-06-08T21:00:00Z'));
    expect(defaultDateRange()).toEqual({ from: '2026-05-11', to: '2026-06-09' });
  });
});

describe('DoctorRatingsDetailPage', () => {
  beforeEach(() => {
    fetchReport.mockReset();
    fetchReport.mockResolvedValue({
      rows: [
        { doctor_id: 7, doctor: 'Dr Test', service_id: null, service: null, avg_rating: 8, total_feedbacks: 3 },
      ],
      stats: { total_feedbacks: 3, overall_avg_rating: 8, best_rated: null, worst_rated: null },
      meta: { grouping: 'doctor', count: 1, elapsed_ms: 1 },
    });
  });

  it('renders the doctor name as a link that carries the date range', async () => {
    renderPage();

    const link = await screen.findByRole('link', { name: /breakdown for Dr Test/i });
    const href = link.getAttribute('href') ?? '';
    expect(href).toMatch(/^\/reports\/feedbacks\/7\?from=.+&to=.+$/);
  });

  // Without an explicit filename, downloadBlob falls back to `download.bin`
  // because the browser can't read the server's Content-Disposition header
  // (not CORS-exposed in prod). Each export must name its own file.
  it('exports Excel with an .xlsx filename, not a .bin fallback', async () => {
    downloadBlob.mockClear();
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: /Excel/i }));

    expect(downloadBlob).toHaveBeenCalledWith(
      'POST',
      '/api/reports/doctor-ratings-detail/export',
      expect.anything(),
      'doctor-ratings.xlsx',
    );
  });

  it('exports PDF with a .pdf filename, not a .bin fallback', async () => {
    downloadBlob.mockClear();
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: /PDF/i }));

    expect(downloadBlob).toHaveBeenCalledWith(
      'POST',
      '/api/reports/doctor-ratings-detail/export',
      expect.anything(),
      'doctor-ratings.pdf',
    );
  });
});
