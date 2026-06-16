import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';

/**
 * Pins the treatments list rows-per-page choices. The SPA datatable offers
 * 200 as the largest page size (paired with the backend cap raise in
 * TreatmentController), so the shared pagination strip must receive
 * `[10, 25, 50, 100, 200]` — not the default `[10, 25, 50, 100]`. Goes red
 * if the `pageSizeOptions` prop is dropped from the call site.
 */

let capturedPageSizeOptions: ReadonlyArray<number> | undefined;

vi.mock('@/components/ui/data-table-pagination', () => ({
  DEFAULT_PAGE_SIZE_OPTIONS: [10, 25, 50, 100],
  DataTablePagination: (props: { pageSizeOptions?: ReadonlyArray<number> }) => {
    capturedPageSizeOptions = props.pageSizeOptions;
    return <div data-testid="pagination" />;
  },
}));

const ROW = {
  id: 1,
  patient_id: null,
  name: 'Test Patient',
  patient: null,
  doctor: null,
  phone: null,
  appointment_status: null,
  scheduled_at: null,
  has_children: false,
};

vi.mock('@/lib/treatments-api', () => ({
  treatmentsApi: {
    list: vi.fn(() => Promise.resolve({ data: [ROW], meta: { total: 1, last_page: 1 } })),
    remove: vi.fn(),
  },
}));
vi.mock('@/lib/lookups', () => ({
  useAllAppointmentStatuses: () => ({ data: [] }),
  useApplicationUsers: () => ({ data: [] }),
  useLocations: () => ({ data: [] }),
}));
vi.mock('@/lib/orders-api', () => ({
  useDoctorsWithFDM: () => ({ data: { users: [] } }),
}));
vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({ has: () => true, hasAny: () => true, list: [] }),
}));
vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
// Isolate the page from heavy child surfaces (each has its own spec).
vi.mock('@/components/ui/patient-cell', () => ({ PatientCell: () => null }));
vi.mock('@/components/ui/date-time-cell', () => ({ DateTimeCell: () => null }));
vi.mock('@/components/treatments/treatment-schedule-dialog', () => ({ TreatmentScheduleDialog: () => null }));
vi.mock('@/components/treatments/treatment-status-dialog', () => ({ TreatmentStatusDialog: () => null }));
vi.mock('@/components/treatments/treatment-detail-dialog', () => ({ TreatmentDetailDialog: () => null }));
vi.mock('@/components/treatments/treatment-sms-logs-dialog', () => ({ TreatmentSmsLogsDialog: () => null }));
vi.mock('@/components/treatments/treatment-invoice-dialog', () => ({ TreatmentInvoiceDialog: () => null }));
vi.mock('@/components/treatments/treatment-resource-calendar', () => ({ TreatmentResourceCalendar: () => null }));
vi.mock('@/components/treatments/treatment-form-dialog', () => ({ TreatmentFormDialog: () => null }));
vi.mock('@/components/treatments/treatment-feedback-dialog', () => ({ TreatmentFeedbackDialog: () => null }));

import TreatmentsPage from './treatments';

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <TreatmentsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  capturedPageSizeOptions = undefined;
});

describe('Treatments list — page sizes', () => {
  it('offers 200 as a rows-per-page option', async () => {
    renderPage();
    await waitFor(() => expect(capturedPageSizeOptions).toBeDefined());
    expect(capturedPageSizeOptions).toContain(200);
  });
});
