import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Pins the Phase-1 period-lock warning on the create-expense form.
 *
 * Backend `ExpenseService` rejects create/edit/void when `expense_date`
 * falls inside an active `PeriodLock` range. Pre-fix, the SPA gave no
 * inline hint — users only learned at submit time via a server 422.
 *
 * The form now consumes `has_period_locks` from `/cashflow/expenses/form-data`
 * and surfaces an inline notice under the Date field. The warning is
 * non-blocking — the server stays the authority on which specific dates
 * are locked.
 */

const { fetchExpenseFormDataMock, createExpenseMock } = vi.hoisted(() => ({
  fetchExpenseFormDataMock: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  createExpenseMock: vi.fn<(...args: unknown[]) => Promise<unknown>>(() => Promise.resolve({ id: 1 })),
}));

vi.mock('@/lib/cashflow-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/cashflow-api')>(
    '@/lib/cashflow-api',
  );
  return {
    ...actual,
    fetchExpenseFormData: fetchExpenseFormDataMock,
    createExpense: createExpenseMock,
    adminEditExpense: vi.fn(),
  };
});

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const { permissionsHasMock } = vi.hoisted(() => ({
  permissionsHasMock: vi.fn<(slug: string) => boolean>(() => true),
}));

vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({
    has: (slug: string) => permissionsHasMock(slug),
    hasAny: () => true,
    list: ['cashflow.manage'],
  }),
}));

// Stub the heavier neighbouring dialogs the form lazily renders so the test
// stays focused on the link affordances.
vi.mock('./category-request-dialog', () => ({
  CategoryRequestDialog: ({ open }: { open: boolean }) =>
    open ? <div data-testid="category-request-dialog" /> : null,
}));
vi.mock('./vendor-form-dialog', () => ({
  VendorFormDialog: ({ open, mode }: { open: boolean; mode: string }) =>
    open ? <div data-testid={`vendor-form-dialog-${mode}`} /> : null,
}));

import { ExpenseFormDialog } from './expense-form-dialog';

