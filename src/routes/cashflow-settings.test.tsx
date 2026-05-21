import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';

/**
 * Pins the Plan A pending-requests card permission gates (Phase 5 QA fix):
 *   - User with `cashflow_vendor_manage` sees vendor approve/dismiss buttons.
 *   - User without `cashflow_vendor_manage` sees a "needs permission" hint.
 *   - Same for category-manage on category suggestions.
 *
 * Plus the section-nav shell (2026-05-17 rework): the page is now a
 * left-nav master-detail console — only the active section's card is
 * mounted, deep-linked via `?section=`, default `general`, and the
 * destructive Reset action lives in an isolated bottom Danger zone (no
 * longer in the page header). The permission tests therefore navigate to
 * the "Pending requests" section first before asserting on its rows.
 *
 * The full settings page composes many cards; we mock most data sources so
 * the test stays focused on the gated behaviour under test.
 */

const {
  fetchVendorRequestsMock,
  fetchCategorySuggestionsMock,
  fetchCashFlowSettingsMock,
  fetchPeriodLocksMock,
  fetchCashflowAuditLogsMock,
  fetchEligibleStaffMock,
  dismissVendorRequestMock,
  dismissCategorySuggestionMock,
  updateCashFlowPoolMock,
  toggleCashFlowCategoryMock,
  toggleStaffEligibilityMock,
  permissionsHasMock,
} = vi.hoisted(() => ({
  fetchVendorRequestsMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchCategorySuggestionsMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchCashFlowSettingsMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchPeriodLocksMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchCashflowAuditLogsMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchEligibleStaffMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  dismissVendorRequestMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(() =>
    Promise.resolve(),
  ),
  dismissCategorySuggestionMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(() =>
    Promise.resolve(),
  ),
  updateCashFlowPoolMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(() =>
    Promise.resolve({}),
  ),
  toggleCashFlowCategoryMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(() =>
    Promise.resolve({}),
  ),
  toggleStaffEligibilityMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(() =>
    Promise.resolve(),
  ),
  permissionsHasMock: vi.fn<(slug: string) => boolean>(() => true),
}));

vi.mock('@/lib/cashflow-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/cashflow-api')>(
    '@/lib/cashflow-api',
  );
  return {
    ...actual,
    fetchVendorRequests: fetchVendorRequestsMock,
    fetchCategorySuggestions: fetchCategorySuggestionsMock,
    fetchCashFlowSettings: fetchCashFlowSettingsMock,
    fetchPeriodLocks: fetchPeriodLocksMock,
    fetchCashflowAuditLogs: fetchCashflowAuditLogsMock,
    fetchEligibleStaff: fetchEligibleStaffMock,
    approveVendorRequest: vi.fn(() => Promise.resolve()),
    dismissVendorRequest: dismissVendorRequestMock,
    approveCategorySuggestion: vi.fn(() => Promise.resolve()),
    dismissCategorySuggestion: dismissCategorySuggestionMock,
    updateCashFlowPool: updateCashFlowPoolMock,
    toggleCashFlowCategory: toggleCashFlowCategoryMock,
    toggleStaffEligibility: toggleStaffEligibilityMock,
  };
});

vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({
    has: (slug: string) => permissionsHasMock(slug),
    hasAny: () => true,
    list: ['cashflow.settings.manage'],
  }),
}));

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

// Stub the heavy neighbour dialogs/cards so the test focuses on the
// pending-requests card.
vi.mock('@/components/cashflow/pool-form-dialog', () => ({
  PoolFormDialog: () => null,
}));
vi.mock('@/components/cashflow/category-form-dialog', () => ({
  CategoryFormDialog: () => null,
}));
vi.mock('@/components/cashflow/period-lock-form-dialog', () => ({
  PeriodLockFormDialog: () => null,
}));
// Functional stub: surfaces the title and a confirm button that drives the
// real `mutate(reason)`/`onClose` props, so the dismiss-reason flow can be
// asserted without the dialog's internal textarea/validation (covered by
// reason-prompt-dialog.test.tsx).
vi.mock('@/components/cashflow/reason-prompt-dialog', () => ({
  ReasonPromptDialog: (props: {
    open: boolean;
    title: string;
    submitLabel: string;
    mutate: (reason: string) => Promise<unknown>;
    onClose: () => void;
  }) =>
    props.open ? (
      <div role="dialog" aria-label="reason-prompt">
        <p>{props.title}</p>
        <button
          type="button"
          onClick={async () => {
            await props.mutate('Duplicate of an existing entry');
            props.onClose();
          }}
        >
          {`confirm-${props.submitLabel}`}
        </button>
      </div>
    ) : null,
}));

