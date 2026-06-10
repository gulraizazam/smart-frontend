import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { PlanCreateDialog } from './plan-create-dialog';

/**
 * Integration coverage for the plan CREATE dialog's add-row money path —
 * the first harness for this no-waiver critical module.
 *
 * The 2026-06-10 audit found a P0: when the per-row price lookup
 * (fetchServiceInfo / fetchDiscountInfo) failed, the catch-all swallowed
 * the error to null and addRow staged the row at net_amount = 0 — a silent
 * undercharge by the full service price (one network blip is enough; the
 * mutation never retries). The fix makes addRow ABORT on a failed lookup:
 * nothing is staged and the operator is told. The server-side price cap is
 * the backstop, but failing at "Add" time is the correct UX.
 *
 * These tests drive the real dialog to the add-row state (auto-selecting
 * the centre from the consultation list) and pin both directions:
 *   - lookup fails  → addServiceRow NOT called, error toast shown.
 *   - lookup OK     → addServiceRow called with the resolved net_amount.
 */

const api = vi.hoisted(() => ({
  fetchPlanCreateData: vi.fn(),
  fetchServicesForLocation: vi.fn(),
  fetchSoldByCandidates: vi.fn(),
  fetchServiceInfo: vi.fn(),
  fetchDiscountInfo: vi.fn(),
  fetchCustomDiscountInfo: vi.fn(),
  addServiceRow: vi.fn(),
}));
const toastError = vi.hoisted(() => vi.fn());

vi.mock('@/lib/plan-api', async (importActual) => {
  const actual = await importActual<typeof import('@/lib/plan-api')>();
  return {
    ...actual,
    fetchPlanCreateData: api.fetchPlanCreateData,
    fetchServicesForLocation: api.fetchServicesForLocation,
    fetchSoldByCandidates: api.fetchSoldByCandidates,
    fetchServiceInfo: api.fetchServiceInfo,
    fetchDiscountInfo: api.fetchDiscountInfo,
    fetchCustomDiscountInfo: api.fetchCustomDiscountInfo,
    addServiceRow: api.addServiceRow,
  };
});

vi.mock('@/lib/toast', () => ({
  toast: { error: toastError, success: vi.fn(), message: vi.fn() },
}));

const FORM_DATA = {
  locations: { '3': 'Centre A' },
  random_id: 'RID-1',
  paymentmodes: { '1': 'Cash' },
  range: [0, 100] as [number, number],
  discount_type: {},
  discounts: [],
  // One arrived consultation → PlanHeaderPicker auto-selects it, which
  // sets locationId = 3 and unblocks the service picker.
  appointmentArray: [{ id: '55.A', name: 'Consultation — Centre A', doctor_id: 7, location_id: 3 }],
  patient_specific_data_loaded: true,
};

function renderDialog() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const ui: ReactNode = (
    <QueryClientProvider client={qc}>
      <PlanCreateDialog open onOpenChange={vi.fn()} lockedPatient={{ id: 1, name: 'Test Patient' }} />
    </QueryClientProvider>
  );
  return render(ui);
}

// The dialog renders through a Radix portal into document.body, and the
// ui/select primitive keeps its source-of-truth in a hidden (aria-hidden,
// sr-only) native <select>. Query that hidden select from the document and
// fire change on it — the component forwards the dialog's onChange to it.
async function pick(label: string, value: string) {
  let el!: HTMLSelectElement;
  await waitFor(() => {
    el = document.querySelector(`select[aria-label="${label}"]`) as HTMLSelectElement;
    expect(el).toBeTruthy();
    expect(el.querySelector(`option[value="${value}"]`)).toBeTruthy();
  });
  fireEvent.change(el, { target: { value } });
}