function wrap(children: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

const FORM_DATA_BASE = {
  pools: [{ id: 1, name: 'HQ Cash', type: 'head_office_cash', is_active: true }],
  categories: [{ id: 1, name: 'Supplies', vendor_emphasis: false, is_active: true }],
  branches: [{ id: 1, name: 'Main' }],
  payment_modes: [{ id: 1, name: 'Cash' }],
  vendors: [],
  staff: [],
  threshold: 10000,
};

afterEach(() => {
  fetchExpenseFormDataMock.mockReset();
  createExpenseMock.mockReset();
  createExpenseMock.mockImplementation(() => Promise.resolve({ id: 1 }));
  permissionsHasMock.mockReset();
  permissionsHasMock.mockImplementation(() => true);
});

describe('ExpenseFormDialog — period-lock warning', () => {
  it('renders the inline period-lock notice when has_period_locks is true', async () => {
    fetchExpenseFormDataMock.mockResolvedValue({ ...FORM_DATA_BASE, has_period_locks: true });

    render(
      wrap(
        <ExpenseFormDialog mode="create" open onOpenChange={() => {}} />,
      ),
    );

    const notice = await screen.findByText(/locked periods/i);
    expect(notice).toBeInTheDocument();
    expect(notice.textContent).toMatch(/submitting with a date inside a locked range/i);
  });

  it('does not render the period-lock notice when has_period_locks is false', async () => {
    fetchExpenseFormDataMock.mockResolvedValue({ ...FORM_DATA_BASE, has_period_locks: false });

    render(
      wrap(
        <ExpenseFormDialog mode="create" open onOpenChange={() => {}} />,
      ),
    );

    // Wait for the Date field hint ("Today or up to 7 days ago.") to ensure
    // the form-data query has resolved.
    await screen.findByText(/Today or up to 7 days ago\./i);
    expect(screen.queryByText(/locked periods/i)).toBeNull();
  });

  it('does not render the period-lock notice when has_period_locks is absent (backward compat)', async () => {
    fetchExpenseFormDataMock.mockResolvedValue(FORM_DATA_BASE);

    render(
      wrap(
        <ExpenseFormDialog mode="create" open onOpenChange={() => {}} />,
      ),
    );

    await screen.findByText(/Today or up to 7 days ago\./i);
    expect(screen.queryByText(/locked periods/i)).toBeNull();
  });
});

describe('ExpenseFormDialog — duplicate-as-new prefill', () => {
  const VOIDED_SOURCE = {
    id: 99,
    account_id: 1,
    expense_date: '2025-12-01',
    amount: 4500,
    category_id: 1,
    paid_from_pool_id: 1,
    for_branch_id: 1,
    is_for_general: false,
    payment_method_id: 1,
    vendor_id: 7,
    staff_id: null,
    description: 'Sourced toner cartridges',
    reference_no: 'INV-9090',
    attachment_url: 'https://drive.google.com/file/d/srcfile/view',
    notes: 'pre-pay vendor X',
    status: 'approved' as const,
    is_flagged: false,
    flag_reason: null,
    rejection_reason: null,
    edit_reason: null,
    void_reason: 'cancelled by admin',
    voided_at: '2026-01-15T10:00:00Z',
    created_at: '2025-11-30T10:00:00Z',
    category: { id: 1, name: 'Supplies' },
    paid_from_pool: { id: 1, name: 'HQ Cash' },
    for_branch: { id: 1, name: 'Main' },
    payment_method: { id: 1, name: 'Cash' },
    vendor: { id: 7, name: 'AcmePrint' },
    staff: null,
    creator: { id: 1, name: 'Shahid' },
    verifier: { id: 2, name: 'Admin' },
  };

  it('shows the "from voided" header and prefills description/amount from the source row', async () => {
    fetchExpenseFormDataMock.mockResolvedValue({ ...FORM_DATA_BASE, has_period_locks: false });

    render(
      wrap(
        <ExpenseFormDialog
          mode="create"
          prefillFrom={VOIDED_SOURCE}
          open
          onOpenChange={() => {}}
        />,
      ),
    );

    await screen.findByText('New payment (from voided)');

    // Description text input is prefilled.
    const descriptionInput = await screen.findByDisplayValue('Sourced toner cartridges');
    expect(descriptionInput).toBeInTheDocument();
    // Amount is prefilled.
    expect(screen.getByDisplayValue('4500')).toBeInTheDocument();
    // Notes field was retired 2026-05-13 (0/626 expenses ever used it).
    // The DB column still carries `pre-pay vendor X` on the source row
    // but the form no longer surfaces it, so the prefill is a no-op for
    // this field.
    expect(screen.queryByDisplayValue('pre-pay vendor X')).toBeNull();
  });

  it('does not render the legacy "Category not listed?" suggest link', async () => {
    // The inline suggest-a-category link was retired 2026-05-13 — admins
    // manage categories from the dedicated settings page now. The
    // CategoryRequestDialog itself still exists for other callers; this
    // test pins that the form no longer surfaces it.
    fetchExpenseFormDataMock.mockResolvedValue({ ...FORM_DATA_BASE, has_period_locks: false });

    render(
      wrap(
        <ExpenseFormDialog mode="create" open onOpenChange={() => {}} />,
      ),
    );

    await screen.findByText(/Today or up to 7 days ago\./i);
    expect(screen.queryByRole('button', { name: /Category not listed\?/i })).toBeNull();
  });

  it('no longer renders the "Vendor not listed?" suggest link (feature removed)', async () => {
    // The inline suggest-a-vendor link + its request dialog were removed
    // 2026-05-18. Even with full permissions and the Vendor field shown
    // (VOIDED_SOURCE.category_id = 1 made vendor-emphasis), the link and
    // the request dialog must not appear.
    fetchExpenseFormDataMock.mockResolvedValue({
      ...FORM_DATA_BASE,
      categories: [{ id: 1, name: 'Supplies', vendor_emphasis: true, is_active: true }],
      has_period_locks: false,
    });
    // permissionsHasMock defaults to all-true (afterEach) — previously
    // that would have shown the link.

    render(
      wrap(
        <ExpenseFormDialog
          mode="create"
          prefillFrom={VOIDED_SOURCE}
          open
          onOpenChange={() => {}}
        />,
      ),
    );

    await screen.findByText('New payment (from voided)');
    await screen.findByText('Vendor', { selector: 'label' });
    expect(screen.queryByRole('button', { name: /Vendor not listed\?/i })).toBeNull();
    expect(screen.queryByText(/Suggest one/i)).toBeNull();
    expect(screen.queryByTestId('vendor-form-dialog-request')).toBeNull();
  });

  it('highlights the vendor-driven Vendor field with a soft background, not a hard border', async () => {
    // A vendor-emphasis category should draw the eye to the Vendor
    // select with a gentle amber wash — NOT a ring/border, which read
    // as an out-of-place "black box" against the borderless form.
    // VOIDED_SOURCE.category_id = 1, so making category 1 vendor-emphasis
    // renders the Vendor field on mount (no custom-Select interaction).
    fetchExpenseFormDataMock.mockResolvedValue({
      ...FORM_DATA_BASE,
      categories: [{ id: 1, name: 'Supplies', vendor_emphasis: true, is_active: true }],
      has_period_locks: false,
    });

    render(
      wrap(
        <ExpenseFormDialog
          mode="create"
          prefillFrom={VOIDED_SOURCE}
          open
          onOpenChange={() => {}}
        />,
      ),
    );

    await screen.findByText('New payment (from voided)');
    const wrapper = (
      await screen.findByText('Vendor', { selector: 'label' })
    ).parentElement;
    expect(wrapper).not.toBeNull();
    // Soft brand-cyan wash carries the emphasis (the app's standard
    // highlight tint). `accent-amber` is not a theme token.
    expect(wrapper).toHaveClass('bg-accent-cyan/10');
    // The "black border" the user objected to: ensure it's gone.
    expect(wrapper).not.toHaveClass('ring-1');
    expect(wrapper).not.toHaveClass('ring-inset');
  });

  it('renders the "Paid for" branch select (restored 2026-05-13)', async () => {
    // Branch attribution is back on the form after a short-lived removal.
    // Pin the presence so a future trim doesn't silently drop it again —
    // production rows depend on `for_branch_id` / `is_for_general` to
    // attribute spend to the correct branch's books.
    fetchExpenseFormDataMock.mockResolvedValue({ ...FORM_DATA_BASE, has_period_locks: false });

    render(wrap(<ExpenseFormDialog mode="create" open onOpenChange={() => {}} />));

    await screen.findByText(/Today or up to 7 days ago\./i);
    expect(screen.getByText('Paid for')).toBeInTheDocument();
    // Branch select renders inline; the option list lives inside the
    // native <select> so a plain text query catches it without opening.
    expect(screen.getByText('General / Company-wide')).toBeInTheDocument();
  });

  it('resets the date field to today even when the source row is older than the 7-day window', async () => {
    fetchExpenseFormDataMock.mockResolvedValue({ ...FORM_DATA_BASE, has_period_locks: false });

    render(
      wrap(
        <ExpenseFormDialog
          mode="create"
          prefillFrom={VOIDED_SOURCE}
          open
          onOpenChange={() => {}}
        />,
      ),
    );

    // Wait for the form fields to render (form-data query has resolved).
    await screen.findByDisplayValue('Sourced toner cartridges');
    const today = new Date().toISOString().slice(0, 10);
    // Radix Dialog portals out of the test wrapper — query at document level
    // by the registered field name (jsdom remaps unknown input types).
    const dateInput = document.querySelector('input[name="expense_date"]') as HTMLInputElement;
    expect(dateInput).toBeTruthy();
    expect(dateInput.value).toBe(today);
    expect(dateInput.value).not.toBe('2025-12-01');
  });
});

describe('ExpenseFormDialog — edit mode dirty signal', () => {
  // 2026-05-14: clicking "Remove" on the legacy-URL badge or
  // changing the attachment list is a side-state mutation that lives
  // outside RHF. Before the fix, those clicks never marked the form
  // as dirty, so the Save button stayed disabled even after the user
  // had made a real change. The fix ORs `removeLegacyUrl ||
  // attachmentsChanged` into the dirty signal passed to the footer.

  const EDIT_EXPENSE = {
    id: 42,
    account_id: 1,
    expense_date: '2026-04-27',
    amount: 1500,
    category_id: 1,
    paid_from_pool_id: 1,
    for_branch_id: 1,
    is_for_general: false,
    payment_method_id: 1,
    vendor_id: null,
    staff_id: null,
    description: 'Stationery',
    reference_no: '',
    attachment_url: 'https://drive.google.com/file/d/legacy/view',
    notes: null,
    status: 'approved' as const,
    is_flagged: false,
    flag_reason: null,
    rejection_reason: null,
    edit_reason: null,
    void_reason: null,
    voided_at: null,
    created_at: '2026-04-27T10:00:00Z',
    category: { id: 1, name: 'Supplies' },
    paid_from_pool: { id: 1, name: 'HQ Cash' },
    for_branch: { id: 1, name: 'Main' },
    payment_method: { id: 1, name: 'Cash' },
    vendor: null,
    staff: null,
    creator: { id: 1, name: 'Shahid' },
    verifier: null,
    attachments: [],
  };

  it('enables Save changes after clicking Remove on the legacy-receipt badge', async () => {
    const user = userEvent.setup();
    fetchExpenseFormDataMock.mockResolvedValue({ ...FORM_DATA_BASE, has_period_locks: false });

    render(
      wrap(
        <ExpenseFormDialog mode="edit" expense={EDIT_EXPENSE} open onOpenChange={() => {}} />,
      ),
    );

    // Wait for the form to mount.
    await screen.findByDisplayValue('Stationery');

    const saveBtn = screen.getByRole('button', { name: /Save changes/i });
    expect(saveBtn).toBeDisabled();

    // Click Remove on the legacy badge — this is the side-state path.
    await user.click(screen.getByRole('button', { name: /^Remove$/i }));

    // Side-state change now feeds into `isDirty` so the user can save
    // without first touching a registered form field.
    expect(saveBtn).not.toBeDisabled();
  });
});