import CashFlowSettingsPage from './cashflow-settings';

function wrap(children: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return (
    <BrowserRouter>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </BrowserRouter>
  );
}

// Same providers as `wrap`, but on a MemoryRouter seeded at a specific
// URL — exercises the `?section=` deep link without touching jsdom's
// shared history.
function wrapAt(children: ReactNode, initialEntry: string) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return (
    <MemoryRouter initialEntries={[initialEntry]}>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </MemoryRouter>
  );
}

// Sections are mounted lazily by the left nav, so a test that asserts on
// a non-default section must click into it first.
async function gotoSection(name: string) {
  await userEvent.click(screen.getByRole('button', { name }));
}

const VENDOR_ROW = {
  id: 1,
  account_id: 1,
  name: 'AcmeWidgets',
  contact_person: 'Jane Doe',
  phone: '0300-0000000',
  email: null,
  reason: null,
  status: 'pending' as const,
  admin_notes: null,
  created_by: 1,
  created_at: '2026-05-13T10:00:00Z',
  creator: { id: 1, name: 'Submitter' },
};

const CATEGORY_ROW = {
  id: 7,
  account_id: 1,
  name: 'Vehicle maintenance',
  description: 'Servicing + parts',
  status: 'pending' as const,
  admin_notes: null,
  requested_by: 9,
  category_id: null,
  created_at: '2026-05-13T10:00:00Z',
  requester: { id: 9, name: 'Asma Suggestor' },
};

const EMPTY_SETTINGS = {
  settings: {},
  pools: [],
  categories: [],
  payment_modes: [],
  has_period_locks: false,
};

afterEach(() => {
  fetchVendorRequestsMock.mockReset();
  fetchCategorySuggestionsMock.mockReset();
  fetchCashFlowSettingsMock.mockReset();
  fetchPeriodLocksMock.mockReset();
  fetchCashflowAuditLogsMock.mockReset();
  fetchEligibleStaffMock.mockReset();
  dismissVendorRequestMock.mockReset();
  dismissVendorRequestMock.mockImplementation(() => Promise.resolve());
  dismissCategorySuggestionMock.mockReset();
  dismissCategorySuggestionMock.mockImplementation(() => Promise.resolve());
  updateCashFlowPoolMock.mockReset();
  updateCashFlowPoolMock.mockImplementation(() => Promise.resolve({}));
  toggleCashFlowCategoryMock.mockReset();
  toggleCashFlowCategoryMock.mockImplementation(() => Promise.resolve({}));
  toggleStaffEligibilityMock.mockReset();
  toggleStaffEligibilityMock.mockImplementation(() => Promise.resolve());
  permissionsHasMock.mockReset();
  permissionsHasMock.mockImplementation(() => true);
  // BrowserRouter reads the shared jsdom history; a prior test's
  // `?section=` nav would otherwise leak into the next render's default.
  window.history.pushState(null, '', '/');
});

function seedDefaultMocks() {
  fetchCashFlowSettingsMock.mockResolvedValue(EMPTY_SETTINGS);
  fetchPeriodLocksMock.mockResolvedValue([]);
  fetchCashflowAuditLogsMock.mockResolvedValue({
    data: [],
    meta: { current_page: 1, last_page: 1, per_page: 25, total: 0 },
  });
  fetchEligibleStaffMock.mockResolvedValue([]);
}

