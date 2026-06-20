import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';

/**
 * Order patient rule — the 2026-06-01 inline-registration carve-out is REVERTED
 * (2026-06-17, crm2 delinked): a product order must be for an ALREADY-REGISTERED
 * patient. The form no longer offers "Add new"; the operator picks an existing
 * patient, and the payload to POST /api/orders always carries `patient_id`
 * (never name/phone). See project_patient_creation_rule.
 *
 * These tests pin: (a) there is NO inline new-patient affordance, (b) submit is
 * blocked until a registered patient is selected, and (c) the existing-patient
 * path submits patient_id (not name/phone). A regression that reintroduces the
 * carve-out (or leaks name/phone) fails CI.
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

// Centre scoping — mirrors useAssignedCentres. Default: company-wide (no lock)
// so the Centre picker shows and the existing tests can select it. A test flips
// this to single-centre to pin the auto-select + hidden-picker behaviour.
let assignedCentres: {
  ids: number[] | null;
  singleCentreId: number | null;
  isSingleCentre: boolean;
} = { ids: null, singleCentreId: null, isSingleCentre: false };
vi.mock('@/lib/use-assigned-centres', () => ({
  useAssignedCentres: () => assignedCentres,
}));

const searchPatientsMock = vi.fn();
vi.mock('@/lib/plan-api', () => ({
  searchPatients: (q: string, opts?: unknown) => searchPatientsMock(q, opts),
}));

const storeOrderMock = vi.fn();
// Membership-check result the dialog reads (OrderService::checkMembership shape).
// Mutable so a test can flip the patient into an active member; reset in
// beforeEach. Field names are the server's — `has_active_membership`, not
// `has_membership`.
let membershipData: {
  has_active_membership: boolean;
  membership_code?: string | null;
  membership_type?: string | null;
} = { has_active_membership: false };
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
  useCheckMembership: () => ({ data: membershipData }),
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
  membershipData = { has_active_membership: false };
  assignedCentres = { ids: null, singleCentreId: null, isSingleCentre: false };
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

describe('OrderCreateDialog — orders require a registered patient', () => {
  it('offers no inline "Add new" affordance (carve-out retired)', async () => {
    render(wrap(<OrderCreateDialog open onOpenChange={() => {}} />));

    await fillCommonOrderFields();

    // The retired carve-out's entry point must be gone.
    expect(screen.queryByRole('button', { name: /Add new/i })).not.toBeInTheDocument();
    // The patient search is still the only way to attach a buyer.
    expect(screen.getByPlaceholderText(/Search by name or phone/i)).toBeInTheDocument();
  });

  it('keeps Create order disabled until every requirement is met', async () => {
    searchPatientsMock.mockResolvedValue([
      { id: 777, name: 'Existing Pat', phone: '03009998888' },
    ]);

    const user = userEvent.setup();
    render(wrap(<OrderCreateDialog open onOpenChange={() => {}} />));

    // Centre, product, prescriber and payment filled — but no patient yet, so
    // the button stays disabled and nothing can be posted.
    await fillCommonOrderFields();
    const btn = screen.getByRole('button', { name: /Create order/i });
    expect(btn).toBeDisabled();
    expect(storeOrderMock).not.toHaveBeenCalled();

    // Selecting the registered patient satisfies the final requirement and the
    // button activates.
    const search = screen.getByPlaceholderText(/Search by name or phone/i);
    await act(async () => {
      await user.type(search, 'Existing');
    });
    await waitFor(() => expect(screen.getByText('Existing Pat')).toBeInTheDocument());
    await user.click(screen.getByText('Existing Pat'));

    expect(btn).toBeEnabled();
  });

  it('submits patient_id (not name/phone) when an existing patient is picked', async () => {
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

    // Orders search the whole network (a sale isn't tied to where the patient
    // was first seen), so the lookup must pass network:true — the API gates it
    // to order roles. Dropping the flag re-scopes the search to the centre.
    expect(searchPatientsMock).toHaveBeenCalledWith(expect.any(String), { network: true });

    await user.click(screen.getByText('Existing Pat'));

    await user.click(screen.getByRole('button', { name: /Create order/i }));

    await waitFor(() => expect(storeOrderMock).toHaveBeenCalledTimes(1));
    const payload = storeOrderMock.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.patient_id).toBe(777);
    expect('name' in payload).toBe(false);
    expect('phone' in payload).toBe(false);

    // Success auto-opens the printable invoice tab without a false "popup
    // blocked" toast (the noopener null-return regression).
    await waitFor(() =>
      expect(window.open).toHaveBeenCalledWith(
        expect.stringMatching(/orders\/123\/invoice\/print\?auto=1$/),
        '_blank',
      ),
    );
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe('OrderCreateDialog — active-membership discount', () => {
  // Pins the membership-discount UX: a patient with an active membership gets
  // the 10% auto-discount surfaced (badge + discount row) and sent in the
  // payload. Reverting the field-name fix (reading `has_membership` instead of
  // `has_active_membership`) drops the discount to 0 and fails this test.
  it('surfaces the 10% membership discount and sends it for an active member', async () => {
    membershipData = {
      has_active_membership: true,
      membership_code: 'GOLD-001',
      membership_type: 'Gold Membership',
    };
    searchPatientsMock.mockResolvedValue([
      { id: 777, name: 'Gold Pat', phone: '03009998888' },
    ]);

    const user = userEvent.setup();
    render(wrap(<OrderCreateDialog open onOpenChange={() => {}} />));

    await fillCommonOrderFields();

    const search = screen.getByPlaceholderText(/Search by name or phone/i);
    await act(async () => {
      await user.type(search, 'Gold');
    });
    await waitFor(() => expect(screen.getByText('Gold Pat')).toBeInTheDocument());
    await user.click(screen.getByText('Gold Pat'));

    // Active-member badge names the tier from the server's membership_type.
    expect(
      screen.getByText(
        (_, el) => el?.textContent === 'Active Gold Membership — GOLD-001',
      ),
    ).toBeInTheDocument();

    // The auto-applied membership discount row shows 10%.
    expect(screen.getByText(/Membership discount/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Create order/i }));

    await waitFor(() => expect(storeOrderMock).toHaveBeenCalledTimes(1));
    const payload = storeOrderMock.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.discount).toBe(10);
    expect(payload.patient_id).toBe(777);
  });
});

describe('OrderCreateDialog — single-centre staff', () => {
  // A user bound to exactly one centre never picks a branch: the Centre control
  // is hidden and the order is filed against their assigned centre automatically.
  // Reverting the useAssignedCentres wiring brings the picker back (or leaves
  // location_id empty), failing this test.
  it('hides the Centre picker and auto-files the order against the assigned centre', async () => {
    assignedCentres = { ids: [1], singleCentreId: 1, isSingleCentre: true };
    searchPatientsMock.mockResolvedValue([
      { id: 777, name: 'Existing Pat', phone: '03009998888' },
    ]);

    const user = userEvent.setup();
    render(wrap(<OrderCreateDialog open onOpenChange={() => {}} />));

    // No Centre control — the branch is decided for the operator.
    expect(screen.queryByLabelText(/Centre/)).not.toBeInTheDocument();

    // Centre-dependent fields still work because the centre auto-selected.
    await selectByLabel(/Product/, '100');
    await selectByLabel(/Prescribed by/, '10');
    await selectByLabel(/Payment mode/, '1');

    const search = screen.getByPlaceholderText(/Search by name or phone/i);
    await act(async () => {
      await user.type(search, 'Existing');
    });
    await waitFor(() => expect(screen.getByText('Existing Pat')).toBeInTheDocument());
    await user.click(screen.getByText('Existing Pat'));

    await user.click(screen.getByRole('button', { name: /Create order/i }));

    await waitFor(() => expect(storeOrderMock).toHaveBeenCalledTimes(1));
    const payload = storeOrderMock.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.location_id).toBe(1);
  });
});
