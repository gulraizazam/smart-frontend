import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/**
 * Pins the menu-filter auto-expand behavior. Before the 2026-05-14 fix,
 * typing into the sidebar search left matching groups collapsed — users
 * saw only the parent label and had to click to reveal which child
 * matched. The fix forces groups open while a search is active so the
 * matching sub-menu items are immediately visible.
 */

vi.mock('@/lib/auth', () => ({
  useAuth: () => ({
    user: { name: 'Test', role: 'Admin' },
    isAuthenticated: true,
  }),
}));

vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({
    has: () => true,
    hasAny: () => true,
    list: [],
  }),
}));

vi.mock('@/lib/page-frecency', () => ({
  recordVisit: vi.fn(),
}));

import { Sidebar } from './sidebar';

function wrap(children: React.ReactNode) {
  // QueryClientProvider: the WhatsApp nav badge (2026-06-10) polls the
  // unread count via React Query, same as the app shell provides.
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/dashboard']}>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Sidebar — menu filter', () => {
  it('auto-expands matching groups (aria-expanded flips true) so submenu items show', async () => {
    const user = userEvent.setup();
    render(
      wrap(
        <Sidebar
          collapsed={false}
          onCollapsedChange={() => {}}
          mobileOpen
          onMobileClose={() => {}}
        />,
      ),
    );

    const search = await screen.findByPlaceholderText(/Filter menu/i);

    // "Finance" group is the parent of the "Invoices" submenu. Its
    // toggle button starts with aria-expanded="false" (collapsed)
    // since /dashboard isn't a Finance route.
    const financeToggle = screen.getByRole('button', { name: /^Finance$/i });
    expect(financeToggle).toHaveAttribute('aria-expanded', 'false');

    await user.type(search, 'invoices');

    // After filtering, the Finance group auto-expands so the matching
    // "Invoices" child is revealed without a click. aria-expanded
    // flipping is the semantic signal; the accordion class flip is
    // what makes the children actually visible.
    expect(financeToggle).toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findByRole('link', { name: /^Invoices$/i })).toBeInTheDocument();
  });
});
