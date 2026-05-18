import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Pins the global "New order" capability: when no fixed vendor is
 * passed the dialog shows a required vendor picker (populated from
 * fetchVendors) and validates it; a fixed vendor skips the picker.
 */

const { fetchExpenseFormDataMock, fetchVendorsMock, recordVendorPurchaseMock } = vi.hoisted(
  () => ({
    fetchExpenseFormDataMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
    fetchVendorsMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
    recordVendorPurchaseMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  }),
);

vi.mock('@/lib/cashflow-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/cashflow-api')>('@/lib/cashflow-api');
  return {
    ...actual,
    fetchExpenseFormData: fetchExpenseFormDataMock,
    fetchVendors: fetchVendorsMock,
    recordVendorPurchase: recordVendorPurchaseMock,
  };
});
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { VendorPurchaseDialog } from './vendor-purchase-dialog';

function wrap(children: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

afterEach(() => {
  fetchExpenseFormDataMock.mockReset();
  fetchVendorsMock.mockReset();
  recordVendorPurchaseMock.mockReset();
});

function primeForm() {
  fetchExpenseFormDataMock.mockResolvedValue({
    branches: [{ id: 1, name: 'Main' }],
    has_period_locks: false,
  });
  fetchVendorsMock.mockResolvedValue({
    data: [
      { id: 7, name: 'Acme Supplies' },
      { id: 8, name: 'Globex' },
    ],
    meta: { current_page: 1, last_page: 1, per_page: 500, total: 2 },
  });
}

describe('VendorPurchaseDialog — global record order (no fixed vendor)', () => {
  it('renders a vendor picker from fetchVendors and a generic title', async () => {
    primeForm();
    render(wrap(<VendorPurchaseDialog mode="create" open onOpenChange={() => {}} />));

    expect(await screen.findByText('Acme Supplies')).toBeInTheDocument();
    expect(screen.getByText('Globex')).toBeInTheDocument();
    // Title (heading) — distinct from the now-identically-labelled
    // "New order" submit button.
    expect(screen.getByRole('heading', { name: 'New order' })).toBeInTheDocument();
    // Drive-URL input retired; receipts now go through the drop-zone.
    expect(screen.queryByPlaceholderText(/drive\.google\.com/i)).toBeNull();
    expect(screen.getByText('Invoice / receipt')).toBeInTheDocument();
  });

  it('requires a vendor on submit', async () => {
    const user = userEvent.setup();
    primeForm();
    render(wrap(<VendorPurchaseDialog mode="create" open onOpenChange={() => {}} />));

    await screen.findByText('Acme Supplies');
    // Dirty the form so the submit button enables (no-changes guard).
    await user.type(screen.getByPlaceholderText(/Medical consumables/i), 'Some supplies');
    await user.click(screen.getByRole('button', { name: /New order/i }));
    expect(await screen.findByText('Pick a vendor')).toBeInTheDocument();
    expect(recordVendorPurchaseMock).not.toHaveBeenCalled();
  });
});

describe('VendorPurchaseDialog — fixed vendor', () => {
  it('skips the picker and names the vendor in the title', async () => {
    primeForm();
    render(
      wrap(
        <VendorPurchaseDialog
          mode="create"
          vendor={{ id: 7, name: 'Acme Supplies' }}
          open
          onOpenChange={() => {}}
        />,
      ),
    );

    expect(await screen.findByText(/New order — Acme Supplies/)).toBeInTheDocument();
    // No vendor picker when the vendor is fixed.
    expect(screen.queryByText('Globex')).toBeNull();
    expect(fetchVendorsMock).not.toHaveBeenCalled();
  });
});
