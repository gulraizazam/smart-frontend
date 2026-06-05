import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';

/**
 * Pins the redesigned Vendors page (master-detail shell, mirroring Cash
 * Movements) and the verified contract/bug fixes:
 *   - G1: ledger KPIs bind to period_stats + closing_balance (were `—`).
 *   - G2: request review shows requester + note; Approve is an explicit
 *     button on a detail surface, not a one-tap list icon.
 *   - G3: empty-state cell spans every column.
 *   - ?vendor= deep link + filters reset on vendor switch.
 *   - G6: expense-linked transactions don't expose Edit/Delete.
 */

const {
  fetchVendorsMock,
  fetchAllVendorTransactionsMock,
  fetchVendorLedgerMock,
  fetchVendorRequestsMock,
  toggleVendorActiveMock,
} = vi.hoisted(() => ({
  fetchVendorsMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchAllVendorTransactionsMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchVendorLedgerMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchVendorRequestsMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  toggleVendorActiveMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
}));

vi.mock('@/lib/cashflow-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/cashflow-api')>('@/lib/cashflow-api');
  return {
    ...actual,
    fetchVendors: fetchVendorsMock,
    fetchAllVendorTransactions: fetchAllVendorTransactionsMock,
    fetchVendorLedger: fetchVendorLedgerMock,
    fetchVendorRequests: fetchVendorRequestsMock,
    toggleVendorActive: toggleVendorActiveMock,
    fetchVendorTransactionAudit: vi.fn(() => Promise.resolve([])),
    approveVendorRequest: vi.fn(() => Promise.resolve({})),
    dismissVendorRequest: vi.fn(() => Promise.resolve({})),
    // The attachment list prefetches a signed URL per row on mount.
    getVendorTransactionAttachmentSignedUrl: vi.fn((id: number) =>
      Promise.resolve({ url: `https://r2.example/${id}`, expires_at: '' }),
    ),
  };
});

vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({ has: () => true, hasAny: () => true, list: ['cashflow.manage'] }),
}));
vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
// Isolate the page — these dialogs have their own specs.
vi.mock('@/components/cashflow/vendor-form-dialog', () => ({
  VendorFormDialog: ({ open }: { open: boolean }) => (open ? <div data-testid="vendor-form" /> : null),
}));
vi.mock('@/components/cashflow/vendor-purchase-dialog', () => ({
  VendorPurchaseDialog: ({ open }: { open: boolean }) => (open ? <div data-testid="vendor-purchase" /> : null),
}));
vi.mock('@/components/cashflow/vendor-deliver-dialog', () => ({
  VendorDeliverDialog: ({ open }: { open: boolean }) => (open ? <div data-testid="vendor-deliver" /> : null),
}));
vi.mock('@/components/cashflow/audit-trail-dialog', () => ({
  AuditTrailDialog: ({ open }: { open: boolean }) => (open ? <div data-testid="audit" /> : null),
}));

import CashFlowVendorsPage from './cashflow-vendors';

const VENDORS = {
  data: [
    { id: 7, name: 'Acme Supplies', contact_person: 'Jane', phone: '111', email: null, is_active: 1, cached_balance: 5000, payment_terms: 'net_30' },
    { id: 8, name: 'Globex', contact_person: 'Bob', phone: '222', email: null, is_active: 0, cached_balance: 0, payment_terms: 'upfront' },
  ],
  meta: { current_page: 1, last_page: 1, per_page: 100, total: 2 },
};

const txRow = (over: Record<string, unknown> = {}) => ({
  id: 101,
  vendor_id: 7,
  type: 'purchase',
  status: 'delivered',
  amount: 1500,
  description: 'Gloves',
  reference_no: 'PO-1',
  attachment_url: null,
  transaction_date: '2026-05-13',
  is_for_general: 0,
  for_branch_id: null,
  expense_id: null,
  created_at: '2026-05-13T10:00:00Z',
  vendor: { id: 7, name: 'Acme Supplies' },
  running_balance: 1500,
  ...over,
});

