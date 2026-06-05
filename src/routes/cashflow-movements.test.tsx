import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';

/**
 * Pins the single-table Cash Movements page:
 *   - Filter shelf (search + kind pill + date pill) drives fetchMovements.
 *   - Clicking a wallet name in any movement row opens the wallet ledger
 *     slide-over (pool ledger or staff timeline depending on the wallet
 *     type).
 *   - `?wallet=` deep link opens the sheet on mount.
 *   - `?focus=<kind>:<id>` highlights a row (bare numeric form preserved
 *     for legacy bookmarks).
 */

const {
  fetchMovementsMock,
  fetchMovementsFormDataMock,
  fetchCashFlowPoolsMock,
  fetchStaffSummaryMock,
  fetchStaffLedgerMock,
  fetchPoolLedgerMock,
  fetchExpenseByIdMock,
  voidMovementMock,
  permissionsHasMock,
} = vi.hoisted(() => ({
  fetchMovementsMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchMovementsFormDataMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchCashFlowPoolsMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchStaffSummaryMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchStaffLedgerMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchPoolLedgerMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchExpenseByIdMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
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
    fetchExpenseById: fetchExpenseByIdMock,
    // Inline audit timeline now renders in the detail drawer — resolve
    // an empty trail so the real AuditTrailTimeline mounts cleanly.
    fetchMovementAudit: vi.fn(() => Promise.resolve([])),
    voidMovement: voidMovementMock,
    // The attachment list prefetches a signed URL per row on mount.
    getMovementAttachmentSignedUrl: vi.fn((id: number) =>
      Promise.resolve({ url: `https://r2.example/m/${id}`, expires_at: '' }),
    ),
    getStaffMovementAttachmentSignedUrl: vi.fn((id: number) =>
      Promise.resolve({ url: `https://r2.example/s/${id}`, expires_at: '' }),
    ),
  };
});

vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({
    has: (slug: string) => permissionsHasMock(slug),
    hasAny: () => true,
    list: ['cashflow.manage'],
  }),
}));

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock('@/components/cashflow/movement-form-dialog', () => ({
  MovementFormDialog: ({ open }: { open: boolean }) =>
    open ? <div data-testid="movement-form-dialog" /> : null,
}));

import CashFlowMovementsPage, {
  isoDay,
  ledgerRowMatches,
} from './cashflow-movements';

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

// Org-convention pool name (`CUTERA <centre> Cash`) on one side, a
// non-CUTERA pool on the other — exercises the display shortener.
const CUTERA_TRANSFER = {
  id: 77,
  kind: 'transfer' as const,
  date: '2026-05-14',
  amount: 2500,
  source: { type: 'pool' as const, id: 9, name: 'CUTERA Bahadurabad Karachi Cash' },
  dest: { type: 'pool' as const, id: 1, name: 'HQ Cash' },
  description: 'Branch float',
  reference_no: null,
  method: 'physical_cash' as const,
  attachment_url: null,
  status: 'active' as const,
  voided_at: null,
  void_reason: null,
  created_by: 1,
  creator: { id: 1, name: 'Shahid' },
  created_at: '2026-05-14T10:00:00Z',
};

const POOLS = [
  { id: 1, name: 'HQ Cash', type: 'head_office_cash' as const, account_id: 1, location_id: null, opening_balance: 0, cached_balance: 50000, is_active: 1 },
  { id: 2, name: 'Branch Cash', type: 'branch_cash' as const, account_id: 1, location_id: 5, opening_balance: 0, cached_balance: 5000, is_active: 1 },
];

const STAFF_SUMMARY = [
  { user_id: 19, name: 'Asma', is_advance_eligible: 1, total_advances: 5000, total_returns: 2000, total_expenses: 0, outstanding: 3000 },
  { user_id: 23, name: 'Hassan', is_advance_eligible: 1, total_advances: 1000, total_returns: 0, total_expenses: 0, outstanding: 1000 },
];

const STAFF_LEDGER_EMPTY = {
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
};

// Three rows ordered so we can verify the running-balance walk:
//   2026-05-05  Advance +4,000  → balance after = 4,000
//   2026-05-10  Return  -2,000  → balance after = 2,000
//   2026-05-12  Advance +1,500  → balance after = 3,500 (== outstanding)
const STAFF_LEDGER_WITH_ROWS = {
  user: { id: 19, name: 'Asma', is_advance_eligible: 1 },
  advances: [
    {
      id: 101,
      amount: 4000,
      created_at: '2026-05-05T10:00:00Z',
      description: 'Initial float',
      pool: { id: 1, name: 'HQ Cash' },
      voided_at: null,
    },
    {
      id: 102,
      amount: 1500,
      created_at: '2026-05-12T10:00:00Z',
      description: 'Travel advance',
      pool: { id: 1, name: 'HQ Cash' },
      voided_at: null,
    },
  ],
  returns: [
    {
      id: 201,
      amount: 2000,
      created_at: '2026-05-10T10:00:00Z',
      description: 'Cash returned',
      pool: { id: 1, name: 'HQ Cash' },
      voided_at: null,
    },
  ],
  expenses: [],
  transfers_in: [],
  transfers_out: [],
  total_advances: 5500,
  total_returns: 2000,
  total_expenses: 0,
  total_transfers_in: 0,
  total_transfers_out: 0,
  outstanding: 3500,
};

// Fronted-cash expense — renders as "Staff → Category", NOT a movement
// (no counter-wallet, so no detail drawer).
const STAFF_LEDGER_WITH_EXPENSE = {
  user: { id: 19, name: 'Asma', is_advance_eligible: 1 },
  advances: [],
  returns: [],
  expenses: [
    {
      id: 301,
      expense_date: '2026-05-08',
      amount: 900,
      description: 'Team lunch',
      category: { id: 7, name: 'Entertainment & Staff Welfare' },
      voided_at: null,
    },
  ],
  transfers_in: [],
  transfers_out: [],
  total_advances: 0,
  total_returns: 0,
  total_expenses: 900,
  total_transfers_in: 0,
  total_transfers_out: 0,
  outstanding: 0,
};