describe('PendingRequestsCard — permission gating', () => {
  it('shows approve/dismiss buttons when the user has both manage slugs', async () => {
    seedDefaultMocks();
    fetchVendorRequestsMock.mockResolvedValue({
      data: [VENDOR_ROW],
      meta: { current_page: 1, last_page: 1, per_page: 25, total: 1 },
    });
    fetchCategorySuggestionsMock.mockResolvedValue({
      data: [CATEGORY_ROW],
      meta: { current_page: 1, last_page: 1, per_page: 25, total: 1 },
    });

    render(wrap(<CashFlowSettingsPage />));
    await gotoSection('Pending requests');

    const vendorRow = (await screen.findByText('AcmeWidgets')).closest('tr')!;
    expect(within(vendorRow).getByRole('button', { name: /Approve/ })).toBeInTheDocument();
    expect(within(vendorRow).getByRole('button', { name: /Dismiss/ })).toBeInTheDocument();

    const categoryRow = (await screen.findByText('Vehicle maintenance')).closest('tr')!;
    expect(within(categoryRow).getByRole('button', { name: /Approve/ })).toBeInTheDocument();
    expect(within(categoryRow).getByRole('button', { name: /Dismiss/ })).toBeInTheDocument();
  });

  it('hides vendor approve/dismiss when the user lacks cashflow_vendor_manage', async () => {
    seedDefaultMocks();
    permissionsHasMock.mockImplementation((slug) => slug !== 'cashflow.vendor.manage');
    fetchVendorRequestsMock.mockResolvedValue({
      data: [VENDOR_ROW],
      meta: { current_page: 1, last_page: 1, per_page: 25, total: 1 },
    });
    fetchCategorySuggestionsMock.mockResolvedValue({
      data: [],
      meta: { current_page: 1, last_page: 1, per_page: 25, total: 0 },
    });

    render(wrap(<CashFlowSettingsPage />));
    await gotoSection('Pending requests');

    const vendorRow = (await screen.findByText('AcmeWidgets')).closest('tr')!;
    expect(within(vendorRow).queryByRole('button', { name: /Approve/ })).toBeNull();
    expect(within(vendorRow).getByText(/Needs vendor-manage permission/i)).toBeInTheDocument();
  });

  it('hides category approve/dismiss when the user lacks cashflow_category_manage', async () => {
    seedDefaultMocks();
    permissionsHasMock.mockImplementation((slug) => slug !== 'cashflow.category.manage');
    fetchVendorRequestsMock.mockResolvedValue({
      data: [],
      meta: { current_page: 1, last_page: 1, per_page: 25, total: 0 },
    });
    fetchCategorySuggestionsMock.mockResolvedValue({
      data: [CATEGORY_ROW],
      meta: { current_page: 1, last_page: 1, per_page: 25, total: 1 },
    });

    render(wrap(<CashFlowSettingsPage />));
    await gotoSection('Pending requests');

    const categoryRow = (await screen.findByText('Vehicle maintenance')).closest('tr')!;
    expect(within(categoryRow).queryByRole('button', { name: /Approve/ })).toBeNull();
    expect(within(categoryRow).getByText(/Needs category-manage permission/i)).toBeInTheDocument();
  });
});

describe('section nav + Danger zone', () => {
  it('defaults to General and mounts only the active section', async () => {
    seedDefaultMocks();
    fetchVendorRequestsMock.mockResolvedValue({
      data: [VENDOR_ROW],
      meta: { current_page: 1, last_page: 1, per_page: 25, total: 1 },
    });
    fetchCategorySuggestionsMock.mockResolvedValue({
      data: [],
      meta: { current_page: 1, last_page: 1, per_page: 25, total: 0 },
    });

    render(wrap(<CashFlowSettingsPage />));

    // General is the implicit default — its section is mounted…
    expect(
      await screen.findByRole('heading', { name: /General settings/i }),
    ).toBeInTheDocument();
    // …and no other section's content is in the tree until navigated to.
    expect(
      screen.queryByRole('heading', { name: /Pending requests/i }),
    ).toBeNull();
    expect(screen.queryByText('AcmeWidgets')).toBeNull();

    await gotoSection('Pending requests');

    expect(await screen.findByText('AcmeWidgets')).toBeInTheDocument();
    // Switching sections unmounts the previous one.
    expect(
      screen.queryByRole('heading', { name: /General settings/i }),
    ).toBeNull();
  });

  it('deep-links straight to a section via ?section=', async () => {
    seedDefaultMocks();

    render(wrapAt(<CashFlowSettingsPage />, '/cashflow/settings?section=audit'));

    expect(
      await screen.findByRole('heading', { name: /Audit log/i }),
    ).toBeInTheDocument();
    // The default section is not mounted when the URL targets another.
    expect(
      screen.queryByRole('heading', { name: /General settings/i }),
    ).toBeNull();
  });

  it('moves Reset out of the header into the Danger zone', async () => {
    seedDefaultMocks();

    render(wrap(<CashFlowSettingsPage />));
    await screen.findByRole('heading', { name: /General settings/i });

    // Not in the header / not on the default section anymore.
    expect(screen.queryByRole('button', { name: /Reset module/i })).toBeNull();
    expect(screen.queryByText('Period locked')).toBeNull();

    await gotoSection('Danger zone');

    expect(
      screen.getByRole('button', { name: /Reset module/i }),
    ).toBeInTheDocument();
  });

  it('blocks Reset in the Danger zone while periods are locked', async () => {
    seedDefaultMocks();
    fetchCashFlowSettingsMock.mockResolvedValue({
      ...EMPTY_SETTINGS,
      has_period_locks: true,
    });

    render(wrap(<CashFlowSettingsPage />));

    // The lock signal is surfaced in the page header.
    expect(await screen.findByText('Period locked')).toBeInTheDocument();

    await gotoSection('Danger zone');

    expect(screen.queryByRole('button', { name: /Reset module/i })).toBeNull();
    expect(
      screen.getByText(/Unlock all periods before resetting/i),
    ).toBeInTheDocument();
  });
});