const ledgerResp = (over: Record<string, unknown> = {}) => ({
  vendor: { id: 7, name: 'Acme Supplies', contact_person: 'Jane', phone: '111', is_active: 1, payment_terms: 'net_30', cached_balance: 5000 },
  opening_balance: 1000,
  closing_balance: 4321,
  date_from: '2026-05-01',
  date_to: '2026-05-17',
  period_stats: { total_purchases: 6543, total_payments: 3222, net: 3321, count: 3 },
  transactions: { data: [txRow()], current_page: 1, last_page: 1, per_page: 25, total: 1 },
  ...over,
});

const unifiedResp = (rows: unknown[] = [txRow()]) => ({
  vendor: null,
  opening_balance: 0,
  closing_balance: 9999,
  date_from: '2026-05-01',
  date_to: '2026-05-17',
  period_stats: { total_purchases: 1, total_payments: 2, net: -1, count: rows.length },
  transactions: { data: rows, current_page: 1, last_page: 1, per_page: 25, total: rows.length },
});

function wrap(children: ReactNode, path = '/cashflow/vendors') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return (
    <MemoryRouter initialEntries={[path]}>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </MemoryRouter>
  );
}

afterEach(() => {
  fetchVendorsMock.mockReset();
  fetchAllVendorTransactionsMock.mockReset();
  fetchVendorLedgerMock.mockReset();
  fetchVendorRequestsMock.mockReset();
  toggleVendorActiveMock.mockReset();
});

function primeDefaults() {
  fetchVendorsMock.mockResolvedValue(VENDORS);
  fetchVendorRequestsMock.mockResolvedValue({ data: [], meta: { current_page: 1, last_page: 1, per_page: 25, total: 0 } });
  fetchAllVendorTransactionsMock.mockResolvedValue(unifiedResp());
  fetchVendorLedgerMock.mockResolvedValue(ledgerResp());
}

describe('CashFlowVendorsPage — shell', () => {
  it('renders the master-detail shell: header, rail, contextual search; default = unified', async () => {
    primeDefaults();
    render(wrap(<CashFlowVendorsPage />));

    expect(await screen.findByRole('heading', { name: /^Vendors$/ })).toBeInTheDocument();
    const rail = await screen.findByTestId('vendor-rail');
    expect(within(rail).getByTestId('rail-all-vendors')).toBeInTheDocument();
    const row7 = await within(rail).findByTestId('vendor-rail-row-7');
    expect(row7).toBeInTheDocument();
    // Master-detail affordance: each rail row carries the click-through
    // chevron (same as Cash Movements).
    expect(row7.querySelector('.lucide-chevron-right')).not.toBeNull();
    // Two distinct searchboxes: rail filter + panel search.
    expect(screen.getByRole('searchbox', { name: /filter vendors/i })).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: /search records/i })).toBeInTheDocument();
    // The Active/Inactive rail filter was removed.
    expect(within(rail).queryByRole('button', { name: /^Active$/i })).toBeNull();
    await waitFor(() => expect(fetchAllVendorTransactionsMock).toHaveBeenCalled());
    expect(fetchVendorLedgerMock).not.toHaveBeenCalled();
  });
});

describe('CashFlowVendorsPage — G1 ledger KPIs', () => {
  it('binds Period purchases/payments + Outstanding to period_stats/closing_balance (not "—")', async () => {
    primeDefaults();
    render(wrap(<CashFlowVendorsPage />, '/cashflow/vendors?vendor=7'));

    await waitFor(() =>
      expect(fetchVendorLedgerMock).toHaveBeenCalledWith(7, expect.anything(), expect.anything()),
    );
    // period_stats.total_purchases = 6543, total_payments = 3222,
    // closing_balance = 4321, opening_balance = 1000 — all must render.
    await screen.findByText(/6,543/);
    expect(screen.getByText(/3,222/)).toBeInTheDocument();
    expect(screen.getByText(/4,321/)).toBeInTheDocument();
    expect(screen.getByText(/1,000/)).toBeInTheDocument();
    // The redundant "Period — …" caption inside the KPI strip is gone;
    // the resolved month-to-date window (date_from 2026-05-01 →
    // date_to 2026-05-17) is now surfaced on the Date range pill, which
    // owns "what period is this?". KPI labels ("Period orders" etc.)
    // remain, so match the caption form specifically.
    expect(screen.queryByText(/Period —/)).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Date range: May 1.*May 17, 26/ }),
    ).toBeInTheDocument();
    for (const l of ['Opening balance', 'Period orders', 'Period payments', 'Outstanding']) {
      expect(screen.getByText(l)).toBeInTheDocument();
    }
  });
});

