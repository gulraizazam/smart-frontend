import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Pins the edit flow of the Doctor Ratings feedback dialog: editing a row
 * PUTs BOTH the rating and the comment (the backend update was extended to
 * persist the comment too), and confirms with a success toast.
 */

const { getMock, postMock, putMock, toastSuccess, toastError } = vi.hoisted(() => ({
  getMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  postMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  putMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, api: { ...actual.api, get: getMock, post: postMock, put: putMock } };
});

vi.mock('@/lib/toast', () => ({
  toast: { success: toastSuccess, error: toastError },
}));

// Patient search is mocked at the plan-api boundary so the add-flow test can
// drive patient selection deterministically.
vi.mock('@/lib/plan-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/plan-api')>('@/lib/plan-api');
  return {
    ...actual,
    searchPatients: vi.fn(() =>
      Promise.resolve([{ id: 7, name: 'Ghulam Qanber', phone: '3102497412' }]),
    ),
  };
});

import { FeedbackFormDialog } from './feedback-form-dialog';
import type { FeedbackRow } from '@/lib/feedbacks-api';

function renderWithClient(ui: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

const row: FeedbackRow = {
  id: 42,
  paient_id: 7,
  paient_name: 'Test Patient',
  service_id: 1,
  service: 'Laser',
  treatment: 'Laser Session',
  doctor: 'Dr. Who',
  location: 'Centre',
  rating: 5,
  comment: 'old note',
  created_at: 'Jun 4, 2026',
  created_by: 'Admin',
};

afterEach(() => {
  getMock.mockReset();
  postMock.mockReset();
  putMock.mockReset();
  toastSuccess.mockReset();
  toastError.mockReset();
});

describe('FeedbackFormDialog (edit)', () => {
  it('PUTs the new rating and comment, then toasts success', async () => {
    putMock.mockResolvedValue({});

    renderWithClient(<FeedbackFormDialog mode="edit" open feedback={row} onOpenChange={() => {}} />);

    // Prefilled comment is editable; change it and bump the rating to 9.
    fireEvent.click(screen.getByRole('radio', { name: '9 of 10' }));
    fireEvent.change(screen.getByLabelText('Comment'), { target: { value: 'new comment' } });
    fireEvent.click(screen.getByRole('button', { name: /Save changes/i }));

    await waitFor(() =>
      expect(putMock).toHaveBeenCalledWith('/api/feedbacks/42', { rating: 9, comment: 'new comment' }),
    );
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Feedback updated.'));
  });
});

describe('FeedbackFormDialog (add)', () => {
  it('lists the selected patient\'s un-rated treatments from the raw endpoint', async () => {
    // Endpoint returns a plain { treatments } body — the hook must read it
    // via raw:true. Without that, this would resolve to null and render nothing.
    getMock.mockResolvedValue({
      treatments: [{ id: 406341, service_name: 'Semaglutide', scheduled_date: 'May 04, 2026' }],
    });

    renderWithClient(<FeedbackFormDialog mode="add" open onOpenChange={() => {}} />);

    fireEvent.change(screen.getByLabelText('Search patient'), { target: { value: 'Ghulam' } });
    fireEvent.click(await screen.findByText('Ghulam Qanber'));

    // Selecting the patient fires the treatment lookup against the raw endpoint
    // (the bug: without raw:true api.get unwrapped to null → empty picker).
    await waitFor(() =>
      expect(getMock).toHaveBeenCalledWith(
        '/api/feedbacks/available-treatments?patient_id=7',
        { raw: true },
      ),
    );
    // And the returned treatment surfaces in the picker.
    expect(await screen.findByText(/Semaglutide/)).toBeInTheDocument();
  });
});