// Full payment record returned by fetchExpenseById(301) — the staff
// ledger only carries a thin summary, so clicking a fronted-cash
// expense fetches this and hands it to the shared ExpenseViewDialog.
const EXPENSE_DETAIL = {
  id: 301,
  account_id: 1,
  expense_date: '2026-05-08',
  amount: 900,
  category_id: 7,
  paid_from_pool_id: null,
  for_branch_id: null,
  is_for_general: false,
  payment_method_id: 1,
  vendor_id: null,
  staff_id: 19,
  description: 'Team lunch',
  reference_no: null,
  attachment_url: null,
  notes: null,
  status: 'approved' as const,
  is_flagged: false,
  flag_reason: null,
  rejection_reason: null,
  edit_reason: null,
  void_reason: null,
  voided_at: null,
  created_at: '2026-05-08T12:00:00Z',
  category: { id: 7, name: 'Entertainment & Staff Welfare' },
  payment_method: { id: 1, name: 'Physical cash' },
  staff: { id: 19, name: 'Mustafa Sadiq' },
  creator: { id: 1, name: 'Shahid' },
  attachments: [],
};

// Peer handovers — staff ↔ staff. Both directions are real movements
// (kind `staff_transfer`) and open the detail drawer.
const STAFF_LEDGER_WITH_HANDOVER = {
  user: { id: 19, name: 'Asma', is_advance_eligible: 1 },
  advances: [],
  returns: [],
  expenses: [],
  transfers_in: [
    {
      id: 401,
      amount: 700,
      created_at: '2026-05-09T10:00:00Z',
      description: 'Cover till',
      from_user_id: 23,
      fromUser: { id: 23, name: 'Hassan' },
      voided_at: null,
    },
  ],
  transfers_out: [
    {
      id: 402,
      amount: 300,
      created_at: '2026-05-11T10:00:00Z',
      description: 'Petty handoff',
      to_user_id: 23,
      toUser: { id: 23, name: 'Hassan' },
      voided_at: null,
    },
  ],
  total_advances: 0,
  total_returns: 0,
  total_expenses: 0,
  total_transfers_in: 700,
  total_transfers_out: 300,
  outstanding: 400,
};

function listResponse(rows: unknown[]) {
  return {
    data: rows,
    meta: { current_page: 1, last_page: 1, per_page: 25, total: rows.length },
  };
}

/**
 * Rows no longer render the description text (Notes moved to the detail
 * pane 2026-05-16). Locate a row by its data-testid
 * (`movement-row-<kind>-<id>`); `findMovementRow` awaits it.
 */
function findMovementRow(testId: string) {
  return screen.findByTestId(testId);
}
const TRANSFER_ROW = 'movement-row-transfer-42';
const ADVANCE_ROW = 'movement-row-staff_advance-99';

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
  fetchExpenseByIdMock.mockReset();
  voidMovementMock.mockReset();
  voidMovementMock.mockImplementation(() => Promise.resolve());
  permissionsHasMock.mockReset();
  permissionsHasMock.mockImplementation(() => true);
});

// ---------------------------------------------------------------------
// Movements table — the page's only resident view
// ---------------------------------------------------------------------

