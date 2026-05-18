import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

vi.mock('@/lib/cashflow-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/cashflow-api')>('@/lib/cashflow-api');
  return {
    ...actual,
    deliverVendorTransaction: vi.fn(() => Promise.resolve({})),
    uploadVendorTransactionAttachment: vi.fn(() => Promise.resolve({})),
    deleteVendorTransactionAttachment: vi.fn(() => Promise.resolve()),
  };
});
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { VendorDeliverDialog } from './vendor-deliver-dialog';

function wrap(children: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

const tx = {
  id: 5,
  vendor_id: 7,
  type: 'purchase',
  status: 'ordered',
  amount: 1500,
  description: 'Gloves and masks',
  reference_no: null,
  attachment_url: null,
  transaction_date: '2026-05-13',
  is_for_general: 0,
  for_branch_id: null,
  expense_id: null,
  created_at: '2026-05-13T10:00:00Z',
} as never;

afterEach(() => vi.clearAllMocks());

describe('VendorDeliverDialog', () => {
  it('shows the purchase + an upload zone; Confirm delivery is disabled until a file is added', () => {
    render(
      wrap(
        <VendorDeliverDialog open onOpenChange={() => {}} vendorId={7} transaction={tx} />,
      ),
    );

    // Drive-URL input retired — no url field, the drop-zone is the receipt path.
    expect(screen.queryByPlaceholderText(/drive\.google\.com/i)).toBeNull();
    expect(screen.getByText('Gloves and masks')).toBeInTheDocument();
    expect(screen.getByText('Invoice / receipt')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Confirm delivery/i })).toBeDisabled();
  });
});