async function reachAddRowReady() {
  // Auto-selected centre (from appointmentArray) triggers the services
  // query; once its option exists the picker is usable.
  await pick('Service', '10');
  await pick('Sold by', '7');
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('PlanCreateDialog — add-row price-lookup safety', () => {
  function primeQueries() {
    api.fetchPlanCreateData.mockResolvedValue(FORM_DATA);
    api.fetchServicesForLocation.mockResolvedValue([
      { id: 10, name: 'Laser Session', price: 10000 },
    ]);
    api.fetchSoldByCandidates.mockResolvedValue({ users: { '7': 'Dr Who' } });
  }

  it('does NOT stage a row (and warns) when the price lookup fails', async () => {
    primeQueries();
    // Swallowed-lookup case: fetchServiceInfo resolves null.
    api.fetchServiceInfo.mockResolvedValue(null);

    renderDialog();
    await reachAddRowReady();

    fireEvent.click(screen.getByRole('button', { name: /add row/i }));

    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(api.addServiceRow).not.toHaveBeenCalled();
    expect(toastError.mock.calls[0][0]).toMatch(/price/i);
  });

  it('stages the row with the resolved net_amount when the lookup succeeds', async () => {
    primeQueries();
    api.fetchServiceInfo.mockResolvedValue({ net_amount: 9000, service_price: 10000 });
    api.addServiceRow.mockResolvedValue([
      {
        id: 501, service_id: 10, service_name: 'Laser Session', service_price: 10000,
        discount_name: null, discount_type: null, discount_price: 0, net_amount: 9000,
        tax_percentage: 0, tax_price: 0, tax_including_price: 9000, sold_by: 7, sold_by_name: 'Dr Who',
      },
    ]);

    renderDialog();
    await reachAddRowReady();

    fireEvent.click(screen.getByRole('button', { name: /add row/i }));

    await waitFor(() => expect(api.addServiceRow).toHaveBeenCalledTimes(1));
    expect(api.addServiceRow.mock.calls[0][0]).toMatchObject({ bundle_id: 10, net_amount: 9000 });
    expect(toastError).not.toHaveBeenCalled();
  });

  it('drops the cached form-data on close so the next create session gets a fresh random_id', async () => {
    primeQueries();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const view = render(
      <QueryClientProvider client={qc}>
        <PlanCreateDialog open onOpenChange={vi.fn()} lockedPatient={{ id: 1, name: 'Test Patient' }} />
      </QueryClientProvider>,
    );

    // Form-data (carrying random_id) is cached for this create session.
    await waitFor(() => expect(qc.getQueryData(['plans', 'create', 'form-data', 1])).toBeTruthy());

    // Close the dialog (patient page keeps it mounted) — the cache entry
    // must be removed so the next open fetches a brand-new random_id.
    view.rerender(
      <QueryClientProvider client={qc}>
        <PlanCreateDialog open={false} onOpenChange={vi.fn()} lockedPatient={{ id: 1, name: 'Test Patient' }} />
      </QueryClientProvider>,
    );

    await waitFor(() => expect(qc.getQueryData(['plans', 'create', 'form-data', 1])).toBeUndefined());
  });

  it('discards cached form-data when the dialog UNMOUNTS so a remount never reuses an old random_id', async () => {
    // The /plans page mounts this dialog on demand and unmounts it on close,
    // so the close-path reset never runs. gcTime:0 must drop the cached
    // form-data (carrying random_id) on unmount — otherwise the 2nd bundle
    // create reused the 1st plan's random_id and tripped the one-bundle guard.
    primeQueries();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const view = render(
      <QueryClientProvider client={qc}>
        <PlanCreateDialog open onOpenChange={vi.fn()} lockedPatient={{ id: 1, name: 'Test Patient' }} />
      </QueryClientProvider>,
    );

    await waitFor(() => expect(qc.getQueryData(['plans', 'create', 'form-data', 1])).toBeTruthy());

    view.unmount(); // dialog unmounts on close (the /plans page pattern)

    // gcTime:0 → the cached random_id is gone, so the next mount fetches fresh.
    await waitFor(() => expect(qc.getQueryData(['plans', 'create', 'form-data', 1])).toBeUndefined());
  });

  it('disables Save while an add-row is in flight (no trash-then-save total mismatch)', async () => {
    primeQueries();
    // First add succeeds → a row is staged → Save becomes enabled.
    api.fetchServiceInfo.mockResolvedValueOnce({ net_amount: 9000, service_price: 10000 });
    api.addServiceRow.mockResolvedValueOnce([
      {
        id: 501, service_id: 10, service_name: 'Laser Session', service_price: 10000,
        discount_name: null, discount_type: null, discount_price: 0, net_amount: 9000,
        tax_percentage: 0, tax_price: 0, tax_including_price: 9000, sold_by: 7, sold_by_name: 'Dr Who',
      },
    ]);

    renderDialog();
    await reachAddRowReady();
    fireEvent.click(screen.getByRole('button', { name: /add row/i }));

    const save = await screen.findByRole('button', { name: /save plan/i });
    await waitFor(() => expect(save).toBeEnabled());

    // Start a SECOND add that hangs in flight (lookup unresolved).
    let release!: (v: unknown) => void;
    api.fetchServiceInfo.mockReturnValueOnce(new Promise((r) => { release = r; }));
    await pick('Service', '10'); // draft was cleared on the first success
    fireEvent.click(screen.getByRole('button', { name: /add row/i }));

    // While the add-row mutation is pending, Save must be blocked so the
    // operator can't commit a total that doesn't yet include this row.
    await waitFor(() => expect(save).toBeDisabled());

    release({ net_amount: 9000, service_price: 10000 });
  });
});

/**
 * The Add Service row carries inline Discount Type (%/Flat) + Value fields
 * (crm2 parity). For a PRESET discount they show the configured rate
 * read-only; for a CUSTOM discount they're editable and route the Add
 * through the custom-apply path (getdiscountinfo_custom → savepackagesservice).
 * Pinned because a regression here either lets an operator edit a preset
 * rate (mis-price) or breaks the custom-discount apply entirely.
 */
describe('PlanCreateDialog — inline discount Type + Value fields', () => {
  // A discount allocated to service 10, so the filtered dropdown surfaces it.
  const DISCOUNT = { id: 99, name: 'Flexi', type: 'Fixed', discount_type: null, service_ids: [10] };

  function primeWithDiscount() {
    api.fetchPlanCreateData.mockResolvedValue({ ...FORM_DATA, discounts: [DISCOUNT] });
    api.fetchServicesForLocation.mockResolvedValue([{ id: 10, name: 'Laser Session', price: 10000 }]);
    api.fetchSoldByCandidates.mockResolvedValue({ users: { '7': 'Dr Who' } });
  }

  const typeSelect = () => document.querySelector('select[aria-label="Discount type"]') as HTMLSelectElement;
  const valueInput = () => document.querySelector('input[aria-label="Discount value"]') as HTMLInputElement;

  it('shows a PRESET discount rate read-only (Type + Value disabled)', async () => {
    primeWithDiscount();
    // getdiscountinfo for a preset percentage discount.
    api.fetchDiscountInfo.mockResolvedValue({
      discount_type: 'Percentage', discount_price: 10, net_amount: 9000,
      custom_checked: 0, discount_is_voucher: false,
    });

    renderDialog();
    await reachAddRowReady();
    await pick('Discount', '99');

    await waitFor(() => {
      expect(typeSelect().value).toBe('Percentage');
      expect(typeSelect().disabled).toBe(true);
    });
    expect(valueInput().value).toBe('10');
    expect(valueInput().disabled).toBe(true);
  });

  // A custom (cap) discount: "up to 30%" → max_percentage 30, and its rupee
  // equivalent max_fixed_amount = 30% of the 10,000 price = 3,000.
  const CUSTOM_INFO = {
    discount_type: '', discount_price: 0, net_amount: 10000,
    custom_checked: 1, discount_is_voucher: false,
    max_percentage: 30, max_fixed_amount: 3000, service_price: 10000,
  };

  it('enables Type + Value for a CUSTOM discount and applies via the custom path', async () => {
    primeWithDiscount();
    api.fetchDiscountInfo.mockResolvedValue(CUSTOM_INFO);
    api.fetchCustomDiscountInfo.mockResolvedValue({ net_amount: 8000 });
    api.addServiceRow.mockResolvedValue([
      {
        id: 601, service_id: 10, service_name: 'Laser Session', service_price: 10000,
        discount_name: 'Flexi', discount_type: 'Fixed', discount_price: 2000, net_amount: 8000,
        tax_percentage: 0, tax_price: 0, tax_including_price: 8000, sold_by: 7, sold_by_name: 'Dr Who',
      },
    ]);

    renderDialog();
    await reachAddRowReady();
    await pick('Discount', '99');

    // custom_checked=1 → the inputs become editable.
    await waitFor(() => expect(valueInput().disabled).toBe(false));
    await pick('Discount type', 'Fixed');
    fireEvent.change(valueInput(), { target: { value: '2000' } }); // 2,000 ≤ 3,000 cap

    fireEvent.click(screen.getByRole('button', { name: /add row/i }));

    await waitFor(() => expect(api.fetchCustomDiscountInfo).toHaveBeenCalledTimes(1));
    expect(api.fetchCustomDiscountInfo.mock.calls[0][0]).toMatchObject({
      service_id: 10, discount_id: 99, discount_value: 2000, discount_type: 'Fixed',
    });
    await waitFor(() => expect(api.addServiceRow).toHaveBeenCalledTimes(1));
    expect(api.addServiceRow.mock.calls[0][0]).toMatchObject({
      bundle_id: 10, discount_id: 99, discount_price: 2000, net_amount: 8000,
    });
  });

  it('shows the exact percentage cap as the Value placeholder (0–30, not 0–100)', async () => {
    primeWithDiscount();
    api.fetchDiscountInfo.mockResolvedValue(CUSTOM_INFO);

    renderDialog();
    await reachAddRowReady();
    await pick('Discount', '99');

    // Default input type is Percentage → range reflects the 30% cap.
    await waitFor(() => expect(valueInput().disabled).toBe(false));
    expect(valueInput().placeholder).toBe('0–30');
  });

  it('rejects an over-cap custom value with the exact limit, without calling the server', async () => {
    primeWithDiscount();
    api.fetchDiscountInfo.mockResolvedValue(CUSTOM_INFO);

    renderDialog();
    await reachAddRowReady();
    await pick('Discount', '99');

    await waitFor(() => expect(valueInput().disabled).toBe(false));
    fireEvent.change(valueInput(), { target: { value: '50' } }); // 50% > 30% cap

    fireEvent.click(screen.getByRole('button', { name: /add row/i }));

    // The inline error names the exact cap, not a generic "outside the allowed range".
    expect(await screen.findByText(/Maximum allowed is 30%/)).toBeInTheDocument();
    // Client-side cap check short-circuits — the custom-price endpoint is never hit.
    expect(api.fetchCustomDiscountInfo).not.toHaveBeenCalled();
    expect(api.addServiceRow).not.toHaveBeenCalled();
  });

  it('clears a stale over-cap error when the operator switches discounts', async () => {
    primeWithDiscount();
    api.fetchDiscountInfo.mockResolvedValue(CUSTOM_INFO);

    renderDialog();
    await reachAddRowReady();
    await pick('Discount', '99');

    await waitFor(() => expect(valueInput().disabled).toBe(false));
    fireEvent.change(valueInput(), { target: { value: '50' } }); // over the 30% cap
    fireEvent.click(screen.getByRole('button', { name: /add row/i }));
    expect(await screen.findByText(/Maximum allowed is 30%/)).toBeInTheDocument();

    // Switch the discount back to "No discount" — the old error must NOT linger.
    await pick('Discount', '');
    await waitFor(() =>
      expect(screen.queryByText(/Maximum allowed is 30%/)).not.toBeInTheDocument(),
    );
  });
});