describe('audit log filter — full backend vocabulary', () => {
  it('exposes the entities/actions the cashflow module actually writes', async () => {
    seedDefaultMocks();

    render(wrap(<CashFlowSettingsPage />));
    await gotoSection('Audit log');

    await screen.findByRole('heading', { name: /Audit log/i });

    // Entity types the Settings/Pools/Categories sections write — none of
    // these were selectable before (filter was a hardcoded subset).
    for (const opt of [
      'Setting',
      'Module',
      'Cash pool',
      'Staff eligibility',
      'Category request',
      'Vendor request',
      'Staff transfer',
    ]) {
      expect(screen.getByText(opt)).toBeInTheDocument();
    }
    // Actions those flows emit.
    for (const opt of ['Reset', 'Deleted', 'Deactivated', 'Auto-created']) {
      expect(screen.getByText(opt)).toBeInTheDocument();
    }
  });
});

describe('pending requests — review detail + dismiss reason', () => {
  it('shows who submitted a category suggestion', async () => {
    seedDefaultMocks();
    fetchVendorRequestsMock.mockResolvedValue({
      data: [],
      meta: { current_page: 1, last_page: 1, per_page: 25, total: 0 },
    });
    fetchCategorySuggestionsMock.mockResolvedValue({
      data: [CATEGORY_ROW],
      meta: { current_page: 1, last_page: 1, per_page: 25, total: 1 },
    });

    render(wrap(<CashFlowSettingsPage />));
    await gotoSection('Pending requests');

    const row = (await screen.findByText('Vehicle maintenance')).closest('tr')!;
    expect(within(row).getByText('Asma Suggestor')).toBeInTheDocument();
  });

  it('dismissing a category suggestion captures a reason', async () => {
    seedDefaultMocks();
    fetchVendorRequestsMock.mockResolvedValue({
      data: [],
      meta: { current_page: 1, last_page: 1, per_page: 25, total: 0 },
    });
    fetchCategorySuggestionsMock.mockResolvedValue({
      data: [CATEGORY_ROW],
      meta: { current_page: 1, last_page: 1, per_page: 25, total: 1 },
    });
    const user = userEvent.setup();

    render(wrap(<CashFlowSettingsPage />));
    await gotoSection('Pending requests');

    const row = (await screen.findByText('Vehicle maintenance')).closest('tr')!;
    // Clicking Dismiss no longer fires the mutation directly — it opens the
    // reason prompt; the reason is what fixes the "admin_notes always null".
    await user.click(within(row).getByRole('button', { name: /Dismiss/i }));
    expect(dismissCategorySuggestionMock).not.toHaveBeenCalled();

    const dialog = await screen.findByRole('dialog', { name: 'reason-prompt' });
    expect(within(dialog).getByText('Dismiss "Vehicle maintenance"?')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'confirm-Dismiss' }));

    await waitFor(() =>
      expect(dismissCategorySuggestionMock).toHaveBeenCalledWith(
        7,
        'Duplicate of an existing entry',
      ),
    );
  });

  it('dismissing a vendor request captures a reason', async () => {
    seedDefaultMocks();
    fetchVendorRequestsMock.mockResolvedValue({
      data: [VENDOR_ROW],
      meta: { current_page: 1, last_page: 1, per_page: 25, total: 1 },
    });
    fetchCategorySuggestionsMock.mockResolvedValue({
      data: [],
      meta: { current_page: 1, last_page: 1, per_page: 25, total: 0 },
    });
    const user = userEvent.setup();

    render(wrap(<CashFlowSettingsPage />));
    await gotoSection('Pending requests');

    const row = (await screen.findByText('AcmeWidgets')).closest('tr')!;
    await user.click(within(row).getByRole('button', { name: /Dismiss/i }));

    const dialog = await screen.findByRole('dialog', { name: 'reason-prompt' });
    expect(within(dialog).getByText('Dismiss "AcmeWidgets"?')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'confirm-Dismiss' }));

    await waitFor(() =>
      expect(dismissVendorRequestMock).toHaveBeenCalledWith(
        1,
        'Duplicate of an existing entry',
      ),
    );
  });
});

