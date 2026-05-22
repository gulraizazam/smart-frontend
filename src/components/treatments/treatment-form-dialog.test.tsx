import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';

/**
 * Patient policy: treatment booking must NOT create patients. The form
 * has to surface the gate clearly when the typed phone resolves to no
 * patient — disabling Create and routing the user to consultation
 * booking, which is the only path that may register a patient. These
 * tests pin both the not-found CTA branch and the found-and-allowed
 * branch so a regression that quietly re-introduces the new-patient
 * path fails CI.
 */

const apiPostMock = vi.fn();

vi.mock('@/lib/api', () => ({
  api: {
    post: (url: string, body: unknown, opts?: unknown) =>
      apiPostMock(url, body, opts),
    get: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
  ApiError: class ApiError extends Error {
    fieldErrors: Record<string, string[]> = {};
    status = 422;
  },
}));

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock('@/lib/lookups', () => ({
  useLocations: () => ({
    data: [{ id: 1, name: 'Main Branch' }],
    isLoading: false,
  }),
  useDoctors: () => ({
    data: [{ id: 10, name: 'Dr Test' }],
    isLoading: false,
  }),
  useActiveChildServices: () => ({
    data: [{ id: 100, name: 'Botox' }],
    isLoading: false,
  }),
}));

const showMock = vi.fn();
vi.mock('@/lib/treatments-api', () => ({
  treatmentsApi: {
    show: (...a: unknown[]) => showMock(...a),
    create: vi.fn(),
    update: vi.fn(),
    checkPatientLastTreatment: vi.fn().mockResolvedValue({
      last_treatment: null,
      can_edit_doctor: false,
    }),
  },
}));

// usePermissions is the gate driver for the after-arrival tests below;
// the patient-policy tests don't read it (those flags only apply in
// edit mode), so the default returns false and is overridden per-test.
// Typed signature so `mockImplementation((gate: string) => ...)` later
// in the file lines up with the inferred fn type (the no-arg initializer
// otherwise narrows it to `() => boolean`).
const hasMock = vi.fn<(gate: string) => boolean>((_gate: string) => false);
vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({
    has: (gate: string) => hasMock(gate),
    hasAny: () => true,
    list: [],
    isSuperAdmin: false,
  }),
}));

import { TreatmentFormDialog } from './treatment-form-dialog';

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <MemoryRouter>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  apiPostMock.mockReset();
});

describe('TreatmentFormDialog — patient policy', () => {
  it('blocks the Create button and offers a consultation CTA when the phone has no registered patient', async () => {
    apiPostMock.mockImplementation(async (url: string) => {
      if (url === '/api/appointments/load/lead') {
        return { status: 1, patient_id: null };
      }
      return null;
    });

    const user = userEvent.setup();
    render(wrap(<TreatmentFormDialog mode="create" open onOpenChange={() => {}} />));

    const phone = screen.getByPlaceholderText(/Search patient by phone/i);
    await act(async () => {
      await user.type(phone, '0321234567');
    });

    await waitFor(() => {
      expect(
        screen.getByText(/No registered patient with this phone/i),
      ).toBeInTheDocument();
    }, { timeout: 2000 });

    expect(
      screen.getByRole('button', { name: /Book a consultation instead/i }),
    ).toBeInTheDocument();

    const createBtn = screen.getByRole('button', { name: /^Create$/ });
    expect(createBtn).toBeDisabled();
  });

  it('does not show the policy CTA when the phone resolves to an existing patient', async () => {
    apiPostMock.mockImplementation(async (url: string) => {
      if (url === '/api/appointments/load/lead') {
        return {
          status: 0,
          patient_id: 999,
          name: 'Jane Doe',
          email: 'jane@example.com',
          gender: '1',
          phone: '0321234567',
        };
      }
      return null;
    });

    const user = userEvent.setup();
    render(wrap(<TreatmentFormDialog mode="create" open onOpenChange={() => {}} />));

    const phone = screen.getByPlaceholderText(/Search patient by phone/i);
    await act(async () => {
      await user.type(phone, '0321234567');
    });

    await waitFor(() => {
      expect(screen.getByText(/Found/i)).toBeInTheDocument();
    }, { timeout: 2000 });

    expect(
      screen.queryByText(/No registered patient with this phone/i),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Book a consultation instead/i }),
    ).not.toBeInTheDocument();
  });
});

