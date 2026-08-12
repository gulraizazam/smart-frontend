import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Pins the real-time-status fix for the treatment invoice dialog — the
 * twin of the consultation invoice fix.
 *
 * Printing a treatment invoice consumes a plan service and flips the
 * appointment to Arrived server-side. The datatable behind the dialog
 * must reflect that without a manual reload. The bug was a fire-and-
 * forget list refetch that the print window's `window.print()` modal
 * starved.
 *
 * The fix opens the print tab blank up-front, then AWAITS the
 * `['treatments', 'list']` invalidation before navigating that tab to
 * the print page. This test drives the dialog through plan + service
 * selection into the save path and proves the ordering.
 */

vi.mock('@/lib/treatments-api', () => ({
  treatmentsApi: {
    invoice: {
      show: vi.fn(),
      plan: vi.fn(),
      packagePrice: vi.fn(),
      saveTreatment: vi.fn(),
    },
  },
}));

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { TreatmentInvoiceDialog, checkConsumptionLock } from './treatment-invoice-dialog';
import { treatmentsApi, type TreatmentInvoiceService } from '@/lib/treatments-api';
import { toast } from '@/lib/toast';
import { ApiError } from '@/lib/api';

const invoiceShow = treatmentsApi.invoice.show as ReturnType<typeof vi.fn>;
const invoicePlan = treatmentsApi.invoice.plan as ReturnType<typeof vi.fn>;
const packagePrice = treatmentsApi.invoice.packagePrice as ReturnType<typeof vi.fn>;
const saveTreatment = treatmentsApi.invoice.saveTreatment as ReturnType<typeof vi.fn>;

const FRESH_INVOICE = {
  invoice_status: false,
  service_in_plan: true,
  packages: [{ id: 7, name: 'Plan A' }],
  service: { id: 1, name: 'Laser', tax_treatment_type_id: null },
  patient: { id: 5, name: 'Foo Bar' },
  doctor: { id: 2, name: 'Dr X' },
  location_info: { id: 1, name: 'Centre' },
  account: { id: 1, name: 'Smart Aesthetics' },
};

const PLAN_INFO = {
  package_services: [
    {
      id: 50,
      servicename: 'Laser Session',
      is_consumed: false,
      config_group_id: null,
      consumption_order: 0,
      tax_including_price: 0,
      tax_exclusive_price: 0,
      package_bundle_id: 9,
    },
  ],
  package_bundles: [{ id: 9, bundlename: 'Bundle 1', tax_including_price: 0 }],
  config_group_services: {},
  total_plan_payments: 1000,
  total_consumed_value: 0,
  is_plan_fully_paid: true,
};

const PRICE = {
  amount: 1000,
  tax_price: 0,
  service_price: 1000,
  balance: 0,
  remaining: 0,
  outstanding: 0,
  settle_amount: 0,
};

function wrap(children: ReactNode, qc: QueryClient) {
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  vi.clearAllMocks();
  invoiceShow.mockResolvedValue(FRESH_INVOICE);
  invoicePlan.mockResolvedValue(PLAN_INFO);
  packagePrice.mockResolvedValue(PRICE);
  saveTreatment.mockResolvedValue({ invoice_id: 999 });
});

