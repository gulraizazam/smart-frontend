import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Lead Statuses page contracts pinned alongside the 2026-05-04 review:
 *
 *   1. Toolbar buttons gate on permissions.
 *      - Reorder hidden when perms.sort === false.
 *      - Add status hidden when perms.create === false.
 *      Pre-fix both buttons were always visible; operators without the
 *      gate clicked, hit the dialog's auth query, and watched it 401.
 *
 *   2. Toggle (Activate/Deactivate) is optimistic.
 *      The row flips its Active/Inactive badge BEFORE the network call
 *      resolves. Pre-fix the row stayed stale until invalidate refetched.
 *      We stage the network call to never resolve and assert the badge
 *      flips immediately after confirming.
 */

const apiPostMock = vi.fn();
const apiGetMock = vi.fn();
const apiDeleteMock = vi.fn();
const apiPutMock = vi.fn();

vi.mock('@/lib/api', () => ({
  api: {
    post: (url: string, body: unknown, opts?: unknown) => apiPostMock(url, body, opts),
    get: (url: string) => apiGetMock(url),
    delete: (url: string) => apiDeleteMock(url),
    put: (url: string, body: unknown) => apiPutMock(url, body),
  },
  ApiError: class ApiError extends Error {
    fieldErrors: Record<string, string[]> = {};
    status = 422;
  },
}));

// The dialog components own their own queries; stub them to no-ops so
// this suite stays focused on the toolbar + table chrome.
vi.mock('@/components/lead-statuses/lead-status-form-dialog', () => ({
  LeadStatusFormDialog: ({ open }: { open: boolean }) =>
    open ? <div data-testid="form-dialog" /> : null,
}));
vi.mock('@/components/lead-statuses/lead-statuses-sort-dialog', () => ({
  LeadStatusesSortDialog: ({ open }: { open: boolean }) =>
    open ? <div data-testid="sort-dialog" /> : null,
}));

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import LeadStatusesPage from './lead-statuses';

function wrap(children: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

type DatatablePerms = {
  create?: boolean;
  edit?: boolean;
  delete?: boolean;
  active?: boolean;
  inactive?: boolean;
  sort?: boolean;
};

function datatableResponse({
  rows,
  perms,
}: {
  rows: Array<{ id: number; name: string; active: boolean | number }>;
  perms: DatatablePerms;
}) {
  return {
    success: true,
    data: rows.map((r) => ({
      id: r.id,
      name: r.name,
      parent_id: '-',
      is_default: 'No',
      is_booked: 'No',
      is_arrived: 'No',
      is_converted: 'No',
      is_junk: 'No',
      is_comment: 'No',
      sort_no: r.id,
      active: r.active,
    })),
    permissions: perms,
    meta: { field: 'sort_no', page: 1, pages: 1, perpage: 25, total: rows.length, sort: 'asc' },
    filter_values: { parents: {}, status: { 1: 'Active', 0: 'Inactive' } },
    active_filters: {},
  };
}

beforeEach(() => {
  apiPostMock.mockReset();
  apiGetMock.mockReset();
  apiDeleteMock.mockReset();
  apiPutMock.mockReset();
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('LeadStatusesPage — toolbar permission gating', () => {
  it('hides Reorder and Add buttons when permissions are false', async () => {
    apiPostMock.mockResolvedValue(
      datatableResponse({
        rows: [{ id: 1, name: 'Open', active: 1 }],
        perms: { create: false, edit: true, delete: true, active: true, inactive: true, sort: false },
      }),
    );

    render(wrap(<LeadStatusesPage />));

    await waitFor(() => expect(screen.getAllByText('Open').length).toBeGreaterThan(0));

    expect(screen.queryByRole('button', { name: /Reorder/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add status|^Add$/i })).not.toBeInTheDocument();
  });

  it('renders Reorder and Add buttons when permissions are true', async () => {
    apiPostMock.mockResolvedValue(
      datatableResponse({
        rows: [{ id: 1, name: 'Open', active: 1 }],
        perms: { create: true, edit: true, delete: true, active: true, inactive: true, sort: true },
      }),
    );

    render(wrap(<LeadStatusesPage />));

    await waitFor(() => expect(screen.getAllByText('Open').length).toBeGreaterThan(0));

    expect(screen.getByRole('button', { name: /Reorder/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add status|^Add$/i })).toBeInTheDocument();
  });
});

describe('LeadStatusesPage — optimistic toggle', () => {
  it('flips the row badge before the toggle network call resolves', async () => {
    // First call (datatable load) resolves with one Active row. Subsequent
    // calls (toggle + invalidation refetch) are staged below per route.
    let datatableCall = 0;
    apiPostMock.mockImplementation((url: string) => {
      if (url === '/api/lead_statuses/datatable') {
        datatableCall += 1;
        return Promise.resolve(
          datatableResponse({
            rows: [{ id: 1, name: 'Open', active: datatableCall === 1 ? 1 : 0 }],
            perms: { create: true, edit: true, delete: true, active: true, inactive: true, sort: true },
          }),
        );
      }
      if (url === '/api/lead_statuses/status') {
        // Hold the toggle call open — never resolves during the
        // assertion window. The row must flip *anyway* via onMutate.
        return new Promise(() => {});
      }
      return Promise.reject(new Error(`Unexpected api.post: ${url}`));
    });

    const user = userEvent.setup();
    render(wrap(<LeadStatusesPage />));

    await waitFor(() => expect(screen.getAllByText('Open').length).toBeGreaterThan(0));

    // Sanity: row starts Active (badge appears in both desktop + mobile renders).
    expect(screen.getAllByText('Active').length).toBeGreaterThan(0);

    // Click the row's Deactivate icon (aria-label set by RowIconAction).
    // There are two — desktop + mobile. Click the first.
    const deactivateButtons = screen.getAllByRole('button', { name: /Deactivate/i });
    await user.click(deactivateButtons[0]);

    // Confirmation dialog opens with its own Deactivate primary button.
    const confirm = await screen.findByRole('button', { name: /^Deactivate$/ });
    await user.click(confirm);

    // Mutation is in flight (no resolve), but the row already shows
    // Inactive thanks to onMutate's optimistic write.
    await waitFor(() => {
      expect(screen.getAllByText('Inactive').length).toBeGreaterThan(0);
    });
  });
});
