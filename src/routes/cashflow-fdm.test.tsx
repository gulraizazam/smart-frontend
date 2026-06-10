import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import CashFlowFdmPage from './cashflow-fdm';

/**
 * Pins the page header label "Front Desk Cash" (renamed from the jargon
 * "FDM View" in the 2026-06-10 menu naming clean-up) so the page heading
 * stays in sync with the sidebar item of the same name — sidebar side is
 * pinned in sidebar-data.test.ts. The panel itself (data fetching, branch
 * scoping) belongs to FdmCashPanel and is mocked out here.
 */
vi.mock('@/components/management-dashboard/panels/fdm-cash-panel', () => ({
  FdmCashPanel: () => <div data-testid="fdm-cash-panel" />,
}));

describe('CashFlowFdmPage', () => {
  it('renders the "Front Desk Cash" heading above the cash panel', () => {
    render(<CashFlowFdmPage />);
    expect(screen.getByRole('heading', { name: 'Front Desk Cash' })).toBeInTheDocument();
    expect(screen.getByTestId('fdm-cash-panel')).toBeInTheDocument();
  });
});
