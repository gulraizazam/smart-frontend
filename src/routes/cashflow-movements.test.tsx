import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';

/**
 * Pins the master-detail Cash Movements page:
 *   - Wallets rail renders pools + staff with their current balances.
 *   - Global movements list (right pane, no wallet selected) renders rows
 *     of every kind and forwards filters to fetchMovements.
 *   - Clicking a wallet in the rail OR in a movement row flips the right
 *     pane to that wallet's ledger.
 *   - Back button restores the global list.
 *   - `?focus=<kind>:<id>` still highlights a row in the global list
 *     (backwards-compat with bare numeric form preserved).
 */

const {
  fetchMovementsMock,
  fetchMovementsFormDataMock,
  fetchCashFlowPoolsMock,
  fetchStaffSummaryMock,
  fetchStaffLedgerMock,
  fetchPoolLedgerMock,
  voidMovementMock,
  permissionsHasMock,
} = vi.hoisted(() => ({
  fetchMovementsMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchMovementsFormDataMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchCashFlowPoolsMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchStaffSummaryMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchStaffLedgerMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchPoolLedgerMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  voidMovementMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(() => Promise.resolve()),
  permissionsHasMock: vi.fn<(slug: string) => boolean>(() => true),
}));

vi.mock('@/lib/cashflow-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/cashflow-api')>(
    '@/lib/cashflow-api',
  );
  return {
    ...actual,
    fetchMovements: fetchMovementsMock,
    fetchMovementsFormData: fetchMovementsFormDataMock,
    fetchCashFlowPools: fetchCashFlowPoolsMock,
    fetchStaffSummary: fetchStaffSummaryMock,
    fetchStaffLedger: fetchStaffLedgerMock,
    fetchPoolLedger: fetchPoolLedgerMock,
    fetchMovementAudit: vi.fn(),
    voidMovement: voidMovementMock,
  };
});

vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({
    has: (slug: string) => permissionsHasMock(slug),
    hasAny: () => true,
    list: ['cashflow_manage'],
  }),
}));

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock('@/components/cashflow/movement-form-dialog', () => ({
  MovementFormDialog: ({ open }: { open: boolean }) =>
    open ? <div data-testid="movement-form-dialog" /> : null,
}));

vi.mock('@/components/cashflow/audit-trail-dialog', () => ({
  AuditTrailDialog: () => null,
}));

import CashFlowMovementsPage from './cashflow-movements';

const TRANSFER = {
  id: 42,
  kind: 'transfer' as const,
  date: '2026-05-13',
  amount: 5000,
  source: { type: 'pool' as const, id: 1, name: 'HQ Cash' },
  dest: { type: 'pool' as const, id: 2, name: 'Branch Cash' },
  description: 'Float top-up',
  reference_no: 'DEP-2026-0001',
  method: 'physical_cash' as const,
  attachment_url: 'https://drive.google.com/file/d/abc/view',
  status: 'active' as const,
  voided_at: null,
  void_reason: null,
  created_by: 1,
  creator: { id: 1, name: 'Shahid' },
  created_at: '2026-05-13T10:00:00Z',
};

const ADVANCE = {
  id: 99,
  kind: 'staff_advance' as const,
  date: '2026-05-12',
  amount: 1500,
  source: { type: 'pool' as const, id: 1, name: 'HQ Cash' },
  dest: { type: 'staff' as const, id: 19, name: 'Asma' },
  description: 'Travel advance',
  reference_no: null,
  method: null,
  attachment_url: null,
  status: 'active' as const,
  voided_at: null,
  void_reason: null,
  created_by: 1,
  creator: { id: 1, name: 'Shahid' },
  created_at: '2026-05-12T10:00:00Z',
};

const POOLS = [
  { id: 1, name: 'HQ Cash', type: 'head_office_cash' as const, account_id: 1, location_id: null, opening_balance: 0, cached_balance: 50000, is_active: 1 },
  { id: 2, name: 'Branch Cash', type: 'branch_cash' as const, account_id: 1, location_id: 5, opening_balance: 0, cached_balance: 5000, is_active: 1 },
];

const STAFF_SUMMARY = [
  { user_id: 19, name: 'Asma', is_advance_eligible: 1, total_advances: 5000, total_returns: 2000, total_expenses: 0, outstanding: 3000 },
  { user_id: 23, name: 'Hassan', is_advance_eligible: 1, total_advances: 1000, total_returns: 0, total_expenses: 0, outstanding: 1000 },
];