describe('CashFlowMovementsPage — movements table', () => {
  it('renders movement rows with kind badges (description is no longer a column)', async () => {
    fetchMovementsMock.mockResolvedValue(listResponse([TRANSFER, ADVANCE]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);

    render(wrap(<CashFlowMovementsPage />));
    expect(await findMovementRow(TRANSFER_ROW)).toBeInTheDocument();
    expect(await findMovementRow(ADVANCE_ROW)).toBeInTheDocument();
    expect(screen.getAllByText('Transfer').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Advance').length).toBeGreaterThanOrEqual(1);
    // Notes column removed — the description text is not in the table.
    expect(screen.queryByText('Float top-up')).toBeNull();
    expect(screen.queryByText('Travel advance')).toBeNull();
  });

  it('movement rows carry NO action/indicator icons at all (Void, Audit, attachment — all live in the detail drawer)', async () => {
    fetchMovementsMock.mockResolvedValue(
      listResponse([
        // Carries every kind of icon-worthy data — none of it should
        // surface on the row anymore.
        {
          ...TRANSFER,
          attachments: [
            { id: 1, file_name: 'slip.pdf', mime_type: 'application/pdf', file_size: 9 },
          ],
        },
      ]),
    );
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);

    render(wrap(<CashFlowMovementsPage />));
    const row = await findMovementRow(TRANSFER_ROW);

    // permissionsHasMock returns true for everything; the row still has
    // zero icons — actions/attachments moved entirely into the detail.
    expect(within(row).queryByRole('button')).toBeNull();
    expect(within(row).queryByRole('link')).toBeNull();
    expect(within(row).queryByRole('button', { name: /^Void$/i })).toBeNull();
    expect(within(row).queryByRole('button', { name: /Audit trail/i })).toBeNull();
    expect(within(row).queryByLabelText(/attachment/i)).toBeNull();
  });

  it('clicking a row opens the movement detail as a right-side drawer (with Notes); ESC closes it', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([TRANSFER]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);

    render(wrap(<CashFlowMovementsPage />));
    await user.click(await findMovementRow(TRANSFER_ROW));

    // Detail opens in a dialog (lead-detail drawer pattern). The
    // sr-only DialogTitle "Movement detail" satisfies the a11y contract.
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByRole('heading', { name: /HQ Cash → Branch Cash/i, level: 2 }),
    ).toBeInTheDocument();
    // Notes value that used to be a table column.
    expect(within(dialog).getByText('Float top-up')).toBeInTheDocument();

    // ESC closes the drawer (Radix Dialog default); the table stays.
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(await findMovementRow(TRANSFER_ROW)).toBeInTheDocument();
  });

  it('shows the audit trail inline in the drawer (no separate Audit button); Void stays in the footer', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([TRANSFER]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);

    render(wrap(<CashFlowMovementsPage />));
    await user.click(await findMovementRow(TRANSFER_ROW));
    const dialog = await screen.findByRole('dialog');

    // Audit trail is an inline section heading, not a footer action.
    expect(
      within(dialog).getByRole('heading', { name: /Audit trail/i }),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: /Audit trail/i }),
    ).toBeNull();
    // Void remains the only footer action.
    expect(
      within(dialog).getByRole('button', { name: /Void movement/i }),
    ).toBeInTheDocument();
  });

  it('omits the inline audit trail when the user lacks cashflow_audit_view', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([TRANSFER]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);
    // Grant view/create/void but NOT audit.
    permissionsHasMock.mockImplementation((slug: string) => slug !== 'cashflow.audit.view');

    render(wrap(<CashFlowMovementsPage />));
    await user.click(await findMovementRow(TRANSFER_ROW));
    const dialog = await screen.findByRole('dialog');

    expect(within(dialog).queryByRole('heading', { name: /Audit trail/i })).toBeNull();
  });

  it('renders the empty-state copy and a "Record your first movement" CTA when there are no rows', async () => {
    fetchMovementsMock.mockResolvedValue(listResponse([]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);

    render(wrap(<CashFlowMovementsPage />));
    await screen.findByText(/No cash movements recorded yet/i);
    expect(screen.getByRole('button', { name: /Record your first movement/i })).toBeInTheDocument();
  });

  it('legacy attachment_url surfaces as a Drive link inside the detail drawer (not on the row)', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([TRANSFER]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);

    render(wrap(<CashFlowMovementsPage />));
    // Nothing on the row itself.
    expect(screen.queryByRole('link', { name: /attachment|drive/i })).toBeNull();

    await user.click(await findMovementRow(TRANSFER_ROW));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('link', { name: /Drive link/i }))
      .toHaveAttribute('href', TRANSFER.attachment_url);
  });

  it('drop-zone attachments surface as one openable row per file inside the detail drawer', async () => {
    const user = userEvent.setup();
    const TRANSFER_WITH_ATTACHMENTS = {
      ...TRANSFER,
      attachment_url: null,
      attachments: [
        { id: 101, file_name: 'slip-a.pdf', mime_type: 'application/pdf', file_size: 1234 },
        { id: 102, file_name: 'slip-b.pdf', mime_type: 'application/pdf', file_size: 5678 },
      ],
    };
    fetchMovementsMock.mockResolvedValue(listResponse([TRANSFER_WITH_ATTACHMENTS]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);

    render(wrap(<CashFlowMovementsPage />));
    await user.click(await findMovementRow(TRANSFER_ROW));
    const dialog = await screen.findByRole('dialog');

    // Each file is its own openable row — no "N files" rollup chip.
    expect(within(dialog).getByRole('button', { name: /Open slip-a\.pdf/i })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Open slip-b\.pdf/i })).toBeInTheDocument();
    expect(within(dialog).queryByText(/\d+ files?/i)).toBeNull();

    // Clicking a file opens the in-app preview popup focused on it (not a
    // new browser tab) — the gallery dialog is named "Attachment preview".
    await user.click(within(dialog).getByRole('button', { name: /Open slip-b\.pdf/i }));
    const preview = await screen.findByRole('dialog', { name: /Attachment preview/i });
    expect(within(preview).getByText('slip-b.pdf')).toBeInTheDocument();
  });

  it('a movement with both a legacy URL and drop-zone files shows both in the detail', async () => {
    const user = userEvent.setup();
    const MIXED_TRANSFER = {
      ...TRANSFER,
      attachments: [
        { id: 201, file_name: 'reup.pdf', mime_type: 'application/pdf', file_size: 1024 },
      ],
    };
    fetchMovementsMock.mockResolvedValue(listResponse([MIXED_TRANSFER]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);

    render(wrap(<CashFlowMovementsPage />));
    await user.click(await findMovementRow(TRANSFER_ROW));
    const dialog = await screen.findByRole('dialog');

    expect(within(dialog).getByRole('link', { name: /Drive link/i }))
      .toHaveAttribute('href', TRANSFER.attachment_url);
    expect(
      within(dialog).getByRole('button', { name: /Open reup\.pdf/i }),
    ).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------
// Filter shelf — kind pill drives the kind filter
// ---------------------------------------------------------------------

describe('CashFlowMovementsPage — filter shelf', () => {
  it('forwards the kind filter to fetchMovements when picked from the Kind pill', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);

    render(wrap(<CashFlowMovementsPage />));
    await screen.findByText(/No cash movements recorded yet/i);

    // Open the Kind pill, then select Advances.
    await user.click(screen.getByRole('button', { name: /^Kind$/ }));
    await user.click(await screen.findByRole('option', { name: /Advances/i }));

    await waitFor(() => {
      const args = fetchMovementsMock.mock.calls.at(-1);
      expect((args?.[0] as { kind?: string })?.kind).toBe('staff_advance');
    });
  });
});

// ---------------------------------------------------------------------
// Wallet ledger slide-over — clicking a wallet name opens the sheet
// ---------------------------------------------------------------------

describe('CashFlowMovementsPage — detail → counterparty navigation', () => {
  it('row → detail → clicking the "To" staff counterparty opens that staff timeline', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([ADVANCE]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);
    fetchStaffLedgerMock.mockResolvedValue(STAFF_LEDGER_EMPTY);

    render(wrap(<CashFlowMovementsPage />));
    await user.click(await findMovementRow(ADVANCE_ROW));

    // Detail pane open; the source/dest are clickable CounterpartyLinks.
    const detailHeading = await screen.findByRole('heading', {
      name: /HQ Cash → Asma/i,
      level: 2,
    });
    expect(detailHeading).toBeInTheDocument();
    await user.click(screen.getByTitle(/Open Asma's ledger/i));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Asma', level: 2 })).toBeInTheDocument();
    });
    expect(fetchStaffLedgerMock).toHaveBeenCalledWith(19, undefined, expect.anything());
  });

  it('row → detail → clicking the "From" pool counterparty opens that pool ledger', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([TRANSFER]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);
    fetchPoolLedgerMock.mockResolvedValue([]);

    render(wrap(<CashFlowMovementsPage />));
    await user.click(await findMovementRow(TRANSFER_ROW));
    await screen.findByRole('heading', { name: /HQ Cash → Branch Cash/i, level: 2 });
    await user.click(screen.getByTitle(/Open HQ Cash's ledger/i));

    await waitFor(() => {
      expect(fetchPoolLedgerMock).toHaveBeenCalledWith(1, undefined, expect.anything());
    });
    expect(await screen.findByText(/No movements have touched this pool yet/i)).toBeInTheDocument();
  });

  it('?wallet=staff:<id> deep link opens the staff ledger sheet on mount', async () => {
    fetchMovementsMock.mockResolvedValue(listResponse([]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);
    fetchStaffLedgerMock.mockResolvedValue(STAFF_LEDGER_EMPTY);

    render(wrap(<CashFlowMovementsPage />, '/cashflow/movements?wallet=staff:19'));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Asma', level: 2 })).toBeInTheDocument();
    });
    expect(fetchStaffLedgerMock).toHaveBeenCalledWith(19, undefined, expect.anything());
  });
});

