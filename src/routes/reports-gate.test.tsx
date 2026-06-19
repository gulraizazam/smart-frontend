import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { ComponentType } from 'react';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';

/**
 * Pins the report-page permission repoint from the 2026-06-19 QA (#16): the
 * Appointments and Activity-Logs report pages used to gate on slugs that do NOT
 * exist in the catalog (`appointments_reports_manage`, `activity_logs_manage`),
 * so granting the real permission never revealed them. They now gate on the
 * real catalog slugs (`appointment_reports_manage`, `activity_logs_report`).
 *
 * Teeth: revert a page's `canView` to the legacy slug and that case goes red —
 * a user holding ONLY the legacy slug would wrongly see the report again.
 */
const hasMock = vi.fn();

vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({ has: hasMock, hasAny: () => false, list: [] }),
}));
vi.mock('@/lib/use-centre-filter-state', () => ({
  useCentreFilterState: () => ({ centreIds: [], setCentreIds: vi.fn(), centresLocked: false }),
}));
vi.mock('@/lib/api', () => ({
  ApiError: class ApiError extends Error {},
  downloadBlob: vi.fn(),
  api: { get: vi.fn().mockResolvedValue({}), post: vi.fn().mockResolvedValue({}) },
}));
vi.mock('@/lib/toast', () => ({
  toast: { info: vi.fn(), error: vi.fn(), success: vi.fn() },
}));

import AppointmentsReportPage from './reports-appointments';
import ActivityLogsReportPage from './reports-activity-logs';

function renderPage(Page: ComponentType) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <Page />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Report pages gate on the real catalog slug', () => {
  beforeEach(() => hasMock.mockReset());

  // canView=false short-circuits before the filter components render, so these
  // need no heavy mocks. Teeth: revert canView to the legacy slug and the mock
  // (which grants ONLY the legacy slug) flips canView true → the page renders
  // instead of the no-permission card → red.
  it('hides Appointments when the user holds only the legacy slug', () => {
    hasMock.mockImplementation((s: string) => s === 'appointments_reports_manage');
    renderPage(AppointmentsReportPage);
    expect(screen.getByText(/don't have permission/i)).toBeInTheDocument();
  });

  it('hides Activity Logs when the user holds only the legacy slug', () => {
    hasMock.mockImplementation((s: string) => s === 'activity_logs_manage');
    renderPage(ActivityLogsReportPage);
    expect(screen.getByText(/don't have permission/i)).toBeInTheDocument();
  });
});
