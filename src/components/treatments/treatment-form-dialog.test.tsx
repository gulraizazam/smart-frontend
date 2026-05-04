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

vi.mock('@/lib/treatments-api', () => ({
  treatmentsApi: {
    show: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    checkPatientLastTreatment: vi.fn().mockResolvedValue({
      last_treatment: null,
      can_edit_doctor: false,
    }),
  },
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
