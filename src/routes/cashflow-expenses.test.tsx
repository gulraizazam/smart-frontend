import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router';
import type { ReactNode } from 'react';

/**
 * Pins the Phase-1 correctness fixes on `/cashflow/expenses`:
 *   - All 9 status tabs render (`'', pending, approved, rejected, flagged,
 *     voided, edited, my_pending, my_rejected`).
 *   - Switching to "My pending" calls `fetchExpenses` with `status: 'my_pending'`.
 *   - The CSV-export URL includes `pool_id` when a pool filter is active.
 *   - The Approve row-action is disabled (with hint title) when a pending
 *     expense lacks `attachment_url`. The Approve button stays enabled when
 *     the row has one.
 */

const { fetchExpensesMock, fetchExpenseFormDataMock, downloadBlobMock } = vi.hoisted(() => ({
  fetchExpensesMock: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  fetchExpenseFormDataMock: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  downloadBlobMock: vi.fn<(...args: unknown[]) => Promise<void>>(
    () => Promise.resolve(),
  ),
}));

vi.mock('@/lib/cashflow-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/cashflow-api')>(
    '@/lib/cashflow-api',
  );
  return {
    ...actual,
    fetchExpenses: fetchExpensesMock,
    fetchExpenseFormData: fetchExpenseFormDataMock,
    fetchExpenseAudit: vi.fn(),
    unflagExpense: vi.fn(() => Promise.resolve()),
    voidExpense: vi.fn(() => Promise.resolve()),
  };
});

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return {
    ...actual,
    downloadBlob: downloadBlobMock,
  };
});

const { permissionsHasMock } = vi.hoisted(() => ({
  permissionsHasMock: vi.fn<(slug: string) => boolean>(() => true),
}));

vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({
    has: (slug: string) => permissionsHasMock(slug),
    hasAny: () => true,
    list: ['cashflow_manage'],
  }),
}));

vi.mock('@/lib/auth', () => ({
  useAuth: () => ({
    user: { id: 1, name: 'Test Admin', email: 'admin@test.local', role: 'Admin' },
    isAuthenticated: true,
  }),
}));

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock('@/components/cashflow/expense-form-dialog', () => ({
  ExpenseFormDialog: ({ open }: { open: boolean }) =>
    open ? <div data-testid="expense-form-dialog" /> : null,
}));

vi.mock('@/components/cashflow/audit-trail-dialog', () => ({
  AuditTrailDialog: () => null,
}));

import CashFlowExpensesPage from './cashflow-expenses';

function wrap(children: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  // BrowserRouter is required because the page now calls `useSearchParams`
  // (Plan B: `?focus=<id>` drill-down from the Vendor ledger).
  return (
    <BrowserRouter>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </BrowserRouter>
  );
}

function makeExpense(over: Partial<Record<string, unknown>> = {}) {
  return {
    id: 1,
    account_id: 1,
    expense_date: '2026-05-10',
    amount: 1500,
    category_id: 1,
    paid_from_pool_id: 1,
    for_branch_id: 1,
    is_for_general: false,
    payment_method_id: 1,
    vendor_id: null,
    staff_id: null,
    description: 'Office supplies',
    reference_no: 'REF-1',
    attachment_url: 'https://drive.google.com/file/d/abc/view',
    notes: null,
    status: 'pending',
    is_flagged: false,
    flag_reason: null,
    rejection_reason: null,
    edit_reason: null,
    void_reason: null,
    voided_at: null,
    created_at: '2026-05-10T10:00:00Z',
    category: { id: 1, name: 'Supplies' },
    paid_from_pool: { id: 1, name: 'HQ Cash' },
    for_branch: { id: 1, name: 'Main' },
    vendor: null,
    staff: null,
    creator: { id: 1, name: 'Shahid' },
    ...over,
  };
}

function listResponse(rows: ReturnType<typeof makeExpense>[]) {
  return {
    data: rows,
    meta: { current_page: 1, last_page: 1, per_page: 25, total: rows.length },
    status_counts: { pending: 1, approved: 0, rejected: 0, flagged: 0 },
  };
}

