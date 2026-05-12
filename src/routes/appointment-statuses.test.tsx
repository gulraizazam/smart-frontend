import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Pins the optimistic-toggle contract on /settings/appointment-statuses.
 *
 * Flow: click row pill → StatusConfirmDialog opens → click Deactivate
 * (in dialog) → onMutate flips the cached row optimistically, before
 * the PATCH resolves. Pre-fix the row stayed stale until invalidate
 * refetched — which felt sluggish over real network latency.
 *
 * The test stages the PATCH to never resolve and asserts the row's
 * pill text changes anyway (driven by onMutate's cache write).
 */

const apiGetMock = vi.fn();
const apiPatchMock = vi.fn();
const apiPostMock = vi.fn();
const apiDeleteMock = vi.fn();
const apiPutMock = vi.fn();

vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string) => apiGetMock(url),
    patch: (url: string, body: unknown) => apiPatchMock(url, body),
    post: (url: string, body: unknown) => apiPostMock(url, body),
    delete: (url: string) => apiDeleteMock(url),
    put: (url: string, body: unknown) => apiPutMock(url, body),
  },
  ApiError: class ApiError extends Error {
    fieldErrors: Record<string, string[]> = {};
    status = 422;
  },
}));

vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({
    has: () => true,
    hasAny: () => true,
    list: ['appointment_statuses_manage'],
  }),
}));

vi.mock('@/components/appointment-statuses/appointment-status-form-dialog', () => ({
  AppointmentStatusFormDialog: ({ open }: { open: boolean }) =>
    open ? <div data-testid="form-dialog" /> : null,
}));

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import AppointmentStatusesPage from './appointment-statuses';

function wrap(children: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

function indexResponse(rows: Array<{ id: number; name: string; active: boolean }>) {
  return {
    items: rows.map((r) => ({
      id: r.id,
      name: r.name,
      parent_id: null,
      parent_name: null,
      is_default: false,
      is_arrived: false,
      is_converted: false,
      is_cancelled: false,
      is_unscheduled: false,
      is_comment: false,
      allow_message: false,
      sort_no: r.id,
      active: r.active,
    })),
    meta: { current_page: 1, last_page: 1, per_page: 25, total: rows.length },
  };
}

beforeEach(() => {
  apiGetMock.mockReset();
  apiPatchMock.mockReset();
  apiPostMock.mockReset();
  apiDeleteMock.mockReset();
  apiPutMock.mockReset();
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('AppointmentStatusesPage — optimistic toggle', () => {
  it('flips the row pill before the PATCH resolves', async () => {
    apiGetMock.mockImplementation((url: string) => {
      if (url.startsWith('/api/appointment_statuses/parents')) {
        return Promise.resolve([]);
      }
      if (url.startsWith('/api/appointment_statuses')) {
        return Promise.resolve(indexResponse([{ id: 1, name: 'Booked', active: true }]));
      }
      return Promise.reject(new Error(`Unexpected api.get: ${url}`));
    });
    // PATCH never resolves — the optimistic write is what flips the UI.
    apiPatchMock.mockReturnValue(new Promise(() => {}));

    // Radix Dialog sets pointer-events:none on body, which user-event v14
    // treats as a blocker for clicks inside the dialog. Disable the check.
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    render(wrap(<AppointmentStatusesPage />));

    await waitFor(() => expect(screen.getByText('Booked')).toBeInTheDocument());

    // Sanity: row pill says "Active" before the click.
    expect(screen.getByText('Active')).toBeInTheDocument();

    // Clicking the pill opens a confirmation dialog; the mutation
    // only fires from the dialog's confirm action.
    const pill = screen.getByRole('button', { name: 'Active' });
    await user.click(pill);

    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Deactivate' }));

    // The PATCH is in-flight (never resolves), but the row pill already
    // reads Inactive — driven by onMutate's optimistic cache write.
    await waitFor(() => {
      expect(screen.getByText('Inactive')).toBeInTheDocument();
    });
  });

  it('rolls back the pill if the PATCH rejects', async () => {
    apiGetMock.mockImplementation((url: string) => {
      if (url.startsWith('/api/appointment_statuses/parents')) {
        return Promise.resolve([]);
      }
      if (url.startsWith('/api/appointment_statuses')) {
        return Promise.resolve(indexResponse([{ id: 1, name: 'Booked', active: true }]));
      }
      return Promise.reject(new Error(`Unexpected api.get: ${url}`));
    });
    // Defer the rejection so we can assert the optimistic flip first,
    // then trigger onError and assert the rollback.
    let rejectPatch: (err: Error) => void = () => {};
    apiPatchMock.mockReturnValue(
      new Promise((_, reject) => {
        rejectPatch = reject;
      }),
    );

    // Radix Dialog sets pointer-events:none on body, which user-event v14
    // treats as a blocker for clicks inside the dialog. Disable the check.
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    render(wrap(<AppointmentStatusesPage />));

    await waitFor(() => expect(screen.getByText('Booked')).toBeInTheDocument());

    const pill = screen.getByRole('button', { name: 'Active' });
    await user.click(pill);

    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Deactivate' }));

    // Optimistic flip lands first while the PATCH is still pending.
    await waitFor(() => {
      expect(screen.getByText('Inactive')).toBeInTheDocument();
    });

    // Trigger the rejection — onError restores the snapshot.
    rejectPatch(new Error('Could not update status'));

    await waitFor(() => {
      expect(screen.getByText('Active')).toBeInTheDocument();
    });
  });
});