describe('CashFlowVendorsPage — G2 request review', () => {
  it('shows requester + note in a review dialog with explicit Approve/Dismiss', async () => {
    const user = userEvent.setup();
    fetchVendorsMock.mockResolvedValue(VENDORS);
    fetchAllVendorTransactionsMock.mockResolvedValue(unifiedResp());
    fetchVendorLedgerMock.mockResolvedValue(ledgerResp());
    fetchVendorRequestsMock.mockResolvedValue({
      data: [
        {
          id: 55,
          account_id: 1,
          name: 'New Vendor Co',
          contact_person: 'Sam',
          phone: '999',
          email: null,
          payment_terms: 'net_15',
          category_id: 3,
          opening_balance: 0,
          address: null,
          note: 'We buy consumables here monthly',
          status: 'pending',
          admin_notes: null,
          requested_by: 42,
          vendor_id: null,
          created_at: '2026-05-16T10:00:00Z',
          requester: { id: 42, name: 'Asma Khan' },
        },
      ],
      meta: { current_page: 1, last_page: 1, per_page: 25, total: 1 },
    });

    render(wrap(<CashFlowVendorsPage />));
    const rail = await screen.findByTestId('vendor-rail');
    // Requester shown in the rail row (was always "—" pre-fix).
    const reqRow = await within(rail).findByTestId('vendor-request-row-55');
    expect(reqRow.textContent).toMatch(/Asma Khan/);

    await user.click(reqRow);
    // Review dialog surfaces the submitted note + explicit actions.
    const dlg = await screen.findByRole('dialog');
    expect(within(dlg).getByText(/We buy consumables here monthly/)).toBeInTheDocument();
    expect(within(dlg).getByText(/Asma Khan/)).toBeInTheDocument();
    expect(within(dlg).getByRole('button', { name: /Approve/ })).toBeInTheDocument();
    expect(within(dlg).getByRole('button', { name: /Dismiss/ })).toBeInTheDocument();
  });
});

describe('CashFlowVendorsPage — G3 empty state', () => {
  it('empty-state cell spans every column (unified)', async () => {
    fetchVendorsMock.mockResolvedValue(VENDORS);
    fetchVendorRequestsMock.mockResolvedValue({ data: [], meta: { current_page: 1, last_page: 1, per_page: 25, total: 0 } });
    fetchAllVendorTransactionsMock.mockResolvedValue(unifiedResp([]));
    render(wrap(<CashFlowVendorsPage />));

    const cell = await screen.findByText(/No vendor transactions yet\./);
    const td = cell.closest('td');
    const headerCount = screen.getAllByRole('columnheader').length;
    expect(td?.getAttribute('colspan')).toBe(String(headerCount));
  });
});

describe('CashFlowVendorsPage — type on Amount (no Type column)', () => {
  it('encodes purchase/payment via sign + sr-only word; no Type column', async () => {
    fetchVendorsMock.mockResolvedValue(VENDORS);
    fetchVendorRequestsMock.mockResolvedValue({ data: [], meta: { current_page: 1, last_page: 1, per_page: 25, total: 0 } });
    fetchAllVendorTransactionsMock.mockResolvedValue(
      unifiedResp([
        txRow({ id: 401, type: 'purchase', status: 'ordered', amount: 1500, expense_id: 909, attachment_url: 'https://drive.google.com/x' }),
        txRow({ id: 402, type: 'payment', amount: 900, status: null }),
      ]),
    );
    render(wrap(<CashFlowVendorsPage />));

    const pRow = await screen.findByTestId('vendor-tx-401');
    const yRow = await screen.findByTestId('vendor-tx-402');

    // The dedicated Type column is gone (width reclaimed).
    expect(screen.queryByRole('columnheader', { name: /^Type$/i })).toBeNull();
    // Decorative row indicators removed — cell is just the signed figure
    // (attachment / expense source live in the detail drawer).
    expect(within(pRow).queryByLabelText(/From an expense/i)).toBeNull();
    expect(within(pRow).queryByLabelText(/Has attachment/i)).toBeNull();

    // Sign distinguishes the two without relying on colour alone…
    expect(within(pRow).getByText('+')).toBeInTheDocument();
    expect(within(yRow).getByText('-')).toBeInTheDocument();
    // …and the type word is still exposed for assistive tech.
    expect(within(pRow).getByText('Order')).toBeInTheDocument();
    expect(within(yRow).getByText('Payment')).toBeInTheDocument();

    // Dedicated Status column: purchases show ordered/delivered; the
    // legacy inline subline badge is gone (no duplication). Payments
    // have no lifecycle → muted dash.
    expect(screen.getByRole('columnheader', { name: /^Status$/i })).toBeInTheDocument();
    expect(within(pRow).getByText('Awaiting delivery')).toBeInTheDocument();
    expect(within(yRow).queryByText(/^(ordered|delivered)$/i)).toBeNull();
  });
});

