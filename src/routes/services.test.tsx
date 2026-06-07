import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Pins a deliberate product rule: the Services list must NOT offer
 * bulk-delete — no select-all checkbox and no "Delete selected" action —
 * even for a user who holds the `delete` permission. (Per-row delete/edit
 * stay.) Guards against the row-selection UI being re-introduced.
 */

const apiPostMock = vi.fn();

vi.mock('@/lib/api', () => ({
  api: {
    get: vi.fn(() => Promise.resolve({})),
    post: (url: string, body: unknown, opts: unknown) => apiPostMock(url, body, opts),
    delete: vi.fn(() => Promise.resolve({})),
    put: vi.fn(() => Promise.resolve({})),
  },
  ApiError: class ApiError extends Error {},
}));

vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({ has: () => true, hasAny: () => true, list: [] }),
}));

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

// Dialogs render nothing when closed — stub them so they don't fetch.
vi.mock('@/components/services/service-form-dialog', () => ({ ServiceFormDialog: () => null }));
vi.mock('@/components/services/service-sort-dialog', () => ({ ServiceSortDialog: () => null }));
vi.mock('@/components/services/service-instructions-dialog', () => ({ ServiceInstructionsDialog: () => null }));

import ServicesPage from './services';

const DATATABLE = {
  data: [
    { id: 1, name: 'CoolGlide - Face', is_parent: false, active: 1, duration: '00:15', price: 1500, color: '#e11', slug: 'cg-face', parent_id: null, sort_no: 1 },
    { id: 2, name: 'Laser Hair Removal', is_parent: true, active: 1, duration: null, price: 0, color: '#222', slug: 'lhr', parent_id: null, sort_no: 0 },
  ],
  // delete granted on purpose — proves there's STILL no bulk-delete UI.
  permissions: { delete: true, edit: true, create: true, export: true, sort: true, duplicate: true, active: true, inactive: true, detail: true },
  meta: { total: 2, current_page: 1, last_page: 1, per_page: 25 },
};

function wrap(children: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

afterEach(() => apiPostMock.mockReset());

describe('ServicesPage — no bulk delete', () => {
  it('shows no select-all checkbox and no "Delete selected", even with delete permission', async () => {
    apiPostMock.mockImplementation((url: string) =>
      url.includes('/api/services/datatable')
        ? Promise.resolve(DATATABLE)
        : Promise.reject(new Error(`unexpected post ${url}`)),
    );

    render(wrap(<ServicesPage />));

    // Rendered in both the desktop table and the mobile card list (jsdom
    // doesn't apply the responsive hidden classes), so match all.
    expect((await screen.findAllByText('CoolGlide - Face')).length).toBeGreaterThan(0);

    expect(screen.queryByLabelText(/select all/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/delete selected/i)).not.toBeInTheDocument();
    // The legacy bulk-delete posted a comma-separated id list under query.search.delete.
    expect(apiPostMock).not.toHaveBeenCalledWith(
      expect.stringContaining('/api/services/datatable'),
      expect.objectContaining({ query: expect.objectContaining({ search: expect.objectContaining({ delete: expect.anything() }) }) }),
      expect.anything(),
    );
  });
});
