import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Pins the Option A locked-state UX for the consultation status dialog:
 *
 *   - target.has_paid_invoice → backend would 422 every change; the
 *     dialog must replace its dropdowns with a read-only locked badge,
 *     drop the Update button, and relabel Cancel → Close.
 *   - current status carries `is_arrived | is_converted | is_unscheduled`
 *     → same lock UX. Pre-fix the dialog let the user pick anything and
 *     the toast surfaced the backend's generic message.
 *   - Otherwise (manual current status, no paid invoice) the editable
 *     dropdowns + Update button render unchanged.
 */

vi.mock('@/lib/consultations-api', () => ({
  consultationsApi: {
    updateStatus: vi.fn(),
  },
}));

vi.mock('@/lib/lookups', () => ({
  useAppointmentStatusTree: vi.fn(),
  useAllAppointmentStatuses: vi.fn(),
  useCancellationReasons: vi.fn(() => ({ data: [], isLoading: false })),
  loadChildStatuses: vi.fn(),
  normaliseStatusDropdown: (data: unknown) => (Array.isArray(data) ? data : []),
}));

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { ConsultationStatusDialog } from './consultation-status-dialog';
import {
  useAppointmentStatusTree,
  useAllAppointmentStatuses,
  useCancellationReasons,
  loadChildStatuses,
} from '@/lib/lookups';

const OPEN = { id: 1, name: 'Open' };
const ARRIVED = { id: 2, name: 'Arrived', is_arrived: true };
const CANCELLED = { id: 5, name: 'Cancelled', is_cancelled: true };
const REASONS = [
  { id: 7, name: 'Patient request' },
  { id: 8, name: 'Doctor unavailable' },
];

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

function setTreeWithStatus(status: { id: number; name: string }) {
  (useAppointmentStatusTree as ReturnType<typeof vi.fn>).mockReturnValue({
    data: {
      appointment: { appointment_status: status },
      appointment_statuses: [],
      base_appointment_statuses: [OPEN, ARRIVED],
      base_appointments: {},
      appointment_status_not_show: [],
    },
    isLoading: false,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  setTreeWithStatus(OPEN);
  (useAllAppointmentStatuses as ReturnType<typeof vi.fn>).mockReturnValue({
    data: [OPEN, ARRIVED],
  });
  (loadChildStatuses as ReturnType<typeof vi.fn>).mockResolvedValue([]);
});

describe('ConsultationStatusDialog — Option A lock', () => {
  it('locks the dialog when the consultation has a paid invoice', () => {
    const target = {
      id: 100,
      has_paid_invoice: true,
      patient: { id: 1, name: 'Foo Bar' },
    } as never;

    render(wrap(<ConsultationStatusDialog target={target} onOpenChange={() => {}} />));

    // Lock chrome rendered with the paid-invoice copy.
    expect(screen.getByText(/Locked — the invoice is paid/i)).toBeInTheDocument();
    // The form's labelled `<select id="status-base">` is gone (label
    // is what `getByLabelText` follows). The locked state doesn't render
    // a labelled form field — only a static "Current status" header.
    expect(screen.queryByRole('radiogroup', { name: 'Status' })).not.toBeInTheDocument();
    // Update button is hidden.
    expect(screen.queryByRole('button', { name: /^Update$/ })).not.toBeInTheDocument();
  });

  it('locks the dialog when target.appointment_status.is_arrived is set', () => {
    // Flag is read off the row data (ConsultancyResource emits it
    // there). Putting it on tree.data isn't enough any more — the
    // dialog reads target.appointment_status directly so the lock
    // works even when /api/appointment_statuses/dropdown is gated.
    setTreeWithStatus(ARRIVED);
    const target = {
      id: 100,
      has_paid_invoice: false,
      appointment_status: { id: 2, name: 'Arrived', is_arrived: true },
      patient: { id: 1, name: 'Foo Bar' },
    } as never;

    render(wrap(<ConsultationStatusDialog target={target} onOpenChange={() => {}} />));

    expect(
      screen.getByText(/Locked — the consultation is at Arrived/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Status' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Update$/ })).not.toBeInTheDocument();
  });

  it('locks the dialog from row flags even when the secondary statuses query is empty (permission-gated 403)', () => {
    // Real-world scenario: operator without `appointment_statuses_manage`.
    // useAllAppointmentStatuses returns no data; the lock must still
    // engage from the row-attached flags alone.
    (useAllAppointmentStatuses as ReturnType<typeof vi.fn>).mockReturnValue({
      data: undefined,
    });
    const target = {
      id: 100,
      has_paid_invoice: false,
      appointment_status: { id: 2, name: 'Arrived', is_arrived: true },
      patient: { id: 1, name: 'Foo Bar' },
    } as never;

    render(wrap(<ConsultationStatusDialog target={target} onOpenChange={() => {}} />));

    expect(
      screen.getByText(/Locked — the consultation is at Arrived/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Update$/ })).not.toBeInTheDocument();
  });

  it('pre-fills the saved cancellation reason and comment when reopened on a cancelled consultation', async () => {
    const cancelledWithComment = { ...CANCELLED, is_comment: true };
    (useAppointmentStatusTree as ReturnType<typeof vi.fn>).mockReturnValue({
      data: {
        appointment: {
          appointment_status: cancelledWithComment,
          cancellation_reason_id: 7,
          reason: 'Patient moved abroad',
        },
        appointment_statuses: [],
        base_appointment_statuses: [OPEN, CANCELLED],
        base_appointments: { '5': { id: 5, parent_id: null } },
        appointment_status_not_show: [],
      },
      isLoading: false,
    });
    (useAllAppointmentStatuses as ReturnType<typeof vi.fn>).mockReturnValue({
      data: [OPEN, ARRIVED, CANCELLED],
    });
    (useCancellationReasons as ReturnType<typeof vi.fn>).mockReturnValue({
      data: REASONS,
      isLoading: false,
    });

    const target = {
      id: 100,
      has_paid_invoice: false,
      appointment_status: { id: 5, name: 'Cancelled', is_cancelled: true, is_comment: true },
      patient: { id: 1, name: 'Foo Bar' },
    } as never;

    render(wrap(<ConsultationStatusDialog target={target} onOpenChange={() => {}} />));

    const select = (await screen.findByLabelText(/Cancellation reason/i)) as HTMLSelectElement;
    expect(select.value).toBe('7');
    const comment = (await screen.findByLabelText(/Comment/i)) as HTMLTextAreaElement;
    expect(comment.value).toBe('Patient moved abroad');
  });

  it('renders the editable dropdown when status is manual and no paid invoice', () => {
    const target = {
      id: 100,
      has_paid_invoice: false,
      patient: { id: 1, name: 'Foo Bar' },
    } as never;

    render(wrap(<ConsultationStatusDialog target={target} onOpenChange={() => {}} />));

    // Labelled form control present (the Select renders a hidden native
    // <select id="status-base"> tied to <Label htmlFor="status-base">).
    expect(screen.getByRole('radiogroup', { name: 'Status' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Update$/ })).toBeInTheDocument();
    expect(screen.queryByText(/^Locked —/)).not.toBeInTheDocument();
  });
});