describe('CashFlowVendorsPage — unified Vendor column', () => {
  it('clamps a long vendor name to 2 lines and keeps the full name in the title', async () => {
    fetchVendorsMock.mockResolvedValue(VENDORS);
    fetchVendorRequestsMock.mockResolvedValue({
      data: [],
      meta: { current_page: 1, last_page: 1, per_page: 25, total: 0 },
    });
    const longName = 'Standard Capital Securities (Pvt) Limited Hyderabad';
    fetchAllVendorTransactionsMock.mockResolvedValue(
      unifiedResp([txRow({ id: 777, vendor: { id: 9, name: longName } })]),
    );

    render(wrap(<CashFlowVendorsPage />));

    const row = await screen.findByTestId('vendor-tx-777');
    const name = within(row).getByText(longName);
    // Hard 2-line cap → every row stays the same height regardless of
    // how long the vendor name is.
    expect(name).toHaveClass('line-clamp-2');
    // No information lost: the full name is available on hover.
    expect(name).toHaveAttribute('title', longName);
  });
});

describe('CashFlowVendorsPage — expense-linked description', () => {
  it('shows the source expense real description, not the boilerplate', async () => {
    fetchVendorsMock.mockResolvedValue(VENDORS);
    fetchVendorRequestsMock.mockResolvedValue({ data: [], meta: { current_page: 1, last_page: 1, per_page: 25, total: 0 } });
    fetchAllVendorTransactionsMock.mockResolvedValue(
      unifiedResp([
        txRow({
          id: 624,
          type: 'payment',
          status: null,
          description: 'Payment via expense #624',
          reference_no: null,
          expense_id: 624,
          expense: { id: 624, description: 'Monthly office rent', expense_date: '2026-05-12', attachment_url: null },
          creator: { id: 1, name: 'Mr Murtaza Zaidi' },
        }),
      ]),
    );
    render(wrap(<CashFlowVendorsPage />));

    const row = await screen.findByTestId('vendor-tx-624');
    expect(within(row).getByText('Monthly office rent')).toBeInTheDocument();
    expect(within(row).getByText(/Payment #624 · by Mr Murtaza Zaidi/)).toBeInTheDocument();
    expect(within(row).queryByText('Payment via expense #624')).toBeNull();
  });
});

describe('CashFlowVendorsPage — deep link + reset', () => {
  it('?vendor= opens that ledger; All vendors clears it; filters reset on switch', async () => {
    const user = userEvent.setup();
    primeDefaults();
    render(wrap(<CashFlowVendorsPage />, '/cashflow/vendors?vendor=7'));

    await waitFor(() => expect(fetchVendorLedgerMock).toHaveBeenCalled());
    const panelSearch = screen.getByRole('searchbox', { name: /search records/i });
    await user.type(panelSearch, 'gloves');
    expect(panelSearch).toHaveValue('gloves');

    const rail = await screen.findByTestId('vendor-rail');
    await user.click(within(rail).getByTestId('rail-all-vendors'));
    await waitFor(() => expect(fetchAllVendorTransactionsMock).toHaveBeenCalled());
    // Switching back to "all" resets the panel search.
    expect(screen.getByRole('searchbox', { name: /search records/i })).toHaveValue('');
  });

  it('keeps the date range across vendor switches (cross-vendor lens)', async () => {
    const user = userEvent.setup();
    primeDefaults();
    render(wrap(<CashFlowVendorsPage />, '/cashflow/vendors?vendor=7'));

    await waitFor(() => expect(fetchVendorLedgerMock).toHaveBeenCalled());

    // Set a date range via the pill's picker (the "Today" preset
    // applies immediately).
    // `^Date range` matches the pill trigger in any state (empty /
    // resolved / active) without colliding with "Clear Date range".
    await user.click(await screen.findByRole('button', { name: /^Date range/i }));
    await user.click(await screen.findByRole('button', { name: 'Today' }));
    // Pill is now an active user filter → it exposes a Clear control.
    expect(
      await screen.findByRole('button', { name: /Clear Date range/i }),
    ).toBeInTheDocument();

    // Navigate to another vendor view.
    const rail = await screen.findByTestId('vendor-rail');
    await user.click(within(rail).getByTestId('rail-all-vendors'));
    await waitFor(() => expect(fetchAllVendorTransactionsMock).toHaveBeenCalled());

    // The date range must still be applied (not cleared on switch).
    expect(
      screen.getByRole('button', { name: /Clear Date range/i }),
    ).toBeInTheDocument();
    // …and it was carried into the new vendor view's fetch.
    const lastCall = fetchAllVendorTransactionsMock.mock.calls.at(-1);
    expect(lastCall?.[0]).toEqual(
      expect.objectContaining({
        date_from: expect.any(String),
        date_to: expect.any(String),
      }),
    );
  });
});

describe('CashFlowVendorsPage — detail drawer', () => {
  it('clicking a row opens the detail drawer with audit trail; no inline action column', async () => {
    const user = userEvent.setup();
    fetchVendorsMock.mockResolvedValue(VENDORS);
    fetchVendorRequestsMock.mockResolvedValue({ data: [], meta: { current_page: 1, last_page: 1, per_page: 25, total: 0 } });
    fetchVendorLedgerMock.mockResolvedValue(
      ledgerResp({ transactions: { data: [txRow({ id: 303 })], current_page: 1, last_page: 1, per_page: 25, total: 1 } }),
    );
    render(wrap(<CashFlowVendorsPage />, '/cashflow/vendors?vendor=7'));

    const row = await screen.findByTestId('vendor-tx-303');
    // No inline action buttons on the row (column reclaimed).
    expect(within(row).queryByRole('button')).toBeNull();
    expect(within(row).queryByRole('link')).toBeNull();

    await user.click(row);
    const drawer = await screen.findByRole('dialog');
    // Audit trail renders inline at the bottom of the drawer.
    expect(within(drawer).getByText(/Audit trail/i)).toBeInTheDocument();
    // A delivered, non-expense purchase exposes Edit + Delete in the footer.
    expect(within(drawer).getByRole('button', { name: /Edit/ })).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: /Delete/ })).toBeInTheDocument();
    // Header badge shows the lifecycle transition, not a redundant
    // raw-type "purchase" badge (the eyebrow already says "Order").
    expect(within(drawer).getByText('Ordered → Delivered')).toBeInTheDocument();
    expect(within(drawer).queryByText('purchase')).toBeNull();
  });

  it('drawer status badge: ordered purchase = "Awaiting delivery"; payment = none', async () => {
    const user = userEvent.setup();
    fetchVendorsMock.mockResolvedValue(VENDORS);
    fetchVendorRequestsMock.mockResolvedValue({ data: [], meta: { current_page: 1, last_page: 1, per_page: 25, total: 0 } });
    fetchVendorLedgerMock.mockResolvedValue(
      ledgerResp({
        transactions: {
          data: [
            txRow({ id: 511, type: 'purchase', status: 'ordered' }),
            txRow({ id: 512, type: 'payment', description: 'Bank payment' }),
          ],
          current_page: 1, last_page: 1, per_page: 25, total: 2,
        },
      }),
    );
    render(wrap(<CashFlowVendorsPage />, '/cashflow/vendors?vendor=7'));

    // Ordered purchase → pending state, no transition badge. ("Awaiting
    // delivery" shows in both the header badge and the Status row.)
    await user.click(await screen.findByTestId('vendor-tx-511'));
    let drawer = await screen.findByRole('dialog');
    expect(
      within(drawer).getAllByText('Awaiting delivery').length,
    ).toBeGreaterThan(0);
    expect(within(drawer).queryByText('Ordered → Delivered')).toBeNull();
    expect(within(drawer).queryByText('purchase')).toBeNull();

    await user.keyboard('{Escape}');

    // Payment → atomic, no status badge at all (and no "payment" badge).
    await user.click(await screen.findByTestId('vendor-tx-512'));
    drawer = await screen.findByRole('dialog');
    expect(within(drawer).queryByText('Awaiting delivery')).toBeNull();
    expect(within(drawer).queryByText('Ordered → Delivered')).toBeNull();
    expect(within(drawer).queryByText('payment')).toBeNull();
  });

  it('drawer lists each R2 attachment as its own openable row (not one "N files" chip) plus the legacy Drive link', async () => {
    const user = userEvent.setup();
    fetchVendorsMock.mockResolvedValue(VENDORS);
    fetchVendorRequestsMock.mockResolvedValue({ data: [], meta: { current_page: 1, last_page: 1, per_page: 25, total: 0 } });
    fetchVendorLedgerMock.mockResolvedValue(
      ledgerResp({
        transactions: {
          data: [
            txRow({
              id: 404,
              attachment_url: 'https://drive.google.com/file/d/x/view',
              attachments: [
                { id: 11, file_name: 'invoice.pdf', mime_type: 'application/pdf', file_size: 2048, sha256: 'a' },
                { id: 12, file_name: 'receipt.png', mime_type: 'image/png', file_size: 4096, sha256: 'b' },
              ],
            }),
          ],
          current_page: 1,
          last_page: 1,
          per_page: 25,
          total: 1,
        },
      }),
    );
    render(wrap(<CashFlowVendorsPage />, '/cashflow/vendors?vendor=7'));

    await user.click(await screen.findByTestId('vendor-tx-404'));
    const drawer = await screen.findByRole('dialog');
    // Legacy Drive link coexists with the per-file rows.
    expect(within(drawer).getByRole('link', { name: /Drive link/i })).toBeInTheDocument();
    // Each file is its own row — both are individually openable, and the
    // old "N files" rollup chip is gone.
    expect(within(drawer).getByRole('button', { name: /Open invoice\.pdf/i })).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: /Open receipt\.png/i })).toBeInTheDocument();
    expect(within(drawer).queryByText(/\d+ files?/i)).toBeNull();

    // Clicking a file opens the in-app preview popup focused on it (not a
    // new browser tab) — the gallery dialog is named "Attachment preview".
    await user.click(within(drawer).getByRole('button', { name: /Open receipt\.png/i }));
    const preview = await screen.findByRole('dialog', { name: /Attachment preview/i });
    expect(within(preview).getByText('receipt.png')).toBeInTheDocument();
  });

  it('G6: expense-linked tx shows the source-expense link and NO Edit/Delete (manage via the expense)', async () => {
    const user = userEvent.setup();
    fetchVendorsMock.mockResolvedValue(VENDORS);
    fetchVendorRequestsMock.mockResolvedValue({ data: [], meta: { current_page: 1, last_page: 1, per_page: 25, total: 0 } });
    fetchVendorLedgerMock.mockResolvedValue(
      ledgerResp({
        transactions: {
          data: [
            txRow({
              id: 202,
              expense_id: 909,
              description: 'Payment via expense #909',
              expense: { id: 909, description: 'Quarterly insurance', expense_date: '2026-05-10', attachment_url: null },
            }),
          ],
          current_page: 1,
          last_page: 1,
          per_page: 25,
          total: 1,
        },
      }),
    );
    render(wrap(<CashFlowVendorsPage />, '/cashflow/vendors?vendor=7'));

    await user.click(await screen.findByTestId('vendor-tx-202'));
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByRole('link', { name: /Payment #909/i })).toBeInTheDocument();
    // Description row uses the source expense's real text, not the boilerplate.
    expect(within(drawer).getByText('Quarterly insurance')).toBeInTheDocument();
    expect(within(drawer).queryByText('Payment via expense #909')).toBeNull();
    expect(within(drawer).queryByRole('button', { name: /^Edit$/ })).toBeNull();
    expect(within(drawer).queryByRole('button', { name: /^Delete$/ })).toBeNull();
  });
});