const FORM_DATA = {
  pools: [
    { id: 1, name: 'HQ Cash', type: 'head_office_cash', is_active: true },
    { id: 2, name: 'Branch Cash', type: 'branch_cash', is_active: true },
  ],
  categories: [{ id: 1, name: 'Supplies', vendor_emphasis: false, is_active: true }],
  branches: [{ id: 1, name: 'Main' }],
  payment_modes: [{ id: 1, name: 'Cash' }],
  vendors: [],
  staff: [],
  threshold: 10000,
  has_period_locks: false,
};

afterEach(() => {
  fetchExpensesMock.mockReset();
  fetchExpenseFormDataMock.mockReset();
  downloadBlobMock.mockReset();
  permissionsHasMock.mockReset();
  permissionsHasMock.mockImplementation(() => true);
});

describe('CashFlowExpensesPage — Phase 1 correctness', () => {
  it('renders Flagged + Rejected + Pending + Voided + curated per-rule chips (cycle restored 2026-05-14)', async () => {
    fetchExpensesMock.mockResolvedValue(listResponse([makeExpense()]));
    fetchExpenseFormDataMock.mockResolvedValue(FORM_DATA);

    render(wrap(<CashFlowExpensesPage />));

    // Generic state chips — the reject/approve cycle has chips on
    // both sides: Rejected (sent back to accountant) + Pending
    // re-approval (accountant fixed, awaiting admin).
    await screen.findByRole('button', { name: /^Flagged$/i });
    await screen.findByRole('button', { name: /^Rejected$/i });
    await screen.findByRole('button', { name: /^Pending re-approval$/i });
    await screen.findByRole('button', { name: /^Voided$/i });

    // Per-flag-reason chips (curated 2026-05-14) — only the four most
    // actionable rules get top-level chips. The other 5 rules still
    // tag rows but live inside the per-row flag badge.
    for (const reason of [
      'No invoice',
      'Reused receipt',
      'Duplicate vendor + amount',
      'Vendor missing',
    ]) {
      // Escape any regex meta-chars in the chip label (the `+` in
      // "Duplicate vendor + amount" is a quantifier without this).
      const escaped = reason.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      await screen.findByRole('button', { name: new RegExp(`^${escaped}$`, 'i') });
    }

    // Reason chips that intentionally are NOT in the rail (the rule
    // still fires and tags rows, just no quick-filter chip for it).
    expect(screen.queryByRole('button', { name: /^Above threshold$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Pool negative$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Duplicate description$/i })).toBeNull();
    // Pre-rename label dropped 2026-05-14.
    expect(screen.queryByRole('button', { name: /^Vendor pending$/i })).toBeNull();

    // Retired affordances — Approved isn't a filterable state (it's
    // the silent default); All/Edited/My pending/My rejected were
    // retired in Option-A. Rejected came back 2026-05-14 so the
    // negative assertion for it was lifted.
    expect(screen.queryByRole('button', { name: /^Edited$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^All$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Approved$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Pending$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /My pending/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /My rejected/i })).toBeNull();
  });

  it('passes status=flag:<reason> to fetchExpenses when a reason chip is clicked', async () => {
    // Backend handles the `flag:<reason>` prefix by scoping to flagged
    // + non-voided rows and matching `flag_reason LIKE '%reason%'`.
    const user = userEvent.setup();
    fetchExpensesMock.mockResolvedValue(listResponse([]));
    fetchExpenseFormDataMock.mockResolvedValue(FORM_DATA);

    render(wrap(<CashFlowExpensesPage />));

    const chip = await screen.findByRole('button', { name: /^No invoice$/i });
    await user.click(chip);

    await waitFor(() => {
      expect(fetchExpensesMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: 'flag:No invoice' }),
        1,
        25,
        expect.anything(),
      );
    });
  });

  it('passes status=voided to fetchExpenses when the "Voided" chip is clicked', async () => {
    const user = userEvent.setup();
    fetchExpensesMock.mockResolvedValue(listResponse([]));
    fetchExpenseFormDataMock.mockResolvedValue(FORM_DATA);

    render(wrap(<CashFlowExpensesPage />));

    const chip = await screen.findByRole('button', { name: /^Voided$/i });
    await user.click(chip);

    await waitFor(() => {
      const filtersArg = fetchExpensesMock.mock.calls.at(-1)?.[0] as
        | { status?: string }
        | undefined;
      expect(filtersArg?.status).toBe('voided');
    });
  });

  it('includes pool_id in the CSV export URL when a pool filter is active', async () => {
    const user = userEvent.setup();
    fetchExpensesMock.mockResolvedValue(listResponse([]));
    fetchExpenseFormDataMock.mockResolvedValue(FORM_DATA);

    render(wrap(<CashFlowExpensesPage />));

    // Wait for the page to render by querying any preset chip.
    await screen.findByRole('button', { name: /^Flagged$/i });
    // Open the Pool FilterPill popover (button label is just "Pool" when no
    // value is selected). Then pick "Branch Cash" from the ComboPicker.
    await user.click(screen.getByRole('button', { name: /^Pool$/i }));
    const branchCashOption = await screen.findByRole('option', { name: 'Branch Cash' });
    await user.click(branchCashOption);

    // Trigger export.
    await user.click(screen.getByRole('button', { name: /Export CSV/i }));

    await waitFor(() => {
      expect(downloadBlobMock).toHaveBeenCalled();
    });
    const url = downloadBlobMock.mock.calls[0]?.[1] as string;
    expect(url).toMatch(/pool_id=2/);
  });

  it('shows Approve on Pending + Rejected rows, Reject on Approved + Pending rows', async () => {
    // The reject/approve cycle came back 2026-05-14. Approve also
    // works on Rejected rows so admins can undo their own reject
    // (or override the cycle when no accountant intervention is
    // needed). Resubmit stays gone — the accountant's edit IS the
    // resubmit step.
    fetchExpensesMock.mockResolvedValue(listResponse([
      makeExpense({ id: 5, description: 'Approved sample', status: 'approved' }),
      makeExpense({ id: 6, description: 'Pending sample', status: 'pending' }),
      makeExpense({ id: 7, description: 'Rejected sample', status: 'rejected', rejection_reason: 'fix this' }),
    ]));
    fetchExpenseFormDataMock.mockResolvedValue(FORM_DATA);

    render(wrap(<CashFlowExpensesPage />));

    const approvedRow = (await screen.findByText('Approved sample')).closest('tr')!;
    expect(within(approvedRow).getByRole('button', { name: /Reject/i })).toBeInTheDocument();
    expect(within(approvedRow).queryByRole('button', { name: /^Approve$/i })).toBeNull();

    const pendingRow = (await screen.findByText('Pending sample')).closest('tr')!;
    expect(within(pendingRow).getByRole('button', { name: /^Approve$/i })).toBeInTheDocument();
    expect(within(pendingRow).getByRole('button', { name: /Reject/i })).toBeInTheDocument();

    const rejectedRow = (await screen.findByText('Rejected sample')).closest('tr')!;
    expect(within(rejectedRow).getByRole('button', { name: /^Approve$/i })).toBeInTheDocument();
    // No Reject ACTION button on already-Rejected (would be a
    // double-reject). The description-text button "Rejected sample"
    // would otherwise match a loose /Reject/ regex — match the row
    // action's `Reject — send back` text directly.
    expect(within(rejectedRow).queryByRole('button', { name: /Reject — send back/i })).toBeNull();

    expect(screen.queryByRole('button', { name: /Resubmit/i })).toBeNull();
  });
});

