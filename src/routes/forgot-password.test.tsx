import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';

/**
 * Pins the forgot-password screen's behavior: a valid email POSTs to the
 * privacy-preserving `/api/password/email` endpoint and swaps the form for
 * the "Check your email" confirmation. The success copy deliberately never
 * confirms the account exists (account-enumeration guard).
 *
 * Teeth: drop the api.post call or the success-state swap and the submit
 * case goes red.
 */
const apiPostMock = vi.fn();

vi.mock('@/lib/api', () => ({
  api: { post: (url: string, body: unknown) => apiPostMock(url, body) },
  ApiError: class ApiError extends Error {
    fieldErrors: Record<string, string[]> = {};
    status = 422;
  },
}));

import ForgotPasswordPage from './forgot-password';

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ForgotPasswordPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('ForgotPasswordPage', () => {
  beforeEach(() => apiPostMock.mockReset());

  it('POSTs the email and shows the confirmation state on success', async () => {
    apiPostMock.mockResolvedValue({});
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText(/email/i), 'staff@smart.test');
    await user.click(screen.getByRole('button', { name: /send reset link/i }));

    await waitFor(() =>
      expect(apiPostMock).toHaveBeenCalledWith('/api/password/email', {
        email: 'staff@smart.test',
      }),
    );
    expect(await screen.findByText(/check your email/i)).toBeInTheDocument();
    // Privacy guard: the copy must not confirm the account exists.
    expect(screen.getByText(/if an account exists/i)).toBeInTheDocument();
  });

  it('blocks submit on an invalid email and never calls the API', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText(/email/i), 'not-an-email');
    await user.click(screen.getByRole('button', { name: /send reset link/i }));

    expect(await screen.findByText(/enter a valid email/i)).toBeInTheDocument();
    expect(apiPostMock).not.toHaveBeenCalled();
  });

  it('offers a route back to sign in', () => {
    renderPage();
    expect(screen.getByRole('link', { name: /back to sign in/i })).toHaveAttribute('href', '/login');
  });
});
