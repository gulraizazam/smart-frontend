import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/**
 * The flat-sectioned sidebar (2026-08-10 reskin) always renders every leaf
 * of every permitted section — no accordion collapse, no click-to-expand.
 * We assert here that a representative sample of section headers and leaves
 * are visible to an admin (has: () => true), so a regression that hides
 * items behind an accordion again would fail immediately.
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
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/']}>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Sidebar — flat sectioned tree', () => {
  it('renders every permitted section header as always-visible (no accordion)', () => {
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

    // Section labels — small uppercase text. Grep the rendered DOM for the
    // labels of a representative slice of sections.
    for (const label of ['Main', 'Catalog', 'Finance', 'Cash Flow', 'Reports']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it('renders every leaf as a link WITHOUT requiring a click to expand', () => {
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

    // Sanity: a handful of items from different sections are all present
    // immediately, proving nothing is hidden behind an accordion.
    // 'Products' removed 2026-08-10 — Inventory section is hidden.
    for (const label of ['Dashboard', 'Patients', 'Invoices', 'Refunds']) {
      expect(screen.getByRole('link', { name: new RegExp(`^${label}$`) })).toBeInTheDocument();
    }
  });

  it('marks the current route with an active pill class', () => {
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

    // Router entry is '/', so the Dashboard link is the active one.
    const dashboard = screen.getByRole('link', { name: /^Dashboard$/ });
    // The active class carries `bg-accent-cyan` — the indigo pill fill.
    expect(dashboard.className).toContain('bg-accent-cyan');
  });
});