describe('CashFlowVendorsPage — vendor actions live in the detail header', () => {
  it('rail rows have no inline Edit/Activate; selecting a vendor exposes them in the header and toggling hits the API', async () => {
    const user = userEvent.setup();
    primeDefaults();
    toggleVendorActiveMock.mockResolvedValue({ id: 7, is_active: 0 });
    render(wrap(<CashFlowVendorsPage />));

    // Rail row is click-to-select only — no per-row controls.
    const railRow = await screen.findByTestId('vendor-rail-row-7');
    expect(within(railRow).queryByRole('button')).toBeNull();

    await user.click(railRow);
    await waitFor(() =>
      expect(fetchVendorLedgerMock).toHaveBeenCalledWith(7, expect.anything(), expect.anything()),
    );

    // The detail that opens on click carries Edit + the shared one-tap
    // status switch (no per-row controls in the rail).
    expect(await screen.findByRole('button', { name: /Edit vendor/i })).toBeInTheDocument();
    // The "Balance due" badge is gone — outstanding lives in the KPI strip.
    expect(screen.queryByText(/Balance due/i)).toBeNull();
    // Deactivate is now a one-tap switch — fires the API immediately,
    // no confirmation dialog (consistent with Categories/Pools/Staff).
    await user.click(screen.getByRole('switch', { name: /Deactivate vendor/i }));
    await waitFor(() => expect(toggleVendorActiveMock).toHaveBeenCalledWith(7));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Activate is a one-tap switch — no confirm prompt', async () => {
    const user = userEvent.setup();
    fetchVendorsMock.mockResolvedValue(VENDORS);
    fetchVendorRequestsMock.mockResolvedValue({ data: [], meta: { current_page: 1, last_page: 1, per_page: 25, total: 0 } });
    fetchVendorLedgerMock.mockResolvedValue(
      ledgerResp({ vendor: { id: 7, name: 'Acme Supplies', is_active: 0, payment_terms: 'net_30', cached_balance: 5000 } }),
    );
    toggleVendorActiveMock.mockResolvedValue({ id: 7, is_active: 1 });
    render(wrap(<CashFlowVendorsPage />, '/cashflow/vendors?vendor=7'));

    await user.click(await screen.findByRole('switch', { name: /Activate vendor/i }));
    await waitFor(() => expect(toggleVendorActiveMock).toHaveBeenCalledWith(7));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('CashFlowVendorsPage — record order entry + rail add', () => {
  it('top action is "New order" and opens the purchase dialog globally', async () => {
    const user = userEvent.setup();
    primeDefaults();
    render(wrap(<CashFlowVendorsPage />));

    const recordOrder = await screen.findByRole('button', { name: /New order/i });
    // The create/request entry is gone from the top-right.
    expect(screen.queryByRole('button', { name: /Request vendor/i })).toBeNull();
    await user.click(recordOrder);
    expect(await screen.findByTestId('vendor-purchase')).toBeInTheDocument();
  });

  it('rail has a pinned "New vendor" action that opens the vendor form', async () => {
    const user = userEvent.setup();
    primeDefaults();
    render(wrap(<CashFlowVendorsPage />));

    const rail = await screen.findByTestId('vendor-rail');
    await user.click(await within(rail).findByRole('button', { name: /New vendor/i }));
    expect(await screen.findByTestId('vendor-form')).toBeInTheDocument();
  });

  it('the vendor detail header no longer carries an in-ledger Record purchase button', async () => {
    primeDefaults();
    render(wrap(<CashFlowVendorsPage />, '/cashflow/vendors?vendor=7'));

    await waitFor(() => expect(fetchVendorLedgerMock).toHaveBeenCalled());
    await screen.findByRole('button', { name: /Edit vendor/i });
    expect(screen.queryByRole('button', { name: /Record purchase/i })).toBeNull();
  });
});

describe('CashFlowVendorsPage — quick filters (Type + Status as chips)', () => {
  it('Type/Status are chips under the search; no top pills or global Clear', async () => {
    const user = userEvent.setup();
    primeDefaults();
    render(wrap(<CashFlowVendorsPage />));

    await screen.findByTestId('vendor-rail');
    // Single "Quick filters" labelled row (standard across cash-flow
    // pages); scoped via the testid for robustness.
    const qf = screen.getByTestId('quick-filters');
    expect(within(qf).getByText(/Quick filters/i)).toBeInTheDocument();
    for (const name of ['Orders', 'Payments', 'Awaiting delivery', 'Delivered']) {
      expect(within(qf).getByRole('button', { name })).toBeInTheDocument();
    }
    // Only Date stays on top; the global Clear button is gone (each
    // chip/pill clears itself).
    expect(screen.queryByRole('button', { name: /^Clear$/i })).toBeNull();

    await user.click(within(qf).getByRole('button', { name: 'Orders' }));
    await waitFor(() =>
      expect(fetchAllVendorTransactionsMock).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'purchase' }),
        expect.anything(),
      ),
    );
  });
});

describe('CashFlowVendorsPage — CSV export availability', () => {
  it('Export CSV shows on All vendors (unified) and for a selected vendor', async () => {
    primeDefaults();
    const { unmount } = render(wrap(<CashFlowVendorsPage />));
    // Regression: the button used to be hidden on the unified view
    // because the export was vendor-scoped only.
    expect(await screen.findByRole('button', { name: /Export CSV/i })).toBeInTheDocument();
    unmount();

    render(wrap(<CashFlowVendorsPage />, '/cashflow/vendors?vendor=7'));
    await waitFor(() => expect(fetchVendorLedgerMock).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: /Export CSV/i })).toBeInTheDocument();
  });

  it('Export CSV prompts for confirmation before downloading', async () => {
    const user = userEvent.setup();
    primeDefaults();
    render(wrap(<CashFlowVendorsPage />));

    await user.click(await screen.findByRole('button', { name: /Export CSV/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: /^Export$/ })).toBeInTheDocument();
  });
});