function listResponse(rows: unknown[]) {
  return {
    data: rows,
    meta: { current_page: 1, last_page: 1, per_page: 25, total: rows.length },
  };
}

function wrap(children: ReactNode, initialPath = '/cashflow/movements') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return (
    <MemoryRouter initialEntries={[initialPath]}>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </MemoryRouter>
  );
}

afterEach(() => {
  fetchMovementsMock.mockReset();
  fetchMovementsFormDataMock.mockReset();
  fetchCashFlowPoolsMock.mockReset();
  fetchStaffSummaryMock.mockReset();
  fetchStaffLedgerMock.mockReset();
  fetchPoolLedgerMock.mockReset();
  voidMovementMock.mockReset();
  voidMovementMock.mockImplementation(() => Promise.resolve());
  permissionsHasMock.mockReset();
  permissionsHasMock.mockImplementation(() => true);
});

// ---------------------------------------------------------------------
// Wallets rail
// ---------------------------------------------------------------------

describe('CashFlowMovementsPage — KPI strip', () => {
  it('renders 4 KPI tiles aggregating pools + staff data', async () => {
    fetchMovementsMock.mockResolvedValue(listResponse([]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);

    render(wrap(<CashFlowMovementsPage />));

    // KPI labels are uppercase text — match the three distinct ones (the
    // "Wallets" label collides with the rail's section header, so use the
    // sub-label for that tile instead).
    await screen.findByText(/Cash on hand/i);
    expect(screen.getByText(/Staff outstanding/i)).toBeInTheDocument();
    expect(screen.getByText(/7-day movements/i)).toBeInTheDocument();
  });
});

describe('CashFlowMovementsPage — wallets rail', () => {
  it('renders pools + staff with their balances', async () => {
    fetchMovementsMock.mockResolvedValue(listResponse([]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);

    render(wrap(<CashFlowMovementsPage />));

    // Rail rows — main button + a separate hover "+" button. Match the
    // main row's accessible name, which starts with the wallet name.
    await screen.findByRole('button', { name: /^HQ Cash/i });
    expect(screen.getByRole('button', { name: /^Branch Cash/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Asma/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Hassan/i })).toBeInTheDocument();
  });

  it('renders a hover "+" affordance per wallet row that opens the create dialog pre-filled', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);

    render(wrap(<CashFlowMovementsPage />));
    await screen.findByRole('button', { name: /^HQ Cash/i });

    const quickNew = screen.getByRole('button', { name: /New movement from HQ Cash/i });
    await user.click(quickNew);
    expect(await screen.findByTestId('movement-form-dialog')).toBeInTheDocument();
  });

  it('clicking a staff wallet swaps the right pane to that ledger', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);
    fetchStaffLedgerMock.mockResolvedValue({
      user: { id: 19, name: 'Asma', is_advance_eligible: 1 },
      advances: [],
      returns: [],
      expenses: [],
      transfers_in: [],
      transfers_out: [],
      total_advances: 5000,
      total_returns: 2000,
      total_expenses: 0,
      total_transfers_in: 0,
      total_transfers_out: 0,
      outstanding: 3000,
    });

    render(wrap(<CashFlowMovementsPage />));
    await screen.findByText('Asma');

    // Initial right pane = global movements list (empty state copy).
    expect(screen.getByText(/No cash movements recorded yet/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Asma/i }));

    await waitFor(() => {
      // Heading in the ledger panel.
      expect(screen.getByRole('heading', { name: 'Asma', level: 2 })).toBeInTheDocument();
    });
    expect(fetchStaffLedgerMock).toHaveBeenCalledWith(19, undefined, expect.anything());
  });

  it('clicking a pool wallet shows its ledger using fetchPoolLedger', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);
    fetchPoolLedgerMock.mockResolvedValue([]);

    render(wrap(<CashFlowMovementsPage />));
    await screen.findByRole('button', { name: /^HQ Cash/i });

    await user.click(screen.getByRole('button', { name: /^HQ Cash/i }));

    await waitFor(() => {
      expect(fetchPoolLedgerMock).toHaveBeenCalledWith(1, undefined, expect.anything());
    });
    // Empty-state copy from the pool ledger view.
    expect(await screen.findByText(/No movements have touched this pool yet/i)).toBeInTheDocument();
  });

  it('Back button on a ledger view restores the global movements list', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);
    fetchPoolLedgerMock.mockResolvedValue([]);

    render(wrap(<CashFlowMovementsPage />));
    await screen.findByText('HQ Cash');

    await user.click(screen.getByRole('button', { name: /^HQ Cash/i }));
    await screen.findByText(/No movements have touched this pool yet/i);

    await user.click(screen.getByRole('button', { name: /Back to all movements/i }));
    await waitFor(() => {
      expect(screen.getByText(/No cash movements recorded yet/i)).toBeInTheDocument();
    });
  });
});

