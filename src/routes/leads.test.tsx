import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Lead-list row "change status" action. Pins two contracts raised by the
 * CSR report that booked/converted leads were still editable from the row
 * action while the detail drawer locked them:
 *
 *   1. The row action mirrors the detail-drawer lock. A lead already on a
 *      system-managed status (booked / arrived / converted) renders a
 *      DISABLED "Status locked" button instead of the change dropdown —
 *      same policy the drawer applies via `deriveLeadLockState`.
 *
 *   2. When the lock can't engage and the change reaches the backend, the
 *      422 rejection is SURFACED via toast. Datatable rows carry only the
 *      status NAME, resolved against the async statuses payload; if that
 *      hasn't loaded (or the lead is stale vs. the server), the change
 *      hits the API and the backend rejects locked leads with
 *      "Cannot change status. Lead is already marked as Converted."
 *      Pre-fix the mutation swallowed that and the row looked changed.
 */

// Radix DropdownMenu drives pointer-capture APIs jsdom doesn't implement.
beforeEach(() => {
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});

const apiGetMock = vi.fn();
const apiPostMock = vi.fn();
const apiPutMock = vi.fn();

vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string, opts?: unknown) => apiGetMock(url, opts),
    post: (url: string, body: unknown) => apiPostMock(url, body),
    put: (url: string, body: unknown) => apiPutMock(url, body),
  },
  // Inline class — the factory is hoisted above the module body, so it
  // can't close over an outer declaration. The route's onError checks
  // `instanceof ApiError`, so the rejection must be an instance of THIS
  // class (component + test share it via the mocked module).
  ApiError: class ApiError extends Error {
    status = 422;
  },
  downloadBlob: vi.fn(),
}));

const toastErrorMock = vi.fn();
const toastSuccessMock = vi.fn();
vi.mock('@/lib/toast', () => ({
  toast: {
    success: (m: string) => toastSuccessMock(m),
    error: (m: string) => toastErrorMock(m),
    info: vi.fn(),
  },
}));

// Child dialogs own their own queries — stub to no-ops so this suite stays
// focused on the table row actions.
vi.mock('@/components/leads/lead-form-dialog', () => ({ LeadFormDialog: () => null }));
vi.mock('@/components/leads/lead-import-dialog', () => ({ LeadImportDialog: () => null }));

import LeadsPage from './leads';
import { ApiError } from '@/lib/api';

// Mirrors the `/api/leads/lead_statuses` raw array — two editable statuses
// plus the flagged, system-managed ones the lock keys off.
const STATUSES = [
  { value: 1, text: 'Open' },
  { value: 2, text: 'Contacted' },
  { value: 3, text: 'Converted', is_converted: 1 },
  { value: 4, text: 'Arrived', is_arrived: 1 },
  { value: 5, text: 'Booked', is_booked: 1 },
];

function datatable(
  rows: Array<{ id: number; name: string; lead_status_id: string; phone?: string }>,
) {
  return {
    data: rows.map((r) => ({ ...r, active: 1 })),
    permissions: { update_status: true, edit: true, delete: true },
    meta: { field: 'created_at', page: 1, pages: 1, perpage: 25, total: rows.length, sort: 'desc' },
  };
}

