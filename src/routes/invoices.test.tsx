import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';

/**
 * Pins the Invoices list search box: it is the unified `q` search (same
 * engine as Plans / Treatments / Consultations) — typing a name, phone,
 * client ID or invoice number sends a single `q` query param. It must NOT
 * be the old patient-only picker that set `patient_id`.
 */

const { apiGetMock } = vi.hoisted(() => ({
  apiGetMock: vi.fn<(url: string) => Promise<unknown>>(),
}));

vi.mock('@/lib/api', () => ({
  api: { get: apiGetMock, post: vi.fn() },
  ApiError: class ApiError extends Error {},
}));
vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({ has: () => true, hasAny: () => true, list: [] }),
}));
vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
// Isolate the page — the detail dialog has its own spec and its own queries.
vi.mock('@/components/invoices/invoice-detail-dialog', () => ({
  InvoiceDetailDialog: () => null,
}));

import InvoicesPage from './invoices';

const EMPTY_LIST = {
  items: [],
  meta: { total: 0, last_page: 1, current_page: 1, per_page: 25 },
};

function invoiceCallUrls(): string[] {
  return apiGetMock.mock.calls
    .map(([url]) => String(url))
    .filter((url) => url.startsWith('/api/invoices'));
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <InvoicesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  apiGetMock.mockReset();
  apiGetMock.mockImplementation((url: string) => {
    if (url.startsWith('/api/centres/dropdown')) return Promise.resolve([]);
    if (url.startsWith('/api/locations/create')) return Promise.resolve({ services: [] });
    if (url.startsWith('/api/invoices')) return Promise.resolve(EMPTY_LIST);
    return Promise.resolve({});
  });
});

describe('Invoices list search', () => {
  it('sends the typed text as the unified `q` param, not patient_id', async () => {
    renderPage();

    // Initial load fires without a search term.
    await waitFor(() => expect(invoiceCallUrls().length).toBeGreaterThan(0));
    expect(invoiceCallUrls().every((url) => !url.includes('q='))).toBe(true);

    await userEvent.type(screen.getByLabelText('Search invoices'), '3077168463');

    await waitFor(() => {
      expect(
        invoiceCallUrls().some((url) => /[?&]q=3077168463(&|$)/.test(url)),
      ).toBe(true);
    });
    // The old patient-only picker param must be gone.
    expect(invoiceCallUrls().every((url) => !url.includes('patient_id='))).toBe(true);
  });
});
