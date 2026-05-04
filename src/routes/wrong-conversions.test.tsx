import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Page-level regression suite for the wrong-conversions safety net.
 *
 * Pins the contract that finance relies on:
 *
 *   1. Loaded list renders one row per "invalid" appointment with the
 *      summary badges showing total / valid / invalid counts.
 *   2. Single-row Reset funnels through the confirm dialog and only
 *      fires the API call after explicit confirmation (never on the
 *      first click — guards against fat-finger reverts).
 *   3. Bulk "Reset all N" sends the full id list, not a slice / not
 *      empty (regression bait — the legacy Blade form silently
 *      submitted an empty array when no checkbox was visible).
 *   4. After a successful reset the page invalidates the query so the
 *      list reloads and the row disappears (no stale "ghost" row that
 *      operators have to reset twice).
 *   5. Changing the date triggers a refetch with the new date — without
 *      this, the date input is decorative and finance picks the wrong
 *      day's batch.
 *
 * The whole `wrong-conversions-api` module is mocked so the test stays
 * a pure unit and never touches `fetch`. `permissions` is mocked to
 * sidestep the real `AuthProvider` requirement (the page only needs
 * `has('contact')` for the phone-mask gate).
 */

vi.mock('@/lib/wrong-conversions-api', () => ({
  fetchWrongConversions: vi.fn(),
  resetWrongConversion: vi.fn(),
  resetWrongConversions: vi.fn(),
}));

vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({
    has: (gate: string) => gate === 'contact',
    hasAny: () => true,
    list: ['contact'],
  }),
}));