// ---------------------------------------------------------------------
// ?focus drill-down
// ---------------------------------------------------------------------

describe('CashFlowMovementsPage — ?focus drill-down', () => {
  it('highlights the focused row when ?focus=transfer:42', async () => {
    fetchMovementsMock.mockResolvedValue(listResponse([TRANSFER, ADVANCE]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);

    render(wrap(<CashFlowMovementsPage />, '/cashflow/movements?focus=transfer:42'));

    // The row element IS the role=button (TableRow) — assert its class.
    const row = await findMovementRow(TRANSFER_ROW);
    expect(row.className).toMatch(/bg-accent-cyan/);
  });

  it('falls back to transfer kind for bare numeric focus ?focus=42 (legacy bookmarks)', async () => {
    fetchMovementsMock.mockResolvedValue(listResponse([TRANSFER]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);

    render(wrap(<CashFlowMovementsPage />, '/cashflow/movements?focus=42'));

    const row = await findMovementRow(TRANSFER_ROW);
    expect(row.className).toMatch(/bg-accent-cyan/);
  });
});

// ---------------------------------------------------------------------
// Staff ledger — same From→To surface as the branch (pool) ledger.
// No running-balance column (dropped 2026-05-16 for true consistency);
// advance = pool→staff, return = staff→pool, handover = staff↔peer,
// expense = staff→category. Direction-based +/− colouring; rows open
// the shared detail drawer (expenses excepted — no counter-wallet).
// ---------------------------------------------------------------------

describe('CashFlowMovementsPage — staff ledger mirrors the branch ledger', () => {
  async function openAsmaLedger(user: ReturnType<typeof userEvent.setup>) {
    const rail = await screen.findByTestId('cashflow-rail');
    await user.click(await within(rail).findByRole('button', { name: /Asma/ }));
    await screen.findByRole('heading', { name: 'Asma', level: 2 });
  }

  it('renders the persisted movement date (advance_date), not created_at', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([ADVANCE]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);
    fetchStaffLedgerMock.mockResolvedValue({
      user: { id: 19, name: 'Asma', is_advance_eligible: 1 },
      advances: [
        {
          id: 301,
          amount: 2000,
          // Backdated: movement date is April, bookkeeping is May.
          advance_date: '2026-04-05',
          created_at: '2026-05-12T10:00:00Z',
          description: 'Backdated float',
          pool: { id: 1, name: 'HQ Cash' },
          voided_at: null,
        },
      ],
      returns: [],
      expenses: [],
      transfers_in: [],
      transfers_out: [],
      total_advances: 2000,
      total_returns: 0,
      total_expenses: 0,
      total_transfers_in: 0,
      total_transfers_out: 0,
      outstanding: 2000,
    });

    render(wrap(<CashFlowMovementsPage />));
    await openAsmaLedger(user);

    const row = await screen.findByTestId('movement-row-staff_advance-301');
    // advance_date (Apr 5) wins; created_at (May 12) must not show.
    expect(row.textContent).toMatch(/Apr 5, 26/);
    expect(row.textContent).not.toMatch(/May 12, 26/);
  });

  it('renders Date | Movement | Amount with From→To rows, signed +/− amounts, and NO Balance column', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([ADVANCE]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);
    fetchStaffLedgerMock.mockResolvedValue(STAFF_LEDGER_WITH_ROWS);

    render(wrap(<CashFlowMovementsPage />));
    await openAsmaLedger(user);

    // Outstanding stat stays in the sheet header.
    expect(screen.getByText('Outstanding')).toBeInTheDocument();

    // The standalone "Ledger N · newest first" strip is gone — the
    // count now rides under the name as a subtitle (3 = 2 advances +
    // 1 return).
    expect(screen.queryByRole('heading', { name: /^Ledger/i })).toBeNull();
    expect(screen.getByText('3 transactions · newest first')).toBeInTheDocument();

    // No running-balance column; columns are DATE | MOVEMENT | KIND |
    // AMOUNT — coherent with the All-movements table and pool ledger
    // (the Kind column no longer "vanishes" inside a ledger).
    expect(screen.queryByTestId('balance-cell')).toBeNull();
    expect(screen.queryByRole('columnheader', { name: /Balance/i })).toBeNull();
    expect(screen.getByRole('columnheader', { name: /Movement/i })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /^Kind$/i })).toBeInTheDocument();

    // Advance = pool → staff (cash IN → green “+”); the row itself is
    // the movement-detail trigger, same as the pool ledger. The Kind
    // badge is shown in-row, same as All-movements.
    const advRow = await screen.findByTestId('movement-row-staff_advance-102');
    expect(advRow.textContent).toMatch(/HQ Cash/);
    expect(advRow.textContent).toMatch(/Asma/);
    expect(advRow.textContent).toMatch(/\+.*1,500/);
    expect(advRow.textContent).toMatch(/Advance/);

    // Return = staff → pool (cash OUT → red “−”), Kind badge shown.
    const retRow = screen.getByTestId('movement-row-staff_return-201');
    expect(retRow.textContent).toMatch(/-.*2,000/);
    expect(retRow.textContent).toMatch(/Return/);
  });

  it('opens the shared movement detail drawer when an advance row is clicked', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([ADVANCE]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);
    fetchStaffLedgerMock.mockResolvedValue(STAFF_LEDGER_WITH_ROWS);

    render(wrap(<CashFlowMovementsPage />));
    await openAsmaLedger(user);
    await user.click(await screen.findByTestId('movement-row-staff_advance-102'));

    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByRole('heading', { name: /HQ Cash → Asma/i, level: 2 }),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Travel advance')).toBeInTheDocument();
  });

  it('shows peer handovers as From→To staff rows that open the detail drawer', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([ADVANCE]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);
    fetchStaffLedgerMock.mockResolvedValue(STAFF_LEDGER_WITH_HANDOVER);

    render(wrap(<CashFlowMovementsPage />));
    await openAsmaLedger(user);

    // Handover IN: Hassan → Asma, cash in → green “+”.
    const inRow = await screen.findByTestId('movement-row-staff_transfer-401');
    expect(inRow.textContent).toMatch(/Hassan/);
    expect(inRow.textContent).toMatch(/Asma/);
    expect(inRow.textContent).toMatch(/\+.*700/);

    // Handover OUT: Asma → Hassan, cash out → red “−”; opens detail.
    const outRow = screen.getByTestId('movement-row-staff_transfer-402');
    expect(outRow.textContent).toMatch(/-.*300/);
    await user.click(outRow);
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByRole('heading', { name: /Asma → Hassan/i, level: 2 }),
    ).toBeInTheDocument();
  });

  it('renders a fronted-cash expense as "Staff → Category" and opens the read-only payment viewer (not the movement drawer)', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([ADVANCE]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);
    fetchStaffLedgerMock.mockResolvedValue(STAFF_LEDGER_WITH_EXPENSE);
    fetchExpenseByIdMock.mockResolvedValue(EXPENSE_DETAIL);

    render(wrap(<CashFlowMovementsPage />));
    await openAsmaLedger(user);

    const expRow = await screen.findByTestId('ledger-row-exp-301');
    expect(expRow.textContent).toMatch(/Asma/);
    expect(expRow.textContent).toMatch(/Entertainment & Staff Welfare/);
    expect(expRow.textContent).toMatch(/-.*900/);
    // No counter-wallet → not a movement (no movement-row testid).
    expect(screen.queryByTestId('movement-row-staff_advance-301')).toBeNull();

    // Clicking it fetches the full payment by id and opens the shared
    // read-only ExpenseViewDialog — NOT the movement detail drawer.
    await user.click(expRow);
    await waitFor(() => {
      expect(fetchExpenseByIdMock).toHaveBeenCalledWith(301, expect.anything());
    });
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Payment details')).toBeInTheDocument();
    expect(within(dialog).getByText('Team lunch')).toBeInTheDocument();
    expect(within(dialog).getByText('Entertainment & Staff Welfare')).toBeInTheDocument();
    expect(screen.queryByText('Movement detail')).toBeNull();
  });

  it('marks voided rows (opacity + "voided" badge), same as the branch ledger', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([ADVANCE]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);
    fetchStaffLedgerMock.mockResolvedValue({
      ...STAFF_LEDGER_WITH_ROWS,
      advances: [
        { ...STAFF_LEDGER_WITH_ROWS.advances[0], voided_at: '2026-05-06T09:00:00Z' },
        STAFF_LEDGER_WITH_ROWS.advances[1],
      ],
    });

    render(wrap(<CashFlowMovementsPage />));
    await openAsmaLedger(user);

    const voidedRow = await screen.findByTestId('movement-row-staff_advance-101');
    expect(voidedRow.className).toMatch(/opacity-60/);
    expect(within(voidedRow).getByText(/voided/i)).toBeInTheDocument();
  });

  it('the in-panel filter bar client-filters the open staff ledger rows', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([ADVANCE]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);
    fetchStaffLedgerMock.mockResolvedValue(STAFF_LEDGER_WITH_ROWS);

    render(wrap(<CashFlowMovementsPage />));
    await openAsmaLedger(user);

    // The filter bar now lives IN the right panel (no global top
    // strip). It still client-filters the loaded ledger rows. The
    // rail's branches+staff finder is a different searchbox in the
    // rail — pick the panel one by name so the two can't be confused.
    const search = screen.getByRole('searchbox', { name: /search movements/i });

    expect(screen.getByTestId('movement-row-staff_advance-102')).toBeInTheDocument();
    expect(screen.getByTestId('movement-row-staff_return-201')).toBeInTheDocument();

    await user.type(search, 'Cash returned');
    await waitFor(() => {
      expect(screen.queryByTestId('movement-row-staff_advance-102')).toBeNull();
    });
    expect(screen.getByTestId('movement-row-staff_return-201')).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------
// Pool-name display shortening — `CUTERA <centre> Cash` → `<centre>`
// (display-only; non-CUTERA pools untouched).
// ---------------------------------------------------------------------

describe('CashFlowMovementsPage — pool name shortening', () => {
  it('strips the CUTERA prefix + Cash suffix in movement labels but leaves non-CUTERA pools as-is', async () => {
    fetchMovementsMock.mockResolvedValue(listResponse([CUTERA_TRANSFER]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);

    render(wrap(<CashFlowMovementsPage />));

    const row = await screen.findByTestId('movement-row-transfer-77');
    // CUTERA branch pool shows only the centre…
    expect(row.textContent).toMatch(/Bahadurabad Karachi/);
    expect(row.textContent).not.toMatch(/CUTERA/);
    // …while a non-CUTERA pool keeps its full name.
    expect(row.textContent).toMatch(/HQ Cash/);
  });

  it('shortens the CUTERA pool name in the movement detail drawer header too', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([CUTERA_TRANSFER]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);

    render(wrap(<CashFlowMovementsPage />));
    await user.click(await screen.findByTestId('movement-row-transfer-77'));

    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByRole('heading', { name: /Bahadurabad Karachi → HQ Cash/i, level: 2 }),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(/CUTERA/)).toBeNull();
  });
});

