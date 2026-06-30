import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/**
 * Pins the row-action permission gating on the Discounts list.
 *
 * Regression this guards against: the Edit/Delete affordances used a lenient
 * `perms.edit !== false` check (and the mobile Edit/Delete buttons had NO
 * gate at all), so a role like Operations — view + activate/deactivate but
 * NOT `discounts.edit` / `discounts.destroy` — saw an Edit button that opened
 * a blank, unsavable form (the server 403s the prefill). The buttons now gate
 * on the authoritative per-user permission list, mirroring the server gates
 * exactly. Both layouts (desktop icon row + mobile card grid) render in
 * jsdom, so each visible button is asserted in both.
 */

const { mockHas } = vi.hoisted(() => ({
  mockHas: vi.fn<(g: string) => boolean>(),
}));

vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({
    has: mockHas,
    hasAny: () => false,
    list: [],
    isSuperAdmin: false,
  }),
}));

const discountRow = {
  id: 1,
  name: 'Eid Special',
  type: 'Percentage' as const,
  amount: '10.00',
  discount_type: 'Treatment',
  start: 'May 01,2026',
  end: 'May 31,2026',
  active: true,
  allocations_count: 2,
  plans_count: 0,
};

vi.mock('@/lib/use-data-table', () => ({
  useDataTable: () => ({
    rows: [discountRow],
    total: 1,
    totalPages: 1,
    page: 1,
    perPage: 10,
    setPage: vi.fn(),
    setPerPage: vi.fn(),
    isLoading: false,
    query: { isFetching: false, error: null },
    // The page's own `perms` from the datatable is intentionally empty here:
    // the gate under test reads the per-user permission list, not this.
    permissions: {},
  }),
}));

// Debounce passthrough so the search field doesn't schedule timers.
vi.mock('@/lib/use-debounced-value', () => ({
  useDebouncedValue: (v: unknown) => v,
}));

import DiscountsPage from './discounts';

function renderPage() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={qc}>
      <DiscountsPage />
    </QueryClientProvider>,
  );
}

/** Route the mocked `has(gate)` to a fixed grant set. */
function grant(...gates: string[]) {
  const set = new Set(gates);
  mockHas.mockImplementation((g: string) => set.has(g));
}

afterEach(() => {
  mockHas.mockReset();
});

describe('DiscountsPage — row-action permission gating', () => {
  it('hides Edit when the user lacks discounts.edit (Operations-like)', () => {
    grant('discounts.list.view'); // view only — no edit, no delete
    renderPage();
    // The discount row renders (canView granted), but no Edit affordance.
    expect(screen.getAllByText('Eid Special').length).toBeGreaterThan(0);
    expect(screen.queryAllByRole('button', { name: 'Edit' })).toHaveLength(0);
  });

  it('hides Delete when the user lacks discounts.destroy', () => {
    grant('discounts.list.view');
    renderPage();
    expect(screen.queryAllByRole('button', { name: 'Delete' })).toHaveLength(0);
  });

  it('shows Edit and Delete (desktop + mobile) when both permissions are granted', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    grant('discounts.list.view', 'discounts.edit', 'discounts.destroy');
    renderPage();
    // Mobile card grid keeps its inline buttons.
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    // Desktop row collapses its actions into a kebab — opening it reveals both.
    await user.click(screen.getByRole('button', { name: 'Actions for Eid Special' }));
    expect(await screen.findByRole('menuitem', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeInTheDocument();
  });
});