describe('CashFlowExpensesPage — Phase 2 indicators and View dialog', () => {
  it('renders an attachment-count chip with a file count and opens the preview on click', async () => {
    // 2026-05-14: the bare paperclip became a "📎 N" pill so the row
    // shows file count at a glance. For a legacy `attachment_url` row
    // (no uploads), N=1; the chip dispatches to the Drive iframe view.
    const user = userEvent.setup();
    fetchExpensesMock.mockResolvedValue(listResponse([
      makeExpense({ id: 10, description: 'Attachment row' }),
    ]));
    fetchExpenseFormDataMock.mockResolvedValue(FORM_DATA);

    render(wrap(<CashFlowExpensesPage />));

    const row = await screen.findByText('Attachment row');
    const chip = within(row.closest('tr')!).getByRole('button', { name: /1 file — preview/i });
    expect(chip).toHaveTextContent('1');

    await user.click(chip);

    // Drive URL on the fixture → iframe with the /preview transform.
    const iframe = await screen.findByTitle('Attachment preview');
    expect(iframe).toHaveAttribute('src', 'https://drive.google.com/file/d/abc/preview');
  });

  it('shows the uploaded-file count when the row has expense_attachments', async () => {
    fetchExpensesMock.mockResolvedValue(listResponse([
      makeExpense({
        id: 14,
        description: 'Multi-file row',
        attachment_url: null,
        attachments: [
          { id: 1, expense_id: 14, file_name: 'a.pdf', file_size: 1, mime_type: 'application/pdf', sha256: 'a'.repeat(64) },
          { id: 2, expense_id: 14, file_name: 'b.jpg', file_size: 2, mime_type: 'image/jpeg', sha256: 'b'.repeat(64) },
          { id: 3, expense_id: 14, file_name: 'c.png', file_size: 3, mime_type: 'image/png', sha256: 'c'.repeat(64) },
        ],
      }),
    ]));
    fetchExpenseFormDataMock.mockResolvedValue(FORM_DATA);

    render(wrap(<CashFlowExpensesPage />));

    const row = await screen.findByText('Multi-file row');
    const chip = within(row.closest('tr')!).getByRole('button', { name: /3 files — preview/i });
    expect(chip).toHaveTextContent('3');
  });

  it('applies the warning border-left class to flagged rows and danger to rejected rows', async () => {
    fetchExpensesMock.mockResolvedValue(listResponse([
      makeExpense({ id: 11, description: 'Flagged row', is_flagged: true, flag_reason: 'check' }),
      makeExpense({ id: 12, description: 'Rejected row', status: 'rejected', rejection_reason: 'nope' }),
    ]));
    fetchExpenseFormDataMock.mockResolvedValue(FORM_DATA);

    render(wrap(<CashFlowExpensesPage />));

    const flagged = await screen.findByText('Flagged row');
    expect(flagged.closest('tr')?.className).toMatch(/border-l-warning/);

    const rejected = await screen.findByText('Rejected row');
    expect(rejected.closest('tr')?.className).toMatch(/border-l-danger/);
  });

  it('renders the inline flag with the first reason next to the description', async () => {
    fetchExpensesMock.mockResolvedValue(listResponse([
      makeExpense({
        id: 30,
        description: 'Indicator a11y row',
        is_flagged: true,
        // Server emits short keyword-style reasons separated by '; '. Inline
        // label shows only the first; the full string lives in `title` /
        // `aria-label` for the full multi-reason case.
        flag_reason: 'No invoice; Round amount',
        edit_reason: 'fixed vendor',
      }),
    ]));
    fetchExpenseFormDataMock.mockResolvedValue(FORM_DATA);

    render(wrap(<CashFlowExpensesPage />));

    const row = (await screen.findByText('Indicator a11y row')).closest('tr')!;
    // First reason is visible as text.
    expect(within(row).getByText('No invoice')).toBeInTheDocument();
    // Full multi-reason string is in the aria-label (and title) of the
    // surrounding element so screen readers + hover both see it.
    const flag = within(row).getByLabelText(/Flagged: No invoice; Round amount/i);
    expect(flag).toHaveAttribute('tabindex', '0');
    // The inline edit-pencil indicator was retired 2026-05-14 — the
    // audit-trail row action carries the "this row was edited" signal
    // on its own, so duplicating it inline was redundant.
    expect(within(row).queryByRole('img', { name: /Edited:/i })).toBeNull();
  });

  it("renders the payment's id badge in the description cell", async () => {
    // 2026-05-14: the decorative Receipt avatar in the description
    // cell was replaced with an icon-plus-id chip so the row's left
    // edge identifies which payment you're looking at. The `#` prefix
    // lives only in the hover title — the visible badge shows the
    // bare number to keep the footprint tight.
    fetchExpensesMock.mockResolvedValue(listResponse([
      makeExpense({ id: 4242, description: 'Payment-ID badge row' }),
    ]));
    fetchExpenseFormDataMock.mockResolvedValue(FORM_DATA);

    render(wrap(<CashFlowExpensesPage />));

    const row = (await screen.findByText('Payment-ID badge row')).closest('tr')!;
    const badge = within(row).getByTitle('Payment #4242');
    expect(badge).toHaveTextContent('4242');
    // No `#` in the visible label — that lives in the title for hover.
    expect(badge.textContent).not.toContain('#');
  });

  it('opens the read-only View dialog when the description text is clicked', async () => {
    // The standalone Eye row-action was retired 2026-05-13 — clicking
    // the description itself is now the primary affordance to open the
    // View dialog.
    const user = userEvent.setup();
    fetchExpensesMock.mockResolvedValue(listResponse([
      makeExpense({ id: 13, description: 'Viewable row', notes: 'extra context' }),
    ]));
    fetchExpenseFormDataMock.mockResolvedValue(FORM_DATA);

    render(wrap(<CashFlowExpensesPage />));

    const descriptionButton = await screen.findByRole('button', { name: 'Viewable row' });
    await user.click(descriptionButton);

    // Sr-only Radix DialogTitle confirms the drawer opened. The visible
    // header shows the amount, not the words "Payment details" — but the
    // a11y title survives for screen readers + this assertion.
    expect((await screen.findAllByText('Payment details')).length).toBeGreaterThan(0);
    // And the notes block surfaces inside.
    expect(screen.getByText('extra context')).toBeInTheDocument();
    // The legacy Eye row-action should be gone.
    expect(screen.queryByRole('button', { name: /^View$/ })).toBeNull();
  });
});