// Mid-day UTC so the rendered local date stays May 17 across realistic
// runner timezones.
const AUDIT_ROWS = [
  {
    id: 3,
    action: 'updated',
    entity_type: 'setting',
    entity_id: 0,
    old_values: { approval_threshold: '10000' },
    new_values: { approval_threshold: '25000' },
    reason: 'Threshold change note',
    created_at: '2026-05-17T12:00:00Z',
    user: { id: 1, name: 'Super Admin' },
  },
  {
    id: 2,
    action: 'deactivated',
    entity_type: 'vendor',
    entity_id: 31,
    old_values: null,
    new_values: null,
    reason: 'Vendor closed note',
    created_at: '2026-05-17T13:00:00Z',
    user: { id: 1, name: 'Super Admin' },
  },
  {
    id: 1,
    action: 'updated',
    entity_type: 'user',
    entity_id: 67999,
    old_values: { is_advance_eligible: false },
    new_values: { is_advance_eligible: true },
    reason: 'Advance eligibility toggled',
    created_at: '2026-05-17T14:00:00Z',
    user: { id: 1, name: 'Super Admin' },
  },
];

function seedAuditRows() {
  seedDefaultMocks();
  fetchCashflowAuditLogsMock.mockResolvedValue({
    data: AUDIT_ROWS,
    meta: { current_page: 1, last_page: 1, per_page: 25, total: AUDIT_ROWS.length },
  });
}

