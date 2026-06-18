import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';

/**
 * The dashboard tab switcher renders ONLY when the user can reach MORE THAN
 * one tab. With a single accessible tab there's nothing to switch to, so the
 * bar is hidden and that tab's content shows on its own; 2+ tabs show the bar.
 * Pins that rule — flipping the guard back to `> 0` fails the first case.
 */
const { permsRef } = vi.hoisted(() => ({
  permsRef: { current: { list: [] as string[], isSuperAdmin: false } },
}));
vi.mock('@/lib/permissions', () => ({ usePermissions: () => permsRef.current }));
vi.mock('@/components/management-dashboard/sections/overview', () => ({
  OverviewSection: () => <div data-testid="overview-content" />,
}));
vi.mock('@/components/management-dashboard/sections/practitioners', () => ({ PractitionersSection: () => <div /> }));
vi.mock('@/components/management-dashboard/sections/marketing', () => ({ MarketingSection: () => <div /> }));
vi.mock('@/components/management-dashboard/sections/fdm', () => ({
  FdmSection: () => <div data-testid="fdm-content" />,
}));
vi.mock('@/components/management-dashboard/sections/fdm-branch-picker', () => ({
  FdmBranchPicker: () => <div />,
}));
vi.mock('@/components/management-dashboard/top-bar', () => ({ ManagementTopBar: () => <div /> }));
vi.mock('@/lib/cashflow-api', () => ({ fetchFdmBranches: () => Promise.resolve([]) }));

import DashboardPage from './dashboard';

function renderDash() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/dashboard']}>
        <DashboardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  permsRef.current = { list: [], isSuperAdmin: false };
});

describe('DashboardPage tab visibility', () => {
  it('hides the tab bar when the user can reach only ONE tab (content still renders)', () => {
    permsRef.current = { list: ['dashboard.overview.stats.view'], isSuperAdmin: false };
    renderDash();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByTestId('overview-content')).toBeInTheDocument();
  });

  it('shows the tab bar when the user can reach TWO OR MORE tabs', () => {
    permsRef.current = {
      list: ['dashboard.overview.stats.view', 'dashboard.fdm.today_activities.view'],
      isSuperAdmin: false,
    };
    renderDash();
    expect(screen.getByRole('tablist')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Overview' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'FDM' })).toBeInTheDocument();
  });
});