// ---------------------------------------------------------------------
// Global movements list
// ---------------------------------------------------------------------

describe('CashFlowMovementsPage — global movements list (right pane default)', () => {
  it('renders movement rows with kind badges', async () => {
    fetchMovementsMock.mockResolvedValue(listResponse([TRANSFER, ADVANCE]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);

    render(wrap(<CashFlowMovementsPage />));
    await screen.findByText('Float top-up');
    expect(screen.getByText('Travel advance')).toBeInTheDocument();
    // The "Transfer" + "Advance" labels appear at least once each in the body.
    expect(screen.getAllByText('Transfer').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Advance').length).toBeGreaterThanOrEqual(1);
  });

  it('forwards kind filter to fetchMovements via the tab strip', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);

    render(wrap(<CashFlowMovementsPage />));
    await screen.findByText(/No cash movements recorded yet/i);

    // Kind tab strip replaces the legacy dropdown — click the "Advances" tab.
    await user.click(screen.getByRole('button', { name: /^Advances$/ }));

    await waitFor(() => {
      const args = fetchMovementsMock.mock.calls.at(-1);
      expect((args?.[0] as { kind?: string })?.kind).toBe('staff_advance');
    });
  });

  it('clicking a wallet in a movement row also selects it in the rail', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([ADVANCE]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);
    fetchStaffLedgerMock.mockResolvedValue({
      user: { id: 19, name: 'Asma', is_advance_eligible: 1 },
      advances: [], returns: [], expenses: [],
      transfers_in: [], transfers_out: [],
      total_advances: 5000, total_returns: 2000, total_expenses: 0,
      total_transfers_in: 0, total_transfers_out: 0,
      outstanding: 3000,
    });

    render(wrap(<CashFlowMovementsPage />));
    const row = (await screen.findByText('Travel advance')).closest('tr')!;
    // Asma's wallet cell in the row.
    const asmaButton = within(row).getByTitle(/Open Asma's ledger/i);
    await user.click(asmaButton);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Asma', level: 2 })).toBeInTheDocument();
    });
  });

  it('renders the attachment link only for transfer rows that carry an attachment_url', async () => {
    fetchMovementsMock.mockResolvedValue(listResponse([TRANSFER, ADVANCE]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);

    render(wrap(<CashFlowMovementsPage />));
    await screen.findByText('Float top-up');

    const attachmentLinks = screen.getAllByLabelText('Open attachment');
    expect(attachmentLinks).toHaveLength(1);
    expect(attachmentLinks[0]).toHaveAttribute('href', TRANSFER.attachment_url);
  });
});

// ---------------------------------------------------------------------
// ?focus drill-down
// ---------------------------------------------------------------------

describe('CashFlowMovementsPage — ?focus drill-down (global list)', () => {
  it('highlights the focused row when ?focus=transfer:42', async () => {
    fetchMovementsMock.mockResolvedValue(listResponse([TRANSFER, ADVANCE]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);

    render(wrap(<CashFlowMovementsPage />, '/cashflow/movements?focus=transfer:42'));

    const row = (await screen.findByText('Float top-up')).closest('tr')!;
    expect(row.className).toMatch(/bg-accent-cyan/);
  });

  it('falls back to transfer kind for bare numeric focus ?focus=42 (legacy bookmarks)', async () => {
    fetchMovementsMock.mockResolvedValue(listResponse([TRANSFER]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);

    render(wrap(<CashFlowMovementsPage />, '/cashflow/movements?focus=42'));

    const row = (await screen.findByText('Float top-up')).closest('tr')!;
    expect(row.className).toMatch(/bg-accent-cyan/);
  });
});
