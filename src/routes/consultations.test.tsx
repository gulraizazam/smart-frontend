import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';

/**
 * Pins the consultations list rows-per-page choices. The SPA datatable
 * offers 200 as the largest page size (paired with the backend cap raise
 * in ConsultancyController), so the shared pagination strip must receive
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

vi.mock('@/lib/consultations-api', () => ({
  consultationsApi: {
    list: vi.fn(() => Promise.resolve({ data: [ROW], meta: { total: 1, last_page: 1 } })),
    remove: vi.fn(),
  },
}));
vi.mock('@/lib/lookups', () => ({
  useAllAppointmentStatuses: () => ({ data: [] }),
  useApplicationUsers: () => ({ data: [] }),
  useLocations: () => ({ data: [] }),
  useServiceCategories: () => ({ data: [] }),
}));
vi.mock('@/lib/orders-api', () => ({
  useDoctorsWithFDM: () => ({ data: { users: [] } }),
}));
// Mutable permission gate so individual tests can model a CSR (edit but
// no invoice.create) vs. a fully-privileged user.
const perm = vi.hoisted(() => ({ has: (_gate: string): boolean => true }));
vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({ has: perm.has, hasAny: () => true, list: [] }),
}));
vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
// Isolate the page from heavy child surfaces (each has its own spec).
vi.mock('@/components/ui/patient-cell', () => ({ PatientCell: () => null }));
vi.mock('@/components/ui/date-time-cell', () => ({ DateTimeCell: () => null }));
vi.mock('@/components/consultations/consultation-schedule-dialog', () => ({ ConsultationScheduleDialog: () => null }));
vi.mock('@/components/consultations/consultation-status-dialog', () => ({ ConsultationStatusDialog: () => null }));
// Capture the props the route wires into the detail dialog (shared by the
// list AND the calendar view) so we can pin its permission gating.
const detail = vi.hoisted(() => ({ props: undefined as undefined | { onPrintInvoice?: unknown; onEdit?: unknown } }));
vi.mock('@/components/consultations/consultation-detail-dialog', () => ({
  ConsultationDetailDialog: (props: { onPrintInvoice?: unknown; onEdit?: unknown }) => {
    detail.props = props;
    return null;
  },
}));
vi.mock('@/components/consultations/consultation-form-dialog', () => ({ ConsultationFormDialog: () => null }));
vi.mock('@/components/consultations/consultation-sms-logs-dialog', () => ({ ConsultationSmsLogsDialog: () => null }));
vi.mock('@/components/consultations/consultation-activity-dialog', () => ({ ConsultationActivityDialog: () => null }));
vi.mock('@/components/consultations/consultation-resource-calendar', () => ({ ConsultationResourceCalendar: () => null }));
vi.mock('@/components/consultations/consultation-invoice-dialog', () => ({ ConsultationInvoiceDialog: () => null }));

import ConsultationsPage from './consultations';

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ConsultationsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  capturedPageSizeOptions = undefined;
  detail.props = undefined;
  perm.has = () => true;
});

describe('Consultations list — page sizes', () => {
  it('offers 200 as a rows-per-page option', async () => {
    renderPage();
    await waitFor(() => expect(capturedPageSizeOptions).toBeDefined());
    expect(capturedPageSizeOptions).toContain(200);
  });
});

describe('Consultations — detail dialog invoice gating', () => {
  // The detail dialog opens from both the list row and the calendar
  // record. "Print invoice" must follow the same gate as the list-row
  // invoice icon (consultations.invoice.create), NOT the edit gate —
  // a CSR with edit but no invoice permission could otherwise print an
  // invoice from the calendar modal.
  it('withholds onPrintInvoice when the user lacks invoice.create (CSR case)', async () => {
    // CSR: can edit, cannot create invoices.
    perm.has = (gate: string) => gate !== 'consultations.invoice.create';
    renderPage();
    await waitFor(() => expect(detail.props).toBeDefined());
    expect(detail.props?.onPrintInvoice).toBeUndefined();
    // Edit affordance still wired — confirms the gate is invoice-specific.
    expect(typeof detail.props?.onEdit).toBe('function');
  });

  it('wires onPrintInvoice when the user has invoice.create', async () => {
    perm.has = () => true;
    renderPage();
    await waitFor(() => expect(detail.props).toBeDefined());
    expect(typeof detail.props?.onPrintInvoice).toBe('function');
  });
});
