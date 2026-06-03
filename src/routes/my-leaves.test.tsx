import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Smoke coverage for the self-service My Leaves page — the SPA twin of the
 * Blade profile → My Leaves. It must render the user's own leave history +
 * balances and expose an "Apply for Leave" flow, all without any HR
 * permission (the backend is ownership-scoped).
 */

vi.mock('@/lib/my-leaves-api', () => ({
  myLeavesApi: {
    list: vi.fn(),
    apply: vi.fn(),
    update: vi.fn(),
    cancel: vi.fn(),
  },
}));

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import MyLeavesPage, { computeRequiredDays } from './my-leaves';
import { myLeavesApi } from '@/lib/my-leaves-api';

const list = myLeavesApi.list as ReturnType<typeof vi.fn>;
const update = myLeavesApi.update as ReturnType<typeof vi.fn>;

const DATA = {
  fiscal_year: '2026',
  shift_hours: 8,
  leave_types: [
    { id: 1, name: 'Annual' },
    { id: 2, name: 'Sick' },
  ],
  balances: [{ leave_type_id: 1, allocated: 14, used: 4, remaining: 10, fiscal_year: '2026' }],
  applications: [
    {
      id: 99,
      leave_type: { id: 1, name: 'Annual' },
      duration_type: 'full',
      duration_label: 'Full Day',
      start_date: '2026-06-10T00:00:00+05:00',
      end_date: '2026-06-12T00:00:00+05:00',
      total_days: 3,
      custom_hours: null,
      total_hours: null,
      reason: 'Family trip',
      status: 'pending',
      status_label: 'Pending',
      review_notes: null,
      reviewed_at: null,
      created_at: '2026-06-01T00:00:00+05:00',
    },
  ],
};

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  vi.clearAllMocks();
  list.mockResolvedValue(DATA);
  update.mockResolvedValue({ ...DATA.applications[0] });
});

describe('MyLeavesPage', () => {
  it('renders the user’s own leave history and balances', async () => {
    render(wrap(<MyLeavesPage />));

    // The pending Annual application row.
    expect(await screen.findByText('Pending')).toBeInTheDocument();
    expect(screen.getByText('Full Day')).toBeInTheDocument();
    // Balance strip shows remaining (10) and allocated (14).
    expect(screen.getByText('10')).toBeInTheDocument();
    expect(screen.getByText(/14 left/)).toBeInTheDocument();
  });

  it('opens the Apply for Leave form', async () => {
    render(wrap(<MyLeavesPage />));

    // Wait for data so the Apply button is enabled (not in its loading state).
    await screen.findByText('Pending');
    fireEvent.click(screen.getByRole('button', { name: /Apply for Leave/i }));

    expect(
      await screen.findByRole('button', { name: /Submit application/i }),
    ).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/describe the reason/i)).toBeInTheDocument();
  });

  it('edits a pending application via a proper update request', async () => {
    render(wrap(<MyLeavesPage />));

    // A pending row exposes an Edit action.
    await screen.findByText('Pending');
    fireEvent.click(screen.getByRole('button', { name: /^Edit$/i }));

    // Dialog opens in edit mode, prefilled with the application's values.
    expect(await screen.findByText('Edit Leave Application')).toBeInTheDocument();
    const reason = screen.getByPlaceholderText(/describe the reason/i) as HTMLTextAreaElement;
    expect(reason.value).toBe('Family trip');

    // Saving sends a PUT (update), not a create.
    fireEvent.click(screen.getByRole('button', { name: /Save changes/i }));

    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update).toHaveBeenCalledWith(
      99,
      expect.objectContaining({ leave_type_id: 1, duration_type: 'full', reason: 'Family trip' }),
    );
  });
});

describe('computeRequiredDays — balance fractions (mirror the backend)', () => {
  it('maps each duration type to the right day fraction', () => {
    // Full single day = 1, half = 0.5, short = 0.25.
    expect(computeRequiredDays('full', '2026-06-10', '2026-06-10', undefined, 8)).toBe(1);
    expect(computeRequiredDays('half', '2026-06-10', '2026-06-10', undefined, 8)).toBe(0.5);
    expect(computeRequiredDays('short', '2026-06-10', '2026-06-10', undefined, 8)).toBe(0.25);
  });

  it('counts a full-day range as inclusive days', () => {
    expect(computeRequiredDays('full', '2026-06-10', '2026-06-12', undefined, 8)).toBe(3);
  });

  it('converts custom hours against the shift length', () => {
    expect(computeRequiredDays('custom', '2026-06-10', '2026-06-10', '2', 8)).toBe(0.25);
    expect(computeRequiredDays('custom', '2026-06-10', '2026-06-10', '4', 8)).toBe(0.5);
  });

  it('returns null when custom hours cannot be resolved (no shift length)', () => {
    expect(computeRequiredDays('custom', '2026-06-10', '2026-06-10', '2', null)).toBeNull();
  });
});
