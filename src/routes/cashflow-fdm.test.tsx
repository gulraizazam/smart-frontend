import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/**
 * Pins the Front Desk Cash page's two jobs:
 *   1. Heading reads "Front Desk Cash" (kept in sync with the sidebar item;
 *      sidebar side is pinned in sidebar-data.test.ts).
 *   2. It ALWAYS scopes the cash panel to a single branch — it hands
 *      FdmCashPanel the FDM's first assigned branch id, never the unscoped
 *      `null`/`undefined` that the server expands to "all branches combined".
 *      Dropping the picker (reverting to a bare <FdmCashPanel/>) makes the
 *      captured branchId null and fails the scoping test.
 *
 * The panel internals (data fetch) belong to FdmCashPanel and are mocked; we
 * only capture the branchId prop the page passes down.
 */
const cashBranchIds: Array<number | null | undefined> = [];
vi.mock('@/components/management-dashboard/panels/fdm-cash-panel', () => ({
  FdmCashPanel: ({ branchId }: { branchId?: number | null }) => {
    cashBranchIds.push(branchId);
    return <div data-testid="fdm-cash-panel" />;
  },
}));

const { branchesRef } = vi.hoisted(() => ({
  branchesRef: { current: [] as { id: number; name: string }[] },
}));
vi.mock('@/lib/cashflow-api', () => ({
  fetchFdmBranches: () => Promise.resolve(branchesRef.current),
}));

import CashFlowFdmPage from './cashflow-fdm';

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <CashFlowFdmPage />
    </QueryClientProvider>,
  );
}

describe('CashFlowFdmPage', () => {
  it('renders the "Front Desk Cash" heading', () => {
    branchesRef.current = [{ id: 3, name: 'Bahadurabad' }];
    cashBranchIds.length = 0;
    renderPage();
    expect(screen.getByRole('heading', { name: 'Front Desk Cash' })).toBeInTheDocument();
  });

  it('scopes the cash panel to the FDM\'s first branch (never the all-branches fallback)', async () => {
    branchesRef.current = [
      { id: 3, name: 'Bahadurabad' },
      { id: 5, name: 'DHA' },
    ];
    cashBranchIds.length = 0;
    renderPage();

    // Panel appears once the branch list resolves and a branch is selected.
    await screen.findByTestId('fdm-cash-panel');
    const last = cashBranchIds.at(-1);
    expect(last).toBe(3);
    // Crucially: it must never have been handed the unscoped value.
    expect(cashBranchIds).not.toContain(null);
    expect(cashBranchIds).not.toContain(undefined);
  });

  it('shows "No branches assigned" and skips the cash panel when none are attached', async () => {
    branchesRef.current = [];
    cashBranchIds.length = 0;
    renderPage();

    // Body message (the picker also says "No branches assigned"; this phrase
    // is unique to the panel-area empty state).
    expect(
      await screen.findByText(/Ask an administrator to attach you to one/i),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('fdm-cash-panel')).toBeNull();
  });
});
