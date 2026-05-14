import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router';
import type { ReactNode } from 'react';

/**
 * Pins the Plan A pending-requests card permission gates (Phase 5 QA fix):
 *   - User with `cashflow_vendor_manage` sees vendor approve/dismiss buttons.
 *   - User without `cashflow_vendor_manage` sees a "needs permission" hint.
 *   - Same for category-manage on category suggestions.
 *
 * The full settings page composes many cards; we mock most data sources so
 * the test stays focused on the pending-requests card permission gating.
 */

const {
  fetchVendorRequestsMock,
  fetchCategorySuggestionsMock,
  fetchCashFlowSettingsMock,
  fetchPeriodLocksMock,
  fetchCashflowAuditLogsMock,
  fetchEligibleStaffMock,
  permissionsHasMock,
} = vi.hoisted(() => ({
  fetchVendorRequestsMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchCategorySuggestionsMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchCashFlowSettingsMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchPeriodLocksMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchCashflowAuditLogsMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchEligibleStaffMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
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
    dismissVendorRequest: vi.fn(() => Promise.resolve()),
    approveCategorySuggestion: vi.fn(() => Promise.resolve()),
    dismissCategorySuggestion: vi.fn(() => Promise.resolve()),
  };
});

vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({
    has: (slug: string) => permissionsHasMock(slug),
    hasAny: () => true,
    list: ['cashflow_settings'],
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
vi.mock('@/components/cashflow/reason-prompt-dialog', () => ({
  ReasonPromptDialog: () => null,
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
  created_at: '2026-05-13T10:00:00Z',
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
  permissionsHasMock.mockReset();
  permissionsHasMock.mockImplementation(() => true);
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

    const vendorRow = (await screen.findByText('AcmeWidgets')).closest('tr')!;
    expect(within(vendorRow).getByRole('button', { name: /Approve/ })).toBeInTheDocument();
    expect(within(vendorRow).getByRole('button', { name: /Dismiss/ })).toBeInTheDocument();

    const categoryRow = (await screen.findByText('Vehicle maintenance')).closest('tr')!;
    expect(within(categoryRow).getByRole('button', { name: /Approve/ })).toBeInTheDocument();
    expect(within(categoryRow).getByRole('button', { name: /Dismiss/ })).toBeInTheDocument();
  });

  it('hides vendor approve/dismiss when the user lacks cashflow_vendor_manage', async () => {
    seedDefaultMocks();
    permissionsHasMock.mockImplementation((slug) => slug !== 'cashflow_vendor_manage');
    fetchVendorRequestsMock.mockResolvedValue({
      data: [VENDOR_ROW],
      meta: { current_page: 1, last_page: 1, per_page: 25, total: 1 },
    });
    fetchCategorySuggestionsMock.mockResolvedValue({
      data: [],
      meta: { current_page: 1, last_page: 1, per_page: 25, total: 0 },
    });

    render(wrap(<CashFlowSettingsPage />));

    const vendorRow = (await screen.findByText('AcmeWidgets')).closest('tr')!;
    expect(within(vendorRow).queryByRole('button', { name: /Approve/ })).toBeNull();
    expect(within(vendorRow).getByText(/Needs vendor-manage permission/i)).toBeInTheDocument();
  });

  it('hides category approve/dismiss when the user lacks cashflow_category_manage', async () => {
    seedDefaultMocks();
    permissionsHasMock.mockImplementation((slug) => slug !== 'cashflow_category_manage');
    fetchVendorRequestsMock.mockResolvedValue({
      data: [],
      meta: { current_page: 1, last_page: 1, per_page: 25, total: 0 },
    });
    fetchCategorySuggestionsMock.mockResolvedValue({
      data: [CATEGORY_ROW],
      meta: { current_page: 1, last_page: 1, per_page: 25, total: 1 },
    });

    render(wrap(<CashFlowSettingsPage />));

    const categoryRow = (await screen.findByText('Vehicle maintenance')).closest('tr')!;
    expect(within(categoryRow).queryByRole('button', { name: /Approve/ })).toBeNull();
    expect(within(categoryRow).getByText(/Needs category-manage permission/i)).toBeInTheDocument();
  });
});