// ---------------------------------------------------------------------
// Persistent left rail — pool balances grouped by type + staff
// outstanding at the bottom. Selecting any entry drives the main pane.
// ---------------------------------------------------------------------

describe('CashFlowMovementsPage — cashflow rail', () => {
  it('renders pools as one flat list (no type groups) + a staff section, with a branches+staff filter in the rail', async () => {
    fetchMovementsMock.mockResolvedValue(listResponse([]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);

    render(wrap(<CashFlowMovementsPage />));
    await screen.findByText(/No cash movements recorded yet/i);

    const rail = await screen.findByTestId('cashflow-rail');
    // No "Cash on hand" total + no pool-type group headers (flattened
    // 2026-05-16, movement-focused rail).
    expect(within(rail).queryByText('Cash on hand')).toBeNull();
    expect(within(rail).queryByText('HO Cash')).toBeNull();
    // The rail carries exactly ONE search of its own: a branches+staff
    // finder (reusing ListSearchInput) that filters BOTH lists,
    // distinct from the page-level movements search. Added 2026-05-16
    // — supersedes the earlier no-rail-search design (single combined
    // search).
    const railSearch = within(rail).getByRole('searchbox');
    expect(railSearch).toHaveAccessibleName(/search wallets/i);
    expect(within(rail).getAllByRole('searchbox')).toHaveLength(1);
    // Both pools render as flat rows (no group nesting).
    expect(within(rail).getByRole('button', { name: /HQ Cash/ })).toBeInTheDocument();
    expect(within(rail).getByRole('button', { name: /Branch Cash/ })).toBeInTheDocument();
    // "Staff" section (every staff with transaction history, not just
    // those still owing) + entries (kept as a thin divider).
    expect(within(rail).getByText('Staff')).toBeInTheDocument();
    expect(within(rail).getByRole('button', { name: /Asma/ })).toBeInTheDocument();
    expect(within(rail).getByRole('button', { name: /Hassan/ })).toBeInTheDocument();
  });

  it('has two distinct searchboxes: the in-panel filter bar (outside rail) + the rail branches+staff finder (inside rail)', async () => {
    fetchMovementsMock.mockResolvedValue(listResponse([]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);

    render(wrap(<CashFlowMovementsPage />));
    await screen.findByText(/No cash movements recorded yet/i);

    // Two distinct searchboxes, disambiguated by accessible name: the
    // in-panel filter bar (filters the panel's records) and the rail's
    // branches+staff finder. The panel bar is OUTSIDE the rail; the
    // rail finder is INSIDE it.
    const panelSearch = screen.getByRole('searchbox', { name: /search movements/i });
    const railFinder = screen.getByRole('searchbox', { name: /search wallets/i });
    expect(screen.getAllByRole('searchbox')).toHaveLength(2);
    const rail = screen.getByTestId('cashflow-rail');
    expect(rail.contains(panelSearch)).toBe(false);
    expect(rail.contains(railFinder)).toBe(true);
  });

  it('the rail filter narrows BOTH branches and staff; a non-match shows the combined no-match state', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);

    render(wrap(<CashFlowMovementsPage />));
    await screen.findByText(/No cash movements recorded yet/i);

    const rail = await screen.findByTestId('cashflow-rail');
    const filter = within(rail).getByRole('searchbox', {
      name: /search wallets/i,
    });

    // A branch query keeps the matching branch and drops everything
    // else — including staff (the filter spans both lists now).
    await user.type(filter, 'HQ');
    expect(within(rail).getByRole('button', { name: /HQ Cash/ })).toBeInTheDocument();
    expect(within(rail).queryByRole('button', { name: /Branch Cash/ })).toBeNull();
    expect(within(rail).queryByRole('button', { name: /Asma/ })).toBeNull();
    expect(within(rail).queryByRole('button', { name: /Hassan/ })).toBeNull();

    // A staff-name query matches a staff row and hides branches —
    // proves staff is searched, not just pools.
    await user.clear(filter);
    await user.type(filter, 'Asma');
    expect(within(rail).getByRole('button', { name: /Asma/ })).toBeInTheDocument();
    expect(within(rail).queryByRole('button', { name: /Hassan/ })).toBeNull();
    expect(within(rail).queryByRole('button', { name: /HQ Cash/ })).toBeNull();

    // Matching neither list shows ONE combined no-match line.
    await user.clear(filter);
    await user.type(filter, 'zzz');
    expect(within(rail).getByTestId('rail-no-match')).toHaveTextContent(
      /No branches or staff match/i,
    );
    expect(within(rail).queryByRole('button', { name: /HQ Cash/ })).toBeNull();
    expect(within(rail).queryByRole('button', { name: /Asma/ })).toBeNull();
  });

  it('clicking a pool row in the rail renders that pool ledger in the main pane (movements table hides)', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([TRANSFER]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);
    fetchPoolLedgerMock.mockResolvedValue([]);

    render(wrap(<CashFlowMovementsPage />));
    await findMovementRow(TRANSFER_ROW);

    const rail = screen.getByTestId('cashflow-rail');
    await user.click(within(rail).getByRole('button', { name: /HQ Cash/ }));

    await waitFor(() => {
      expect(fetchPoolLedgerMock).toHaveBeenCalledWith(1, undefined, expect.anything());
    });
    // The pool ledger header renders in the main pane.
    expect(await screen.findByRole('heading', { name: 'HQ Cash', level: 2 })).toBeInTheDocument();
    // Movements table is gone — the row button no longer renders.
    expect(screen.queryByTestId(TRANSFER_ROW)).toBeNull();
  });

  it('a pool-ledger row opens the same movement detail drawer as the main list (consistent behavior)', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);
    // The pool ledger returns Movement-shaped rows.
    fetchPoolLedgerMock.mockResolvedValue([TRANSFER]);

    render(wrap(<CashFlowMovementsPage />));
    await screen.findByText(/No cash movements recorded yet/i);

    const rail = screen.getByTestId('cashflow-rail');
    await user.click(within(rail).getByRole('button', { name: /HQ Cash/ }));
    await screen.findByRole('heading', { name: 'HQ Cash', level: 2 });

    // Clicking the ledger row opens the movement detail — NOT a
    // counterparty's ledger (the inconsistency that was reported).
    await user.click(await findMovementRow(TRANSFER_ROW));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByRole('heading', { name: /HQ Cash → Branch Cash/i, level: 2 }),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Float top-up')).toBeInTheDocument();
  });

  it('the in-panel filter bar client-filters the open pool ledger rows', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);
    fetchPoolLedgerMock.mockResolvedValue([TRANSFER, ADVANCE]);

    render(wrap(<CashFlowMovementsPage />));
    await screen.findByText(/No cash movements recorded yet/i);
    const rail = screen.getByTestId('cashflow-rail');
    await user.click(within(rail).getByRole('button', { name: /HQ Cash/ }));
    await screen.findByRole('heading', { name: 'HQ Cash', level: 2 });

    // Pool ledger carries the Kind column too (coherent with the
    // All-movements table); the badge renders in-row.
    expect(screen.getByRole('columnheader', { name: /^Kind$/i })).toBeInTheDocument();
    expect((await findMovementRow(TRANSFER_ROW)).textContent).toMatch(/Transfer/);

    // The filter bar moved INTO the right panel; Kind/Date now stay in
    // ledger mode too. The rail's branches+staff finder is a separate
    // searchbox in the rail — pick the panel one by name.
    const search = screen.getByRole('searchbox', { name: /search movements/i });

    // Both rows present initially.
    expect(await findMovementRow(TRANSFER_ROW)).toBeInTheDocument();
    expect(screen.getByTestId(ADVANCE_ROW)).toBeInTheDocument();

    // Typing in the panel search filters the open ledger rows.
    await user.type(search, 'branch');
    expect(screen.getByTestId(TRANSFER_ROW)).toBeInTheDocument();
    expect(screen.queryByTestId(ADVANCE_ROW)).toBeNull();
  });

  it('clicking a staff row in the rail renders that staff timeline in the main pane', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);
    fetchStaffLedgerMock.mockResolvedValue(STAFF_LEDGER_EMPTY);

    render(wrap(<CashFlowMovementsPage />));
    await screen.findByText(/No cash movements recorded yet/i);

    const rail = screen.getByTestId('cashflow-rail');
    await user.click(within(rail).getByRole('button', { name: /Asma/ }));

    await waitFor(() => {
      expect(fetchStaffLedgerMock).toHaveBeenCalledWith(19, undefined, expect.anything());
    });
    expect(await screen.findByRole('heading', { name: 'Asma', level: 2 })).toBeInTheDocument();
  });

  it('"All movements" in the rail clears the selection and shows the movements table again', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([TRANSFER]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);
    fetchStaffLedgerMock.mockResolvedValue(STAFF_LEDGER_EMPTY);

    render(wrap(<CashFlowMovementsPage />, '/cashflow/movements?wallet=staff:19'));

    // Deep link opens Asma's timeline.
    await screen.findByRole('heading', { name: 'Asma', level: 2 });
    expect(screen.queryByTestId(TRANSFER_ROW)).toBeNull();

    // Click the rail's "All movements" item — main pane reverts to the
    // movements table.
    const rail = screen.getByTestId('cashflow-rail');
    await user.click(within(rail).getByTestId('rail-all-movements'));

    expect(await findMovementRow(TRANSFER_ROW)).toBeInTheDocument();
  });

  it('excludes bank_account pools from the rail (this page is about physical cash)', async () => {
    fetchMovementsMock.mockResolvedValue(listResponse([]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue([
      ...POOLS,
      {
        id: 3,
        name: 'Cutera HBL Bank Account',
        type: 'bank_account' as const,
        account_id: 1,
        location_id: null,
        opening_balance: 0,
        cached_balance: 7_818_813,
        is_active: 1,
      },
    ]);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);

    render(wrap(<CashFlowMovementsPage />));
    await screen.findByText(/No cash movements recorded yet/i);

    const rail = await screen.findByTestId('cashflow-rail');
    // Bank account name + its "Bank Account" group header are absent;
    // the bank balance never surfaces anywhere in the rail.
    expect(within(rail).queryByText('Cutera HBL Bank Account')).toBeNull();
    expect(within(rail).queryByText('Bank Account')).toBeNull();
    expect(within(rail).queryByText(/7,818,813|7,8/)).toBeNull();
    // The cash pools still render.
    expect(within(rail).getByRole('button', { name: /HQ Cash/ })).toBeInTheDocument();
  });

  it('still shows staff who fully settled (outstanding 0) — the list is transaction history, not who owes', async () => {
    // The backend's getStaffSummary already returns only staff with
    // transaction history; a settled balance must NOT hide them.
    fetchMovementsMock.mockResolvedValue(listResponse([]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(
      STAFF_SUMMARY.map((s) => ({ ...s, outstanding: 0 })),
    );

    render(wrap(<CashFlowMovementsPage />));
    await screen.findByText(/No cash movements recorded yet/i);

    const rail = screen.getByTestId('cashflow-rail');
    expect(within(rail).getByText('Staff')).toBeInTheDocument();
    expect(within(rail).getByRole('button', { name: /Asma/ })).toBeInTheDocument();
    expect(within(rail).getByRole('button', { name: /Hassan/ })).toBeInTheDocument();
  });

  it('hides the Staff section only when no staff has any transaction history (empty summary)', async () => {
    fetchMovementsMock.mockResolvedValue(listResponse([]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue([]);

    render(wrap(<CashFlowMovementsPage />));
    await screen.findByText(/No cash movements recorded yet/i);

    const rail = screen.getByTestId('cashflow-rail');
    expect(within(rail).queryByText('Staff')).toBeNull();
    expect(within(rail).queryByRole('button', { name: /Asma/ })).toBeNull();
  });
});

// ---------------------------------------------------------------------
// In-panel contextual filter bar — search + Kind + date moved out of
// the old global top strip and into the right panel; they filter
// whatever the panel shows and reset on wallet switch.
// ---------------------------------------------------------------------

describe('CashFlowMovementsPage — in-panel contextual filter bar', () => {
  it('Kind pill client-filters an open pool ledger (no extra ledger fetch)', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);
    fetchPoolLedgerMock.mockResolvedValue([TRANSFER, ADVANCE]);

    render(wrap(<CashFlowMovementsPage />));
    await screen.findByText(/No cash movements recorded yet/i);
    const rail = screen.getByTestId('cashflow-rail');
    await user.click(within(rail).getByRole('button', { name: /HQ Cash/ }));
    await screen.findByRole('heading', { name: 'HQ Cash', level: 2 });

    expect(await findMovementRow(TRANSFER_ROW)).toBeInTheDocument();
    expect(screen.getByTestId(ADVANCE_ROW)).toBeInTheDocument();
    const ledgerCalls = fetchPoolLedgerMock.mock.calls.length;

    // Pick Kind = Advances from the (now in-panel) pill — the transfer
    // row drops out client-side; the ledger is NOT refetched.
    await user.click(screen.getByRole('button', { name: /^Kind$/ }));
    await user.click(await screen.findByRole('option', { name: /Advances/i }));

    expect(screen.queryByTestId(TRANSFER_ROW)).toBeNull();
    expect(screen.getByTestId(ADVANCE_ROW)).toBeInTheDocument();
    expect(fetchPoolLedgerMock.mock.calls.length).toBe(ledgerCalls);
  });

  it('panel filters reset when you switch wallet (each view starts clean)', async () => {
    const user = userEvent.setup();
    fetchMovementsMock.mockResolvedValue(listResponse([TRANSFER, ADVANCE]));
    fetchMovementsFormDataMock.mockResolvedValue({ pools: POOLS, eligible_staff: [] });
    fetchCashFlowPoolsMock.mockResolvedValue(POOLS);
    fetchStaffSummaryMock.mockResolvedValue(STAFF_SUMMARY);
    fetchPoolLedgerMock.mockResolvedValue([TRANSFER]);

    render(wrap(<CashFlowMovementsPage />));
    const search = await screen.findByRole('searchbox', { name: /search movements/i });
    await user.type(search, 'zzzz');
    expect(search).toHaveValue('zzzz');

    // Switch to a wallet → the panel bar resets to empty.
    const rail = screen.getByTestId('cashflow-rail');
    await user.click(within(rail).getByRole('button', { name: /HQ Cash/ }));
    await screen.findByRole('heading', { name: 'HQ Cash', level: 2 });
    expect(
      screen.getByRole('searchbox', { name: /search movements/i }),
    ).toHaveValue('');

    // Back to All movements → also clean.
    await user.type(
      screen.getByRole('searchbox', { name: /search movements/i }),
      'qqqq',
    );
    await user.click(within(rail).getByTestId('rail-all-movements'));
    expect(
      screen.getByRole('searchbox', { name: /search movements/i }),
    ).toHaveValue('');
  });

  describe('ledgerRowMatches / isoDay (pure)', () => {
    it('isoDay takes the day prefix from ISO, space-datetime, or bare date; else empty', () => {
      expect(isoDay('2026-04-06T13:36:27Z')).toBe('2026-04-06');
      expect(isoDay('2026-04-06 18:26:23')).toBe('2026-04-06');
      expect(isoDay('2026-05-13')).toBe('2026-05-13');
      expect(isoDay('')).toBe('');
      expect(isoDay(null)).toBe('');
      expect(isoDay('not a date')).toBe('');
    });

    const row = {
      sourceName: 'HQ Cash',
      destName: 'Asma',
      description: 'Travel advance',
      kind: 'staff_advance' as const,
      amount: 5000,
      date: '2026-05-12',
    };
    const none = { term: '', kind: '' as const, from: '', to: '' };

    it('no filters → matches', () => {
      expect(ledgerRowMatches(row, none)).toBe(true);
    });
    it('term matches source / dest / description / amount, case-insensitively', () => {
      expect(ledgerRowMatches(row, { ...none, term: 'asma' })).toBe(true);
      expect(ledgerRowMatches(row, { ...none, term: 'hq' })).toBe(true);
      expect(ledgerRowMatches(row, { ...none, term: 'travel' })).toBe(true);
      // Amount: raw numeric substring ("500" hits 5000; "5000" hits it).
      expect(ledgerRowMatches(row, { ...none, term: '5000' })).toBe(true);
      expect(ledgerRowMatches(row, { ...none, term: '500' })).toBe(true);
      expect(ledgerRowMatches(row, { ...none, term: 'zzz' })).toBe(false);
      expect(ledgerRowMatches(row, { ...none, term: '9999' })).toBe(false);
    });
    it('kind must equal the row kind when set', () => {
      expect(ledgerRowMatches(row, { ...none, kind: 'staff_advance' })).toBe(true);
      expect(ledgerRowMatches(row, { ...none, kind: 'transfer' })).toBe(false);
    });
    it('a null-kind row (expense) is excluded by any Kind filter', () => {
      expect(
        ledgerRowMatches({ ...row, kind: null }, { ...none, kind: 'transfer' }),
      ).toBe(false);
      expect(ledgerRowMatches({ ...row, kind: null }, none)).toBe(true);
    });
    it('date range is inclusive on both bounds', () => {
      expect(ledgerRowMatches(row, { ...none, from: '2026-05-12' })).toBe(true);
      expect(ledgerRowMatches(row, { ...none, from: '2026-05-13' })).toBe(false);
      expect(ledgerRowMatches(row, { ...none, to: '2026-05-12' })).toBe(true);
      expect(ledgerRowMatches(row, { ...none, to: '2026-05-11' })).toBe(false);
      expect(
        ledgerRowMatches(row, { ...none, from: '2026-05-01', to: '2026-05-31' }),
      ).toBe(true);
    });
    it('filters combine (AND)', () => {
      expect(
        ledgerRowMatches(row, {
          term: 'asma',
          kind: 'staff_advance',
          from: '2026-05-01',
          to: '2026-05-31',
        }),
      ).toBe(true);
      expect(
        ledgerRowMatches(row, { term: 'asma', kind: 'transfer', from: '', to: '' }),
      ).toBe(false);
    });
  });
});