function wrap(children: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  apiGetMock.mockReset();
  apiPostMock.mockReset();
  apiPutMock.mockReset();
  toastErrorMock.mockReset();
  toastSuccessMock.mockReset();
  apiGetMock.mockResolvedValue(STATUSES);
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('LeadsPage — row status action lock', () => {
  it('locks the row action for a converted lead and leaves an open lead editable', async () => {
    apiPostMock.mockResolvedValue(
      datatable([
        { id: 100, name: 'Alice Open', lead_status_id: 'Open' },
        { id: 200, name: 'Bob Converted', lead_status_id: 'Converted' },
      ]),
    );

    const user = userEvent.setup({ pointerEventsCheck: 0 });
    render(wrap(<LeadsPage />));

    await waitFor(() => expect(screen.getAllByText('Alice Open').length).toBeGreaterThan(0));

    // Each row collapses its actions into a kebab; the status item inside
    // mirrors the drawer lock — a converted lead shows a disabled "Status
    // locked" item, an open lead shows the actionable "Change status" item.
    const kebabs = screen.getAllByRole('button', { name: 'Lead actions' });

    // Row 1 = Bob (Converted) → locked: a disabled "Status locked" item, no options.
    await user.click(kebabs[1]);
    expect(await screen.findByRole('menuitem', { name: 'Status locked' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Contacted' })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');

    // Row 0 = Alice (Open) → editable: status options are offered, no lock.
    await user.click(kebabs[0]);
    expect(await screen.findByRole('menuitem', { name: 'Contacted' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Status locked' })).not.toBeInTheDocument();
  });

  it('locks the row action for a booked lead', async () => {
    // The original CSR report: a booked lead was locked in the detail
    // drawer but still editable from the table row action. The lock keys
    // off the is_booked flag the `/api/leads/lead_statuses` payload now
    // carries.
    apiPostMock.mockResolvedValue(
      datatable([
        { id: 100, name: 'Alice Open', lead_status_id: 'Open' },
        { id: 300, name: 'Carol Booked', lead_status_id: 'Booked' },
      ]),
    );

    const user = userEvent.setup({ pointerEventsCheck: 0 });
    render(wrap(<LeadsPage />));

    await waitFor(() => expect(screen.getAllByText('Carol Booked').length).toBeGreaterThan(0));

    const kebabs = screen.getAllByRole('button', { name: 'Lead actions' });
    // Row 1 = Carol (Booked) → locked.
    await user.click(kebabs[1]);
    expect(await screen.findByRole('menuitem', { name: 'Status locked' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    // Row 0 = Alice (Open) → editable.
    await user.click(kebabs[0]);
    expect(await screen.findByRole('menuitem', { name: 'Contacted' })).toBeInTheDocument();
  });
});

describe('LeadsPage — row status change error surfacing', () => {
  it('shows the backend rejection message via toast when the change is refused', async () => {
    apiPostMock.mockResolvedValue(
      datatable([{ id: 100, name: 'Alice Open', lead_status_id: 'Open' }]),
    );
    // The lead reads as "Open" in the (stale) datatable but the backend
    // rejects it — the SPA must surface the reason, not swallow it.
    apiPutMock.mockRejectedValue(
      new ApiError('Cannot change status. Lead is already marked as Converted.', 422, {
        lead_status_parent_id: ['Cannot change status. Lead is already marked as Converted.'],
      }),
    );

    const user = userEvent.setup({ pointerEventsCheck: 0 });
    render(wrap(<LeadsPage />));

    await waitFor(() => expect(screen.getAllByText('Alice Open').length).toBeGreaterThan(0));

    await user.click(screen.getByRole('button', { name: 'Lead actions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Contacted' }));

    await waitFor(() =>
      expect(toastErrorMock).toHaveBeenCalledWith(
        'Cannot change status. Lead is already marked as Converted.',
      ),
    );
  });
});

describe('LeadsPage — phone copy-to-clipboard', () => {
  it('exposes a click-to-copy phone control that copies the raw number', async () => {
    apiPostMock.mockResolvedValue(
      datatable([{ id: 100, name: 'Alice Open', lead_status_id: 'Open', phone: '03001234567' }]),
    );

    // userEvent.setup() installs a working clipboard stub; read back from it.
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    render(wrap(<LeadsPage />));

    await waitFor(() => expect(screen.getAllByText('Alice Open').length).toBeGreaterThan(0));

    await user.click(screen.getByRole('button', { name: 'Copy phone number' }));

    // Copies the unformatted digits (copyValue), not the display string.
    await waitFor(async () => expect(await navigator.clipboard.readText()).toBe('03001234567'));
  });
});

describe('LeadsPage — status change toast (success)', () => {
  it('confirms a successful status change with a success toast', async () => {
    apiPostMock.mockResolvedValue(
      datatable([{ id: 100, name: 'Alice Open', lead_status_id: 'Open' }]),
    );
    apiPutMock.mockResolvedValue({ success: true });

    const user = userEvent.setup({ pointerEventsCheck: 0 });
    render(wrap(<LeadsPage />));

    await waitFor(() => expect(screen.getAllByText('Alice Open').length).toBeGreaterThan(0));

    await user.click(screen.getByRole('button', { name: 'Lead actions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Contacted' }));

    await waitFor(() => expect(toastSuccessMock).toHaveBeenCalledWith('Status updated.'));
    expect(toastErrorMock).not.toHaveBeenCalled();
  });
});
