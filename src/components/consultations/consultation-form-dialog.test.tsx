import { beforeEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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

const { showMock, createMock, apiPostMock } = vi.hoisted(() => ({
  showMock: vi.fn(),
  createMock: vi.fn(),
  apiPostMock: vi.fn(),
}));

vi.mock('@/lib/consultations-api', () => ({
  consultationsApi: {
    show: (...a: unknown[]) => showMock(...a),
    create: (...a: unknown[]) => createMock(...a),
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
  api: { get: vi.fn(), post: (...a: unknown[]) => apiPostMock(...a), put: vi.fn() },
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

// Shared spies accumulate calls across tests — reset so per-test call-count
// assertions (e.g. createMock toHaveBeenCalledTimes) are accurate.
beforeEach(() => {
  showMock.mockReset();
  createMock.mockReset();
  apiPostMock.mockReset();
  hasMock.mockReset();
});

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

/**
 * Create-mode phone lookup. The phone field hits /api/appointments/load/lead
 * and prefills from the match. The new behaviour: a match can be an existing
 * LEAD (no patient row yet) — it must prefill, suppress new_patient, and the
 * submit must carry `lead_id` (and NO patient_id) so the backend links the
 * consultation to that lead instead of minting a duplicate.
 */
describe('ConsultationFormDialog — create-mode phone lookup', () => {
  function renderCreate() {
    hasMock.mockReturnValue(true);
    return render(
      wrap(<ConsultationFormDialog mode="create" open onOpenChange={() => {}} />),
    );
  }

  // service_id is required-positive in the zod schema; pick the mocked
  // category so handleSubmit's validation passes and reaches the payload.
  function pickService() {
    // The category control is a controlled <Select> (Controller) — its hidden
    // native select carries id="c-service" (no name attribute).
    const sel = document.querySelector<HTMLSelectElement>('select#c-service');
    if (!sel) throw new Error('service select not mounted');
    fireEvent.change(sel, { target: { value: '10' } });
  }

  it('prefills from a lead-only match (no patient) and shows "Found"', async () => {
    apiPostMock.mockResolvedValue({
      status: 0,
      patient_id: null,
      lead_id: 55,
      name: 'Lead Person',
      email: 'lead@example.com',
      gender: '1',
    });

    const user = userEvent.setup();
    renderCreate();

    await user.type(screen.getByLabelText(/Phone/), '03001234567');

    await waitFor(
      () => expect(screen.getByText(/Found/)).toBeInTheDocument(),
      { timeout: 2000 },
    );
    expect((screen.getByLabelText(/Name/) as HTMLInputElement).value).toBe('Lead Person');
    // The lead match is NOT treated as a brand-new patient.
    expect(screen.queryByText(/No patient on this number/i)).not.toBeInTheDocument();
  });

  it('submits lead_id and NO patient_id for a lead-only match', async () => {
    apiPostMock.mockResolvedValue({
      status: 0,
      patient_id: null,
      lead_id: 55,
      name: 'Lead Person',
      gender: '1',
    });

    const user = userEvent.setup();
    renderCreate();

    await user.type(screen.getByLabelText(/Phone/), '03001234567');
    await waitFor(() => expect(screen.getByText(/Found/)).toBeInTheDocument(), { timeout: 2000 });
    pickService();

    await user.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
    const payload = createMock.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.lead_id).toBe(55);
    expect('patient_id' in payload).toBe(false);
  });

  it('still carries patient_id (and lead_id) when an existing patient matches', async () => {
    apiPostMock.mockResolvedValue({
      status: 0,
      patient_id: 42,
      lead_id: 7,
      name: 'Pat Patient',
      gender: '2',
    });

    const user = userEvent.setup();
    renderCreate();

    await user.type(screen.getByLabelText(/Phone/), '03002223333');
    await waitFor(() => expect(screen.getByText(/Found/)).toBeInTheDocument(), { timeout: 2000 });
    pickService();

    await user.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
    const payload = createMock.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.patient_id).toBe(42);
    expect(payload.lead_id).toBe(7);
  });

  it('treats no match (status 1) as a new patient', async () => {
    apiPostMock.mockResolvedValue({ status: 1 });

    const user = userEvent.setup();
    renderCreate();

    await user.type(screen.getByLabelText(/Phone/), '03009990000');

    await waitFor(
      () => expect(screen.getByText(/No patient on this number/i)).toBeInTheDocument(),
      { timeout: 2000 },
    );
  });
});
