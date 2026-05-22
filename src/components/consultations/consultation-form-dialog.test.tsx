import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Pins the per-field `consultations.edit.<field>.after_arrived` gates
 * on the consultation edit dialog.
 *
 *   - When the consultation is arrived/converted AND the user is
 *     missing the matching `.after_arrived` perm, the field is
 *     disabled and surfaces a "you don't have permission" hint.
 *   - With the matching perm, the field is editable even when arrived.
 *   - When the consultation is NOT arrived/converted, the field is
 *     always editable (the after-arrived perm doesn't apply yet).
 */

const showMock = vi.fn();

vi.mock('@/lib/consultations-api', () => ({
  consultationsApi: {
    show: (...a: unknown[]) => showMock(...a),
    create: vi.fn(),
    update: vi.fn(),
  },
}));

vi.mock('@/lib/lookups', () => ({
  useLocations: () => ({
    data: [{ id: 1, name: 'Centre One' }],
    isLoading: false,
  }),
  useDoctors: () => ({
    data: [{ id: 7, name: 'Dr. Test' }],
    isLoading: false,
  }),
  useServiceCategories: () => ({
    data: [{ id: 10, name: 'Aesthetic' }],
    isLoading: false,
  }),
}));

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn() },
  ApiError: class ApiError extends Error {
    fieldErrors: Record<string, string[]> = {};
  },
}));

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

// usePermissions is the gate driver — return whatever the test wires.
const hasMock = vi.fn();
vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({
    has: (gate: string) => hasMock(gate),
    hasAny: () => true,
    list: [],
    isSuperAdmin: false,
  }),
}));

import { ConsultationFormDialog } from './consultation-form-dialog';

function wrap(children: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

type PayloadOverrides = {
  is_arrived?: boolean;
  is_converted?: boolean;
};

function consultationPayload({ is_arrived, is_converted }: PayloadOverrides) {
  return {
    id: 99,
    service: { id: 10, name: 'Aesthetic' },
    doctor: { id: 7, name: 'Dr. Test' },
    location: { id: 1, name: 'Centre One' },
    scheduled_date: '2026-06-01',
    scheduled_time: '10:00:00',
    patient: { id: 1, name: 'Foo Bar' },
    name: 'Foo Bar',
    phone: '+1234567890',
    appointment_status: {
      id: 2,
      name: is_converted ? 'Converted' : is_arrived ? 'Arrived' : 'Open',
      is_arrived: !!is_arrived,
      is_converted: !!is_converted,
    },
  };
}

describe('ConsultationFormDialog — after-arrival per-field gates', () => {
  it('disables service / doctor / schedule when arrived AND user has no .after_arrived perms', async () => {
    hasMock.mockReturnValue(false);
    showMock.mockResolvedValue(consultationPayload({ is_arrived: true }));

    render(
      wrap(
        <ConsultationFormDialog
          mode="edit"
          consultancyId={99}
          open
          onOpenChange={() => {}}
        />,
      ),
    );

    // Wait for the edit payload to land and the form to prefill.
    // The dialog renders before the edit payload lands. Wait for the
    // prefill effect to populate the hidden doctor select (id=7) so
    // the `!locationId` disable branch has cleared and the doctor
    // dropdown's only remaining disable input is `doctorLocked`.
    await waitFor(() => {
      const sel = screen.getByLabelText(/Doctor/) as HTMLSelectElement;
      expect(sel.value).toBe('7');
    });

    expect(screen.getByLabelText(/Service category/)).toBeDisabled();
    expect(screen.getByLabelText(/Doctor/)).toBeDisabled();
    expect(screen.getByLabelText(/Scheduled date/)).toBeDisabled();
    expect(screen.getByLabelText(/Scheduled time/)).toBeDisabled();

    // Lock hint copy reflects the arrived state.
    expect(
      screen.getAllByText(/Consultation is already arrived/i).length,
    ).toBeGreaterThan(0);
  });

  it('keeps fields enabled when arrived AND user holds the matching .after_arrived perms', async () => {
    hasMock.mockImplementation((gate: string) =>
      gate === 'consultations.edit.service.after_arrived'
      || gate === 'consultations.edit.doctor.after_arrived'
      || gate === 'consultations.edit.schedule.after_arrived',
    );
    showMock.mockResolvedValue(consultationPayload({ is_converted: true }));

    render(
      wrap(
        <ConsultationFormDialog
          mode="edit"
          consultancyId={99}
          open
          onOpenChange={() => {}}
        />,
      ),
    );

    // The dialog renders before the edit payload lands. Wait for the
    // prefill effect to populate the hidden doctor select (id=7) so
    // the `!locationId` disable branch has cleared and the doctor
    // dropdown's only remaining disable input is `doctorLocked`.
    await waitFor(() => {
      const sel = screen.getByLabelText(/Doctor/) as HTMLSelectElement;
      expect(sel.value).toBe('7');
    });

    expect(screen.getByLabelText(/Service category/)).not.toBeDisabled();
    expect(screen.getByLabelText(/Doctor/)).not.toBeDisabled();
    expect(screen.getByLabelText(/Scheduled date/)).not.toBeDisabled();
    expect(screen.getByLabelText(/Scheduled time/)).not.toBeDisabled();
    expect(
      screen.queryByText(/Consultation is already (arrived|converted)/i),
    ).not.toBeInTheDocument();
  });

  it('ignores the after-arrived perms when the consultation has NOT arrived/converted', async () => {
    // No perms at all — the post-arrival gates shouldn't fire yet.
    hasMock.mockReturnValue(false);
    showMock.mockResolvedValue(consultationPayload({}));

    render(
      wrap(
        <ConsultationFormDialog
          mode="edit"
          consultancyId={99}
          open
          onOpenChange={() => {}}
        />,
      ),
    );

    // The dialog renders before the edit payload lands. Wait for the
    // prefill effect to populate the hidden doctor select (id=7) so
    // the `!locationId` disable branch has cleared and the doctor
    // dropdown's only remaining disable input is `doctorLocked`.
    await waitFor(() => {
      const sel = screen.getByLabelText(/Doctor/) as HTMLSelectElement;
      expect(sel.value).toBe('7');
    });

    expect(screen.getByLabelText(/Service category/)).not.toBeDisabled();
    expect(screen.getByLabelText(/Doctor/)).not.toBeDisabled();
    expect(screen.getByLabelText(/Scheduled date/)).not.toBeDisabled();
    expect(screen.getByLabelText(/Scheduled time/)).not.toBeDisabled();
    expect(
      screen.queryByText(/Consultation is already (arrived|converted)/i),
    ).not.toBeInTheDocument();
  });
});