/**
 * Pins the per-field `treatments.edit.<field>.after_arrived` gates on
 * the treatment edit dialog (mirrors the consultation flow):
 *
 *   - When the treatment is arrived/converted AND the user is missing
 *     the matching `.after_arrived` perm, the field is disabled and
 *     surfaces a "you don't have permission" hint.
 *   - With the matching perm, the field is editable even when arrived.
 *   - When the treatment is NOT arrived/converted, the field is always
 *     editable (the after-arrived perm doesn't apply yet).
 */

type PayloadOverrides = {
  is_arrived?: boolean;
  is_converted?: boolean;
};

function treatmentPayload({ is_arrived, is_converted }: PayloadOverrides) {
  return {
    id: 99,
    service: { id: 100, name: 'Botox' },
    doctor: { id: 10, name: 'Dr Test' },
    location: { id: 1, name: 'Main Branch' },
    scheduled_date: '2026-06-01',
    scheduled_time: '10:00:00',
    resource: null,
    resource_id: null,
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

describe('TreatmentFormDialog — after-arrival per-field gates', () => {
  it('disables service / doctor / schedule when arrived AND user has no .after_arrived perms', async () => {
    hasMock.mockReturnValue(false);
    showMock.mockResolvedValue(treatmentPayload({ is_arrived: true }));

    render(
      wrap(
        <TreatmentFormDialog
          mode="edit"
          treatmentId={99}
          open
          onOpenChange={() => {}}
        />,
      ),
    );

    // Wait for the edit payload to land and the form to prefill the
    // hidden doctor select (id=10) so the `!locationId` disable branch
    // has cleared.
    await waitFor(() => {
      const sel = screen.getByLabelText(/Doctor/) as HTMLSelectElement;
      expect(sel.value).toBe('10');
    });

    expect(screen.getByLabelText(/Service/)).toBeDisabled();
    expect(screen.getByLabelText(/Doctor/)).toBeDisabled();
    expect(screen.getByLabelText(/Scheduled date/)).toBeDisabled();
    expect(screen.getByLabelText(/Scheduled time/)).toBeDisabled();

    expect(
      screen.getAllByText(/Treatment is already arrived/i).length,
    ).toBeGreaterThan(0);
  });

  it('keeps fields enabled when arrived AND user holds the matching .after_arrived perms', async () => {
    hasMock.mockImplementation((gate: string) =>
      gate === 'treatments.edit.service.after_arrived'
      || gate === 'treatments.edit.doctor.after_arrived'
      || gate === 'treatments.edit.schedule.after_arrived',
    );
    showMock.mockResolvedValue(treatmentPayload({ is_converted: true }));

    render(
      wrap(
        <TreatmentFormDialog
          mode="edit"
          treatmentId={99}
          open
          onOpenChange={() => {}}
        />,
      ),
    );

    await waitFor(() => {
      const sel = screen.getByLabelText(/Doctor/) as HTMLSelectElement;
      expect(sel.value).toBe('10');
    });

    expect(screen.getByLabelText(/Service/)).not.toBeDisabled();
    expect(screen.getByLabelText(/Doctor/)).not.toBeDisabled();
    expect(screen.getByLabelText(/Scheduled date/)).not.toBeDisabled();
    expect(screen.getByLabelText(/Scheduled time/)).not.toBeDisabled();
    expect(
      screen.queryByText(/Treatment is already (arrived|converted)/i),
    ).not.toBeInTheDocument();
  });

  it('ignores the after-arrived perms when the treatment has NOT arrived/converted', async () => {
    hasMock.mockReturnValue(false);
    showMock.mockResolvedValue(treatmentPayload({}));

    render(
      wrap(
        <TreatmentFormDialog
          mode="edit"
          treatmentId={99}
          open
          onOpenChange={() => {}}
        />,
      ),
    );

    await waitFor(() => {
      const sel = screen.getByLabelText(/Doctor/) as HTMLSelectElement;
      expect(sel.value).toBe('10');
    });

    expect(screen.getByLabelText(/Service/)).not.toBeDisabled();
    expect(screen.getByLabelText(/Doctor/)).not.toBeDisabled();
    expect(screen.getByLabelText(/Scheduled date/)).not.toBeDisabled();
    expect(screen.getByLabelText(/Scheduled time/)).not.toBeDisabled();
    expect(
      screen.queryByText(/Treatment is already (arrived|converted)/i),
    ).not.toBeInTheDocument();
  });
});