describe('audit log — readable rows', () => {
  it('formats timestamps via the shared date cell, not a raw UTC slice', async () => {
    seedAuditRows();

    render(wrap(<CashFlowSettingsPage />));
    await gotoSection('Audit log');
    await screen.findByText('Threshold change note');

    // The old hand-rolled `created_at.slice(0,16).replace('T',' ')` output
    // must be gone; the canonical formatTableDate form must be present.
    expect(screen.queryByText(/2026-05-17[ T]12:00/)).toBeNull();
    expect(screen.getAllByText(/May 17, 26/).length).toBeGreaterThan(0);
  });

  it('humanises entity types and hides the #0 module sentinel', async () => {
    seedAuditRows();

    render(wrap(<CashFlowSettingsPage />));
    await gotoSection('Audit log');

    const settingRow = (await screen.findByText('Threshold change note')).closest('tr')!;
    expect(within(settingRow).getByText('Setting')).toBeInTheDocument();
    // Sentinel id 0 → no "#id", and never the raw lowercase enum.
    expect(within(settingRow).queryByText(/#\d/)).toBeNull();
    expect(within(settingRow).queryByText('setting')).toBeNull();

    const userRow = (await screen.findByText('Advance eligibility toggled')).closest('tr')!;
    expect(within(userRow).getByText('Staff eligibility')).toBeInTheDocument();
    expect(within(userRow).getByText('#67999')).toBeInTheDocument();

    const vendorRow = (await screen.findByText('Vendor closed note')).closest('tr')!;
    expect(within(vendorRow).getByText('Vendor')).toBeInTheDocument();
    expect(within(vendorRow).getByText('#31')).toBeInTheDocument();
    // Action badge is title-cased, not the raw enum.
    expect(within(vendorRow).getByText('Deactivated')).toBeInTheDocument();
    expect(within(vendorRow).queryByText('deactivated')).toBeNull();
  });

  it('expands to a field-level diff; rows with no values are not expandable', async () => {
    seedAuditRows();
    const user = userEvent.setup();

    render(wrap(<CashFlowSettingsPage />));
    await gotoSection('Audit log');

    const settingRow = (await screen.findByText('Threshold change note')).closest('tr')!;
    // No diff visible until expanded.
    expect(screen.queryByText('Approval threshold')).toBeNull();

    await user.click(within(settingRow).getByRole('button', { name: 'Show changes' }));

    expect(screen.getByText('Approval threshold')).toBeInTheDocument();
    expect(screen.getByText('10000')).toBeInTheDocument();
    expect(screen.getByText('25000')).toBeInTheDocument();

    // null old/new ⇒ nothing to diff ⇒ no expand affordance.
    const vendorRow = (await screen.findByText('Vendor closed note')).closest('tr')!;
    expect(
      within(vendorRow).queryByRole('button', { name: /changes/i }),
    ).toBeNull();
  });
});

const ACTIVE_POOL = {
  id: 5,
  account_id: 1,
  type: 'bank_account' as const,
  location_id: null,
  name: 'HBL Main',
  opening_balance: 1000,
  cached_balance: 1500,
  is_active: 1,
  opening_balance_frozen: false,
  location: null,
};

const ACTIVE_CATEGORY = {
  id: 3,
  account_id: 1,
  name: 'Utilities',
  description: 'Power & water',
  vendor_emphasis: 0,
  is_active: 1,
};

describe('pools — retire via toggle, never delete', () => {
  it('has no Delete control; the status is a clickable Deactivate toggle', async () => {
    seedDefaultMocks();
    fetchCashFlowSettingsMock.mockResolvedValue({
      ...EMPTY_SETTINGS,
      pools: [ACTIVE_POOL],
    });
    const user = userEvent.setup();

    render(wrap(<CashFlowSettingsPage />));
    await gotoSection('Pools');

    const row = (await screen.findByText('HBL Main')).closest('tr')!;
    // The destructive delete affordance is gone entirely.
    expect(within(row).queryByRole('button', { name: /delete/i })).toBeNull();

    const toggle = within(row).getByRole('switch', { name: 'Deactivate' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');

    await user.click(toggle);
    await waitFor(() =>
      expect(updateCashFlowPoolMock).toHaveBeenCalledWith(5, { is_active: 0 }),
    );
  });

  it('activates an inactive pool', async () => {
    seedDefaultMocks();
    fetchCashFlowSettingsMock.mockResolvedValue({
      ...EMPTY_SETTINGS,
      pools: [{ ...ACTIVE_POOL, is_active: 0 }],
    });
    const user = userEvent.setup();

    render(wrap(<CashFlowSettingsPage />));
    await gotoSection('Pools');

    const row = (await screen.findByText('HBL Main')).closest('tr')!;
    const toggle = within(row).getByRole('switch', { name: 'Activate' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');

    await user.click(toggle);
    await waitFor(() =>
      expect(updateCashFlowPoolMock).toHaveBeenCalledWith(5, { is_active: 1 }),
    );
  });

  it('categories use the same shared toggle (still wired to its endpoint)', async () => {
    seedDefaultMocks();
    fetchCashFlowSettingsMock.mockResolvedValue({
      ...EMPTY_SETTINGS,
      categories: [ACTIVE_CATEGORY],
    });
    const user = userEvent.setup();

    render(wrap(<CashFlowSettingsPage />));
    await gotoSection('Categories');

    const row = (await screen.findByText('Utilities')).closest('tr')!;
    await user.click(within(row).getByRole('switch', { name: 'Deactivate' }));

    await waitFor(() =>
      expect(toggleCashFlowCategoryMock).toHaveBeenCalledWith(3),
    );
  });

  it('eligible staff use the same shared switch', async () => {
    seedDefaultMocks();
    fetchEligibleStaffMock.mockResolvedValue([
      { id: 42, name: 'Jane Doe', email: 'jane@example.com', is_advance_eligible: 0 },
    ]);
    const user = userEvent.setup();

    render(wrap(<CashFlowSettingsPage />));
    await gotoSection('Eligible staff');

    const sw = await screen.findByRole('switch', {
      name: 'Toggle eligibility for Jane Doe',
    });
    expect(sw).toHaveAttribute('aria-checked', 'false');

    await user.click(sw);
    await waitFor(() =>
      expect(toggleStaffEligibilityMock).toHaveBeenCalledWith(42, true),
    );
  });
});