vi.mock('@/lib/toast', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

import {
  fetchWrongConversions,
  resetWrongConversion,
  resetWrongConversions,
  type WrongConversionsResponse,
} from '@/lib/wrong-conversions-api';
import WrongConversionsPage from './wrong-conversions';

const fetchMock = fetchWrongConversions as unknown as ReturnType<typeof vi.fn>;
const resetOneMock = resetWrongConversion as unknown as ReturnType<typeof vi.fn>;
const resetAllMock = resetWrongConversions as unknown as ReturnType<typeof vi.fn>;

function makeResponse(overrides: Partial<WrongConversionsResponse> = {}): WrongConversionsResponse {
  return {
    date: '2026-05-02',
    total_converted: 5,
    valid_count: 3,
    invalid_count: 2,
    arrived_status_id: 2,
    appointments: [
      {
        id: 101,
        patient: { id: 1, name: 'Alice Khan', phone: '0300-1234567' },
        service: { id: 10, name: 'Aqualyx Double Chin' },
        location: { id: 1, name: 'Lahore Centre' },
        doctor: { id: 5, name: 'Dr. Ahmed' },
        scheduled_date: '2026-05-02',
        converted_at: '2026-05-02T10:30:00Z',
      },
      {
        id: 102,
        patient: { id: 2, name: 'Bilal Riaz', phone: '0301-9876543' },
        service: { id: 11, name: 'Hydrafacial' },
        location: { id: 2, name: 'Karachi Centre' },
        doctor: { id: 6, name: 'Dr. Saima' },
        scheduled_date: '2026-05-02',
        converted_at: '2026-05-02T14:15:00Z',
      },
    ],
    ...overrides,
  };
}

function renderPage() {
  // A fresh QueryClient per test prevents cache bleed between cases.
  // `retry: false` so a rejected mock surfaces as the rendered error
  // state on the first try instead of after exponential backoff.
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(<WrongConversionsPage />, { wrapper: Wrapper });
}

describe('WrongConversionsPage', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    resetOneMock.mockReset();
    resetAllMock.mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('renders one row per invalid appointment with summary counts', async () => {
    fetchMock.mockResolvedValue(makeResponse());
    renderPage();

    await waitFor(() => expect(screen.getByText('Alice Khan')).toBeInTheDocument());
    expect(screen.getByText('Bilal Riaz')).toBeInTheDocument();

    // Summary badges. Pinning the literal strings — finance reads
    // these to gauge the cleanup workload at a glance.
    expect(screen.getByText('Total Converted: 5')).toBeInTheDocument();
    expect(screen.getByText('Valid: 3')).toBeInTheDocument();
    expect(screen.getByText('Invalid: 2')).toBeInTheDocument();
  });

  it('shows the empty state when no invalid appointments are returned', async () => {
    fetchMock.mockResolvedValue(makeResponse({ appointments: [], invalid_count: 0 }));
    renderPage();

    await waitFor(() => {
      expect(
        screen.getByText(/No wrong conversions on this date/i),
      ).toBeInTheDocument();
    });
    // "Reset all" must be disabled when the list is empty — clicking
    // it would POST `{ ids: [] }` and the backend would 422.
    const resetAllBtn = screen.getByRole('button', { name: /Reset all/i });
    expect(resetAllBtn).toBeDisabled();
  });

  it('requires confirmation before firing a single-row reset, then invalidates the list', async () => {
    fetchMock.mockResolvedValueOnce(makeResponse());
    resetOneMock.mockResolvedValue({ appointment_id: 101 });
    // Second fetch (after the invalidate) returns a list with row 101 gone.
    fetchMock.mockResolvedValueOnce(
      makeResponse({
        invalid_count: 1,
        appointments: [
          {
            id: 102,
            patient: { id: 2, name: 'Bilal Riaz', phone: '0301-9876543' },
            service: { id: 11, name: 'Hydrafacial' },
            location: { id: 2, name: 'Karachi Centre' },
            doctor: { id: 6, name: 'Dr. Saima' },
            scheduled_date: '2026-05-02',
            converted_at: '2026-05-02T14:15:00Z',
          },
        ],
      }),
    );

    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(screen.getByText('Alice Khan')).toBeInTheDocument());

    // Find Alice's row and click its Reset button.
    const aliceRow = screen.getByText('Alice Khan').closest('tr')!;
    await user.click(within(aliceRow).getByRole('button', { name: /Reset/i }));

    // The API must NOT have been called yet — only after confirm.
    expect(resetOneMock).not.toHaveBeenCalled();

    // Confirm dialog open with the appointment id.
    expect(await screen.findByText(/Reset appointment #101/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Confirm reset/i }));

    await waitFor(() => expect(resetOneMock).toHaveBeenCalledWith(101));

    // Post-reset: the list reloads (invalidate) and Alice is gone.
    await waitFor(() => expect(screen.queryByText('Alice Khan')).not.toBeInTheDocument());
    expect(screen.getByText('Bilal Riaz')).toBeInTheDocument();
  });

  it('bulk "Reset all" sends every loaded row id, not a slice', async () => {
    fetchMock.mockResolvedValue(makeResponse());
    resetAllMock.mockResolvedValue({ reset_ids: [101, 102] });

    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(screen.getByText('Alice Khan')).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: /Reset all/i }));
    expect(resetAllMock).not.toHaveBeenCalled(); // confirm gate

    expect(await screen.findByText(/Reset 2 appointments\?/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Confirm reset/i }));

    await waitFor(() => expect(resetAllMock).toHaveBeenCalledTimes(1));
    expect(resetAllMock).toHaveBeenCalledWith([101, 102]);
  });

  it('changing the date refetches with the new date param', async () => {
    fetchMock.mockResolvedValue(makeResponse());
    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    // Native <input type="date"> — fireEvent-style `clear+type` is
    // flaky here, so use `userEvent.clear` + `type` against the input.
    const dateInput = screen.getByLabelText(/Converted on/i);
    await user.clear(dateInput);
    await user.type(dateInput, '2026-04-15');

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('2026-04-15', expect.anything());
    });
  });

  it('renders a masked phone when the contact permission is missing', async () => {
    // Override the permission mock just for this test by re-mocking.
    vi.doMock('@/lib/permissions', () => ({
      usePermissions: () => ({
        has: () => false,
        hasAny: () => false,
        list: [],
      }),
    }));
    // Reset the module registry so the page picks up the new mock.
    vi.resetModules();
    const { default: ReimportedPage } = await import('./wrong-conversions');

    fetchMock.mockResolvedValue(makeResponse());

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <ReimportedPage />
      </QueryClientProvider>,
    );

    await waitFor(() => expect(screen.getByText('Alice Khan')).toBeInTheDocument());
    // The mask is "•••••••••••" (11 bullets). Both rows should show it.
    expect(screen.getAllByText('•••••••••••').length).toBeGreaterThanOrEqual(2);
    // The real phone numbers must NOT be visible.
    expect(screen.queryByText('0300-1234567')).not.toBeInTheDocument();
  });

  it('surfaces an error box when the fetch fails', async () => {
    fetchMock.mockRejectedValue(new Error('network down'));
    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/Couldn.t load wrong conversions/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/network down/i)).toBeInTheDocument();
  });
});