describe('TreatmentInvoiceDialog — datatable refreshes before print', () => {
  it('awaits the treatments list refetch before sending the tab to the print page', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    let resolveListInvalidate: (() => void) | undefined;
    const listInvalidate = new Promise<void>((r) => {
      resolveListInvalidate = r;
    });
    const invalidateSpy = vi
      .spyOn(qc, 'invalidateQueries')
      .mockImplementation((filters?: { queryKey?: unknown }) => {
        const key = filters?.queryKey;
        if (Array.isArray(key) && key[0] === 'treatments' && key[1] === 'list') {
          return listInvalidate;
        }
        return Promise.resolve();
      });

    const popup = { location: { href: '' }, close: vi.fn() };
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);

    render(wrap(<TreatmentInvoiceDialog treatmentId={100} onOpenChange={() => {}} />, qc));

    // Plan auto-selects (single package); pick the only unconsumed service.
    const serviceRadio = await screen.findByLabelText('Consume Laser Session');
    fireEvent.click(serviceRadio);

    // Print enables once the price lands; click it.
    const printBtn = await screen.findByRole('button', { name: /Print Invoice/i });
    await waitFor(() => expect(printBtn).not.toBeDisabled());
    fireEvent.click(printBtn);

    // Blank tab opened synchronously on the click.
    await waitFor(() => expect(openSpy).toHaveBeenCalledWith('', '_blank'));

    // Save fires, then the list invalidation is requested…
    await waitFor(() => expect(saveTreatment).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(invalidateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ queryKey: ['treatments', 'list'] }),
      ),
    );

    // …but while it is pending the tab has NOT been navigated to print.
    expect(popup.location.href).toBe('');

    // Once the list refetch resolves, the tab goes to the print page.
    resolveListInvalidate?.();
    await waitFor(() =>
      expect(popup.location.href).toMatch(/treatments\/100\/invoice\/print\?auto=1$/),
    );
  });

  it('tears down the pre-opened tab when the save fails', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
    saveTreatment.mockRejectedValueOnce(new Error('boom'));

    const popup = { location: { href: '' }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);

    render(wrap(<TreatmentInvoiceDialog treatmentId={100} onOpenChange={() => {}} />, qc));

    fireEvent.click(await screen.findByLabelText('Consume Laser Session'));
    const printBtn = await screen.findByRole('button', { name: /Print Invoice/i });
    await waitFor(() => expect(printBtn).not.toBeDisabled());
    fireEvent.click(printBtn);

    await waitFor(() => expect(popup.close).toHaveBeenCalledTimes(1));
    expect(popup.location.href).toBe('');
  });
});

describe('TreatmentInvoiceDialog — reprint', () => {
  it('opens the print tab with NO false "Popup blocked" toast', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    invoiceShow.mockResolvedValue({ ...FRESH_INVOICE, invoice_status: true, invoice_id: 55 });

    // Emulate the real browser contract the old code tripped over: with
    // 'noopener' in the features string window.open returns null EVEN when
    // the tab opens fine (per the HTML spec), so the old null check toasted
    // "Popup blocked" on every successful reprint.
    const popup = { location: { href: '' }, close: vi.fn() };
    const openSpy = vi.spyOn(window, 'open').mockImplementation(
      (_url?: string | URL, _target?: string, features?: string) =>
        features?.includes('noopener') ? null : (popup as unknown as Window),
    );

    render(wrap(<TreatmentInvoiceDialog treatmentId={100} onOpenChange={() => {}} />, qc));

    const printBtn = await screen.findByRole('button', { name: /Print Invoice \(Reprint\)/i });
    await waitFor(() => expect(printBtn).not.toBeDisabled());
    fireEvent.click(printBtn);

    await waitFor(() =>
      expect(openSpy).toHaveBeenCalledWith(
        expect.stringMatching(/treatments\/100\/invoice\/print\?auto=1$/),
        '_blank',
      ),
    );
    // The whole bug: a successful reprint must not report a blocked popup.
    expect(toast.error).not.toHaveBeenCalled();
    // Reprint never re-saves the invoice.
    expect(saveTreatment).not.toHaveBeenCalled();
  });
});

describe('TreatmentInvoiceDialog — plan-availability warnings', () => {
  function renderWith(invoice: Record<string, unknown>) {
    invoiceShow.mockResolvedValue(invoice);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(wrap(<TreatmentInvoiceDialog treatmentId={100} onOpenChange={() => {}} />, qc));
  }

  it('warns when the service is not in any of the patient\'s plans', async () => {
    // service_in_plan false + no packages → "not in any plan" empty state.
    renderWith({ ...FRESH_INVOICE, service_in_plan: false, packages: [] });

    expect(
      await screen.findByText(/This service isn't in any of the patient's plans/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Please add this service to a patient plan to consume it/i),
    ).toBeInTheDocument();
    // The "all consumed" copy must NOT show in this state.
    expect(
      screen.queryByText(/All sessions of this service are already consumed/i),
    ).not.toBeInTheDocument();
    // Print stays disabled — nothing to consume.
    expect(screen.getByRole('button', { name: /Print Invoice/i })).toBeDisabled();
  });

  it('warns when the service is in a plan but every session is already consumed', async () => {
    // service_in_plan true + no available (unconsumed) packages →
    // "all sessions consumed" empty state.
    renderWith({ ...FRESH_INVOICE, service_in_plan: true, packages: [] });

    expect(
      await screen.findByText(/All sessions of this service are already consumed/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Please add the service again in any plan to consume it/i),
    ).toBeInTheDocument();
    // The "not in any plan" copy must NOT show in this state.
    expect(
      screen.queryByText(/isn't in any of the patient's plans/i),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Print Invoice/i })).toBeDisabled();
  });

  it('shows no plan-availability warning when an unconsumed session exists', async () => {
    // Default FRESH_INVOICE has an available package → no empty-state copy.
    renderWith(FRESH_INVOICE);

    // Wait for the plan picker to render (proves the invoice loaded).
    await screen.findByLabelText('Consume Laser Session');
    expect(
      screen.queryByText(/isn't in any of the patient's plans/i),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/All sessions of this service are already consumed/i),
    ).not.toBeInTheDocument();
  });
});

