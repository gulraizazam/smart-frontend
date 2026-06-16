import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Pins the treatment-row feedback capture: submitting POSTs the treatment id +
 * rating only — the comment box was removed (it went unused across every
 * recorded feedback) — and confirms with a success toast.
 */

const { postMock, toastSuccess, toastError } = vi.hoisted(() => ({
  postMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, api: { ...actual.api, post: postMock } };
});

vi.mock('@/lib/toast', () => ({ toast: { success: toastSuccess, error: toastError } }));

import { TreatmentFeedbackDialog } from './treatment-feedback-dialog';
import type { Treatment } from '@/lib/treatments-api';

function renderWithClient(ui: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

// Minimal target — the dialog only reads id + a display name.
const target = { id: 555, name: 'Jane Doe' } as unknown as Treatment;

afterEach(() => {
  postMock.mockReset();
  toastSuccess.mockReset();
  toastError.mockReset();
});

describe('TreatmentFeedbackDialog', () => {
  it('POSTs treatment + rating only (no comment field) and toasts success', async () => {
    postMock.mockResolvedValue({});

    renderWithClient(<TreatmentFeedbackDialog target={target} onOpenChange={() => {}} />);

    // The comment box was removed — only the rating is captured.
    expect(screen.queryByLabelText('Comment')).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: '8 of 10' }));
    fireEvent.click(screen.getByRole('button', { name: /Save feedback/i }));

    await waitFor(() =>
      expect(postMock).toHaveBeenCalledWith('/api/feedbacks', { treatment: 555, rating: 8 }),
    );
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Feedback recorded.'));
  });
});