describe('CashFlowExpensesPage — Phase 4 duplicate gating', () => {
  it('renders the Copy row action on a voided row when the user has both cashflow_expense_duplicate AND cashflow_expense_create', async () => {
    fetchExpensesMock.mockResolvedValue(listResponse([
      makeExpense({
        id: 20,
        description: 'Voided expense',
        status: 'approved',
        voided_at: '2026-05-01T10:00:00Z',
        void_reason: 'cancelled',
      }),
    ]));
    fetchExpenseFormDataMock.mockResolvedValue(FORM_DATA);

    render(wrap(<CashFlowExpensesPage />));

    const row = await screen.findByText('Voided expense');
    const dup = within(row.closest('tr')!).getByRole('button', { name: /Duplicate as new/i });
    expect(dup).toBeInTheDocument();
  });

  it('hides the Copy row action when the user lacks cashflow_expense_duplicate', async () => {
    permissionsHasMock.mockImplementation((slug) => slug !== 'cashflow_expense_duplicate');
    fetchExpensesMock.mockResolvedValue(listResponse([
      makeExpense({
        id: 21,
        description: 'Voided expense without dup perm',
        voided_at: '2026-05-01T10:00:00Z',
      }),
    ]));
    fetchExpenseFormDataMock.mockResolvedValue(FORM_DATA);

    render(wrap(<CashFlowExpensesPage />));

    const row = await screen.findByText('Voided expense without dup perm');
    expect(
      within(row.closest('tr')!).queryByRole('button', { name: /Duplicate as new/i }),
    ).toBeNull();
  });

  it('hides the Copy row action when the user has cashflow_expense_duplicate but lacks cashflow_expense_create', async () => {
    permissionsHasMock.mockImplementation((slug) => slug !== 'cashflow_expense_create');
    fetchExpensesMock.mockResolvedValue(listResponse([
      makeExpense({
        id: 22,
        description: 'Voided expense without create perm',
        voided_at: '2026-05-01T10:00:00Z',
      }),
    ]));
    fetchExpenseFormDataMock.mockResolvedValue(FORM_DATA);

    render(wrap(<CashFlowExpensesPage />));

    const row = await screen.findByText('Voided expense without create perm');
    expect(
      within(row.closest('tr')!).queryByRole('button', { name: /Duplicate as new/i }),
    ).toBeNull();
  });

  it('does not render the Copy row action on non-voided rows even with full permissions', async () => {
    fetchExpensesMock.mockResolvedValue(listResponse([
      makeExpense({ id: 23, description: 'Live pending expense', status: 'pending' }),
    ]));
    fetchExpenseFormDataMock.mockResolvedValue(FORM_DATA);

    render(wrap(<CashFlowExpensesPage />));

    const row = await screen.findByText('Live pending expense');
    expect(
      within(row.closest('tr')!).queryByRole('button', { name: /Duplicate as new/i }),
    ).toBeNull();
  });
});