describe('TreatmentInvoiceDialog — picked service vanished (404)', () => {
  it('shows a "no longer available" prompt and reloads the plan on refresh', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // The service was deleted out from under the operator → price lookup 404s.
    packagePrice.mockRejectedValue(new ApiError('Package service not found.', 404));

    render(wrap(<TreatmentInvoiceDialog treatmentId={100} onOpenChange={() => {}} />, qc));

    // Plan auto-selects (single package) → loads once. Pick the service.
    fireEvent.click(await screen.findByLabelText('Consume Laser Session'));

    // The clear prompt appears instead of a dead price panel…
    expect(
      await screen.findByText(/This service is no longer available/i),
    ).toBeInTheDocument();
    // …and Print stays disabled (there is no price to consume).
    expect(screen.getByRole('button', { name: /Print Invoice/i })).toBeDisabled();
    expect(invoicePlan).toHaveBeenCalledTimes(1);

    // Refresh reloads the plan and clears the stale pick, dismissing the prompt.
    fireEvent.click(screen.getByRole('button', { name: /Refresh plan/i }));
    await waitFor(() => expect(invoicePlan).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(
        screen.queryByText(/This service is no longer available/i),
      ).not.toBeInTheDocument(),
    );
  });
});

describe('checkConsumptionLock — regular-price consume gate (mirrors saveinvoice)', () => {
  const svc = (over: Partial<TreatmentInvoiceService> = {}): TreatmentInvoiceService => ({
    id: 1, package_id: 1, service_id: 10, package_bundle_id: 1, servicename: 'Hydrafacial',
    config_group_id: null, is_consumed: false, consumption_order: 0,
    tax_exclusive_price: 0, tax_price: 0, tax_including_price: 6997,
    tax_percentage: 0, price: 6997, required_to_consume: 9995, // regular (a Bundle line)
    ...over,
  });
  const base = {
    service: svc(),
    configGroupServices: {},
    totalPlanPayments: 7000,
    totalConsumedRequired: 0,
    totalPlanValue: 20990,
    isPlanFullyPaid: false,
  };

  it('blocks a Bundle session below its REGULAR price (paid 7000 < regular 9995)', () => {
    const msg = checkConsumptionLock(base);
    expect(msg).toMatch(/Collect Rs/);
    expect(msg).toMatch(/2,?995/); // shortfall = 9995 - 7000
  });

  it('allows once the regular price is covered', () => {
    expect(checkConsumptionLock({ ...base, totalPlanPayments: 9995 })).toBeNull();
  });

  it('uses the sold price for a single service (required_to_consume = sold)', () => {
    const single = svc({ required_to_consume: 6997 });
    expect(checkConsumptionLock({ ...base, service: single, totalPlanValue: 6997 })).toBeNull();
  });

  it('caps the requirement at the plan sold total (never more than the plan costs)', () => {
    expect(checkConsumptionLock({ ...base, totalPlanValue: 8000, totalPlanPayments: 8000 })).toBeNull();
  });

  it('skips the gate when the plan is fully paid', () => {
    expect(checkConsumptionLock({ ...base, isPlanFullyPaid: true, totalPlanPayments: 0 })).toBeNull();
  });

  it('does not gate a free/GET session (sold price 0)', () => {
    const free = svc({ tax_including_price: 0, required_to_consume: 0 });
    expect(checkConsumptionLock({ ...base, service: free, totalPlanPayments: 0 })).toBeNull();
  });
});
