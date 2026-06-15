import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Mirror of consultation-status-dialog.test.tsx. The treatment dialog
 * shares the locked-state pattern; only the helper text differs.
 */

vi.mock('@/lib/treatments-api', () => ({
  treatmentsApi: {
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

import { TreatmentStatusDialog } from './treatment-status-dialog';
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

describe('TreatmentStatusDialog — Option A lock', () => {
  it('locks the dialog when the treatment has a paid invoice', () => {
    const target = {
      id: 100,
      has_paid_invoice: true,
      patient: { id: 1, name: 'Foo Bar' },
    } as never;

    render(wrap(<TreatmentStatusDialog target={target} onOpenChange={() => {}} />));

    expect(screen.getByText(/Locked — the invoice is paid/i)).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Status' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Update$/ })).not.toBeInTheDocument();
  });

  it('locks the dialog when target.appointment_status.is_arrived is set', () => {
    setTreeWithStatus(ARRIVED);
    const target = {
      id: 100,
      has_paid_invoice: false,
      appointment_status: { id: 2, name: 'Arrived', is_arrived: true },
      patient: { id: 1, name: 'Foo Bar' },
    } as never;

    render(wrap(<TreatmentStatusDialog target={target} onOpenChange={() => {}} />));

    expect(
      screen.getByText(/Locked — the treatment is at Arrived/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Status' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Update$/ })).not.toBeInTheDocument();
  });

  it('locks from row flags even when secondary statuses query 403s', () => {
    (useAllAppointmentStatuses as ReturnType<typeof vi.fn>).mockReturnValue({
      data: undefined,
    });
    const target = {
      id: 100,
      has_paid_invoice: false,
      appointment_status: { id: 2, name: 'Arrived', is_arrived: true },
      patient: { id: 1, name: 'Foo Bar' },
    } as never;

    render(wrap(<TreatmentStatusDialog target={target} onOpenChange={() => {}} />));

    expect(
      screen.getByText(/Locked — the treatment is at Arrived/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Update$/ })).not.toBeInTheDocument();
  });

  it('pre-fills the saved cancellation reason and comment when reopened on a cancelled treatment', async () => {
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

    render(wrap(<TreatmentStatusDialog target={target} onOpenChange={() => {}} />));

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

    render(wrap(<TreatmentStatusDialog target={target} onOpenChange={() => {}} />));

    expect(screen.getByRole('radiogroup', { name: 'Status' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Update$/ })).toBeInTheDocument();
    expect(screen.queryByText(/^Locked —/)).not.toBeInTheDocument();
  });
});
