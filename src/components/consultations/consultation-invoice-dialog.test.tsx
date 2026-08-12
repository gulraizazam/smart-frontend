import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Pins the real-time-status fix for the consultation invoice dialog.
 *
 * Printing an invoice saves it server-side and flips the consultation to
 * Arrived. The datatable behind the dialog must reflect that WITHOUT a
 * manual reload. The bug: the list refetch was fire-and-forget and the
 * print window's `window.print()` modal starved it, so the row kept the
 * pre-invoice status.
 *
 * The fix opens the print tab as a blank tab up-front, then AWAITS the
 * `['consultations', 'list']` invalidation before navigating that tab to
 * the print page. This test proves the ordering: the tab is not sent to
 * the print URL until the list refetch has resolved.
 */

vi.mock('@/lib/consultations-api', () => ({
  consultationsApi: {
    invoice: {
      show: vi.fn(),
      save: vi.fn(),
    },
    show: vi.fn(),
  },
}));

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { ConsultationInvoiceDialog } from './consultation-invoice-dialog';
import { consultationsApi } from '@/lib/consultations-api';
import { toast } from '@/lib/toast';

const invoiceShow = consultationsApi.invoice.show as ReturnType<typeof vi.fn>;
const invoiceSave = consultationsApi.invoice.save as ReturnType<typeof vi.fn>;
const consultationShow = consultationsApi.show as ReturnType<typeof vi.fn>;

const FRESH_INVOICE = {
  invoice_status: false,
  appointment_id: 100,
  price: 1000,
  tax: 0,
  tax_amt: 1000,
  price_tax: 1000,
  settle_amount: 0,
  outstanding: 0,
  cash: 0,
  payment_modes: { '0': 'Select', '1': 'Cash' },
  service: { id: 1, name: 'Consultation', tax_treatment_type_id: null },
  appointment_type: { id: 2, name: 'Consultancy' },
  location_info: { id: 1, name: 'Centre' },
  discounts: null,
  patient: { id: 5, name: 'Foo Bar' },
  doctor: { id: 2, name: 'Dr X' },
  account: { id: 1, name: 'Smart Aesthetics' },
};

const PENDING_CONSULTATION = {
  id: 100,
  appointment_status: { id: 1, name: 'Pending', is_arrived: false, is_converted: false },
};

function wrap(children: ReactNode, qc: QueryClient) {
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  vi.clearAllMocks();
  invoiceShow.mockResolvedValue(FRESH_INVOICE);
  consultationShow.mockResolvedValue(PENDING_CONSULTATION);
  invoiceSave.mockResolvedValue({ invoice_id: 999 });
});

describe('ConsultationInvoiceDialog — datatable refreshes before print', () => {
  it('awaits the consultations list refetch before sending the tab to the print page', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    // Hold the list invalidation pending so we can observe the ordering.
    let resolveListInvalidate: (() => void) | undefined;
    const listInvalidate = new Promise<void>((r) => {
      resolveListInvalidate = r;
    });
    const invalidateSpy = vi
      .spyOn(qc, 'invalidateQueries')
      .mockImplementation((filters?: { queryKey?: unknown }) => {
        const key = filters?.queryKey;
        if (Array.isArray(key) && key[0] === 'consultations' && key[1] === 'list') {
          return listInvalidate;
        }
        return Promise.resolve();
      });

    // Fake popup so we can watch when it's navigated to the print URL.
    const popup = { location: { href: '' }, close: vi.fn() };
    const openSpy = vi
      .spyOn(window, 'open')
      .mockReturnValue(popup as unknown as Window);

    render(wrap(<ConsultationInvoiceDialog consultancyId={100} onOpenChange={() => {}} />, qc));

    const printBtn = await screen.findByRole('button', { name: /Print Invoice/i });
    fireEvent.click(printBtn);

    // Blank tab opened synchronously on the click (gesture preserved).
    await waitFor(() => expect(openSpy).toHaveBeenCalledWith('', '_blank'));

    // Save fires, then the list invalidation is requested…
    await waitFor(() => expect(invoiceSave).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(invalidateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ queryKey: ['consultations', 'list'] }),
      ),
    );

    // …but while it is pending the tab has NOT been navigated to print.
    expect(popup.location.href).toBe('');

    // Once the list refetch resolves, the tab goes to the print page.
    resolveListInvalidate?.();
    await waitFor(() =>
      expect(popup.location.href).toMatch(/consultations\/100\/invoice\/print\?auto=1$/),
    );
  });

  it('tears down the pre-opened tab when the save fails', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
    invoiceSave.mockRejectedValueOnce(new Error('boom'));

    const popup = { location: { href: '' }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);

    render(wrap(<ConsultationInvoiceDialog consultancyId={100} onOpenChange={() => {}} />, qc));

    const printBtn = await screen.findByRole('button', { name: /Print Invoice/i });
    fireEvent.click(printBtn);

    await waitFor(() => expect(popup.close).toHaveBeenCalledTimes(1));
    // Never navigated to the print page on failure.
    expect(popup.location.href).toBe('');
  });
});

describe('ConsultationInvoiceDialog — print without a false "Popup blocked" toast', () => {
  // Emulates the real browser contract the old code tripped over: with
  // 'noopener' in the features string window.open returns null EVEN when
  // the tab opens fine (per the HTML spec), so the old null check toasted
  // "Popup blocked" on every successful print.
  const popup = { location: { href: '' }, close: vi.fn() };
  function stubBrowserOpen() {
    return vi.spyOn(window, 'open').mockImplementation(
      (_url?: string | URL, _target?: string, features?: string) =>
        features?.includes('noopener') ? null : (popup as unknown as Window),
    );
  }

  it('reprint (already invoiced) opens the print tab and skips the save', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    invoiceShow.mockResolvedValue({ ...FRESH_INVOICE, invoice_status: true });
    const openSpy = stubBrowserOpen();

    render(wrap(<ConsultationInvoiceDialog consultancyId={100} onOpenChange={() => {}} />, qc));

    const printBtn = await screen.findByRole('button', { name: /Print Invoice/i });
    fireEvent.click(printBtn);

    await waitFor(() =>
      expect(openSpy).toHaveBeenCalledWith(
        expect.stringMatching(/consultations\/100\/invoice\/print\?auto=1$/),
        '_blank',
      ),
    );
    expect(toast.error).not.toHaveBeenCalled();
    expect(invoiceSave).not.toHaveBeenCalled();
  });

  it('Print consultation form opens the form print tab without toasting', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    invoiceShow.mockResolvedValue({ ...FRESH_INVOICE, invoice_status: true });
    const openSpy = stubBrowserOpen();

    render(wrap(<ConsultationInvoiceDialog consultancyId={100} onOpenChange={() => {}} />, qc));

    const formBtn = await screen.findByRole('button', { name: /Print consultation form/i });
    await waitFor(() => expect(formBtn).not.toBeDisabled());
    fireEvent.click(formBtn);

    await waitFor(() =>
      expect(openSpy).toHaveBeenCalledWith(
        expect.stringMatching(/consultations\/100\/form\/print\?auto=1$/),
        '_blank',
      ),
    );
    expect(toast.error).not.toHaveBeenCalled();
  });
});
