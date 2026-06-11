import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';

/**
 * ORDER-ONLY patient-creation carve-out (2026-06-01). An order may be
 * placed for a brand-new buyer who isn't yet on file: the form lets the
 * operator register them inline from name + phone, and the payload sent
 * to POST /api/orders carries `name` + `phone` (NO `patient_id`) so the
 * backend (OrderService::createOrder) registers — or resolves by phone —
 * the patient. This mirrors legacy crm2 so the two apps stay consistent
 * on the shared DB during coexistence. See project_patient_creation_rule.
 *
 * These tests pin: (a) the inline new-patient affordance exists and
 * submits name+phone without a patient_id, and (b) the existing-patient
 * path still submits patient_id. A regression that drops the carve-out
 * (or leaks a patient_id for a new buyer) fails CI.
 */

const apiPostMock = vi.fn();
const apiGetMock = vi.fn();

vi.mock('@/lib/api', () => ({
  api: {
    post: (url: string, body: unknown, opts?: unknown) => apiPostMock(url, body, opts),
    get: (url: string, opts?: unknown) => apiGetMock(url, opts),
    put: vi.fn(),
    delete: vi.fn(),
  },
  ApiError: class ApiError extends Error {
    fieldErrors: Record<string, string[]> = {};
    status = 422;
  },
}));

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock('@/lib/lookups', () => ({
  useLocations: () => ({ data: [{ id: 1, name: 'Main Branch' }], isLoading: false }),
}));

const searchPatientsMock = vi.fn();
vi.mock('@/lib/plan-api', () => ({
  searchPatients: (q: string) => searchPatientsMock(q),
}));

const storeOrderMock = vi.fn();
vi.mock('@/lib/orders-api', () => ({
  useStoreOrder: () => ({ mutateAsync: storeOrderMock, isPending: false }),
  useDoctorsWithFDM: () => ({ data: { users: [{ id: 10, name: 'Dr Test' }] }, isLoading: false }),
  useEmployees: () => ({ data: { users: [] }, isLoading: false }),
  useOrderProducts: () => ({
    data: {
      products: [
        { id: 100, name: 'Botox', inventory_id: 5, sale_price: 500, available_quantity: 10 },
      ],
    },
    isLoading: false,
  }),
  useCheckMembership: () => ({ data: { has_membership: false } }),
}));

import { OrderCreateDialog } from './order-create-dialog';
import { toast } from '@/lib/toast';

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <MemoryRouter>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </MemoryRouter>
  );
}

/** Pick an option on one of the Select primitives via its label. */
async function selectByLabel(label: RegExp, value: string) {
  const el = screen.getByLabelText(label) as HTMLSelectElement;
  await act(async () => {
    fireEvent.change(el, { target: { value } });
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  apiPostMock.mockReset();
  apiGetMock.mockReset();
  storeOrderMock.mockReset();
  storeOrderMock.mockResolvedValue(123);
  searchPatientsMock.mockResolvedValue([]);
  // Payment-mode lookup the dialog fires on open. The order form now reads the
  // login-gated GET /api/orders/getpaymentmodes (shape { payment_modes: [...] }),
  // NOT the admin payment_modes/datatable POST — that endpoint 403s for
  // order-creating roles without payment-mode admin rights (e.g. FDM).
  apiGetMock.mockImplementation(async (url: string) => {
    if (url === '/api/orders/getpaymentmodes') {
      return { payment_modes: [{ id: 1, name: 'Cash' }] };
    }
    return null;
  });
  apiPostMock.mockResolvedValue(null);
  // The success path opens a print tab — stub window.open with the REAL
  // browser contract: 'noopener' in the features string → null even when
  // the tab opens fine (per the HTML spec). The old code passed 'noopener'
  // and read the null as "popup blocked", toasting on every success.
  vi.stubGlobal('open', vi.fn(
    (_url?: string | URL, _target?: string, features?: string) =>
      (features?.includes('noopener') ? null : ({} as Window)),
  ));
});

async function fillCommonOrderFields() {
  await selectByLabel(/Centre/, '1'); // also resets the line to a fresh key
  await selectByLabel(/Product/, '100'); // fills read-only unit price + availability
  await selectByLabel(/Prescribed by/, '10');
  await selectByLabel(/Payment mode/, '1');
}

describe('OrderCreateDialog — order-only patient creation', () => {
  it('registers a new patient from name + phone (no patient_id in the payload)', async () => {
    const user = userEvent.setup();
    render(wrap(<OrderCreateDialog open onOpenChange={() => {}} />));

    await fillCommonOrderFields();

    // Open the inline "new patient" form, prefilled from the (empty) query.
    await user.click(screen.getByRole('button', { name: /Add new/i }));

    await act(async () => {
      await user.type(screen.getByLabelText(/Name/), 'Walk-in Jane');
      await user.type(screen.getByLabelText(/Phone/), '03001234567');
    });
    await user.click(screen.getByRole('button', { name: /Use this patient/i }));

    // The chip now shows the new patient with a "New" badge.
    expect(screen.getByText('Walk-in Jane')).toBeInTheDocument();
    expect(screen.getByText('New')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Create order/i }));

    await waitFor(() => expect(storeOrderMock).toHaveBeenCalledTimes(1));
    const payload = storeOrderMock.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.sold_to).toBe('patient');
    expect(payload.name).toBe('Walk-in Jane');
    expect(payload.phone).toBe('03001234567');
    expect('patient_id' in payload).toBe(false);
    expect(payload.product_id).toEqual([100]);

    // Success auto-opens the printable invoice tab — and a successful open
    // must NOT toast "Popup blocked" (the noopener null-return regression).
    await waitFor(() =>
      expect(window.open).toHaveBeenCalledWith(
        expect.stringMatching(/orders\/123\/invoice\/print\?auto=1$/),
        '_blank',
      ),
    );
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('requires a name and phone before the new patient can be used', async () => {
    const user = userEvent.setup();
    render(wrap(<OrderCreateDialog open onOpenChange={() => {}} />));

    await user.click(screen.getByRole('button', { name: /Add new/i }));
    // Click "Use this patient" with both fields empty.
    await user.click(screen.getByRole('button', { name: /Use this patient/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(/name/i);
    // Still in the add form — no chip, no "New" badge.
    expect(screen.queryByText('New')).not.toBeInTheDocument();
  });

  it('still submits patient_id (not name/phone) when an existing patient is picked', async () => {
    searchPatientsMock.mockResolvedValue([
      { id: 777, name: 'Existing Pat', phone: '03009998888' },
    ]);

    const user = userEvent.setup();
    render(wrap(<OrderCreateDialog open onOpenChange={() => {}} />));

    await fillCommonOrderFields();

    const search = screen.getByPlaceholderText(/Search by name or phone/i);
    await act(async () => {
      await user.type(search, 'Existing');
    });
    await waitFor(() => expect(screen.getByText('Existing Pat')).toBeInTheDocument());
    await user.click(screen.getByText('Existing Pat'));

    await user.click(screen.getByRole('button', { name: /Create order/i }));

    await waitFor(() => expect(storeOrderMock).toHaveBeenCalledTimes(1));
    const payload = storeOrderMock.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.patient_id).toBe(777);
    expect('name' in payload).toBe(false);
    expect('phone' in payload).toBe(false);
  });
});