describe('CashFlowVendorsPage — rail sort chips', () => {
  it('replaces the Sort dropdown with single-select chips that re-query', async () => {
    const user = userEvent.setup();
    primeDefaults();
    render(wrap(<CashFlowVendorsPage />));

    const rail = await screen.findByTestId('vendor-rail');
    // No Sort dropdown pill anymore.
    expect(within(rail).queryByRole('button', { name: /^Sort/i })).toBeNull();
    // Segmented chips present; default active = A-Z (name).
    const azChip = within(rail).getByRole('button', { name: 'A–Z' });
    expect(azChip).toHaveAttribute('aria-pressed', 'true');

    await user.click(within(rail).getByRole('button', { name: 'Owed ↓' }));
    await waitFor(() =>
      expect(fetchVendorsMock).toHaveBeenCalledWith(
        expect.objectContaining({ sort: 'outstanding_desc' }),
        expect.anything(),
        expect.anything(),
        expect.anything(),
      ),
    );
  });
});

describe('CashFlowVendorsPage — panel search matches the shown description', () => {
  it('expense-linked rows are findable by their displayed (expense) text, not just the boilerplate', async () => {
    const user = userEvent.setup();
    fetchVendorsMock.mockResolvedValue(VENDORS);
    fetchVendorRequestsMock.mockResolvedValue({ data: [], meta: { current_page: 1, last_page: 1, per_page: 25, total: 0 } });
    fetchAllVendorTransactionsMock.mockResolvedValue(
      unifiedResp([
        txRow({
          id: 617,
          type: 'payment',
          status: null,
          description: 'Payment via expense #617',
          reference_no: null,
          expense_id: 617,
          expense: { id: 617, description: 'Paid to AHMAD ENTERPRISES Saffrin for FSD', expense_date: '2026-04-06', attachment_url: null },
          vendor: { id: 9, name: 'Ahmad Traders Safrin FSD' },
        }),
      ]),
    );
    render(wrap(<CashFlowVendorsPage />));

    const search = screen.getByRole('searchbox', { name: /search records/i });
    // "ahmad en" only appears in the expense description ("...AHMAD
    // ENTERPRISES..."), not vendor name nor the boilerplate t.description.
    await user.type(search, 'ahmad en');
    expect(await screen.findByTestId('vendor-tx-617')).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, 'zzz-no-match');
    expect(screen.queryByTestId('vendor-tx-617')).toBeNull();
  });
});
