import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Ban } from 'lucide-react';

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { ReasonPromptDialog } from './reason-prompt-dialog';

function wrap(children: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

describe('ReasonPromptDialog', () => {
  it('keeps the submit button disabled when the typed reason is below the default minLength of 5', async () => {
    const user = userEvent.setup();
    const mutate = vi.fn(() => Promise.resolve());
    render(
      wrap(
        <ReasonPromptDialog
          open
          onClose={() => {}}
          icon={Ban}
          title="Void expense?"
          description="reverses the pool debit"
          mutate={mutate}
          successMessage="ok"
          submitLabel="Void"
        />,
      ),
    );

    const textarea = screen.getByLabelText(/Reason/i);
    await user.type(textarea, '1234');
    const submit = screen.getByRole('button', { name: /Void/ });
    expect(submit).toBeDisabled();
    expect(mutate).not.toHaveBeenCalled();
  });

  it('enforces a stricter minLength when passed by the caller (void requires 10)', async () => {
    const user = userEvent.setup();
    const mutate = vi.fn(() => Promise.resolve());
    render(
      wrap(
        <ReasonPromptDialog
          open
          onClose={() => {}}
          icon={Ban}
          title="Void expense?"
          description="reverses the pool debit"
          mutate={mutate}
          successMessage="ok"
          submitLabel="Void"
          minLength={10}
        />,
      ),
    );

    const textarea = screen.getByLabelText(/Reason/i);
    const submit = screen.getByRole('button', { name: /Void/ });

    // 9 chars — backend would 422 against min:10. Submit must stay disabled.
    await user.type(textarea, '123456789');
    expect(submit).toBeDisabled();

    // 10 chars — meets the threshold.
    await user.type(textarea, '0');
    expect(submit).not.toBeDisabled();
  });

  it('shows an inline error matching the minLength when the field is blurred too short', async () => {
    const user = userEvent.setup();
    render(
      wrap(
        <ReasonPromptDialog
          open
          onClose={() => {}}
          icon={Ban}
          title="Void expense?"
          description="x"
          mutate={() => Promise.resolve()}
          successMessage="ok"
          submitLabel="Void"
          minLength={10}
        />,
      ),
    );

    const textarea = screen.getByLabelText(/Reason/i);
    await user.type(textarea, 'short');
    await user.tab();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/at least 10 characters/i);
  });

  it('invalidates a single query key (single array) on success', async () => {
    const user = userEvent.setup();
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');

    render(
      <QueryClientProvider client={qc}>
        <ReasonPromptDialog
          open
          onClose={() => {}}
          icon={Ban}
          title="Void?"
          description="x"
          mutate={() => Promise.resolve()}
          successMessage="ok"
          submitLabel="Void"
          invalidateKey={['cashflow', 'expenses']}
        />
      </QueryClientProvider>,
    );

    await user.type(screen.getByLabelText(/Reason/i), 'a valid reason here');
    await user.click(screen.getByRole('button', { name: /Void/ }));

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ['cashflow', 'expenses'],
      });
    });
  });

  it('invalidates every key in a list (array of arrays) on success — used by reject/void on expenses', async () => {
    const user = userEvent.setup();
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');

    render(
      <QueryClientProvider client={qc}>
        <ReasonPromptDialog
          open
          onClose={() => {}}
          icon={Ban}
          title="Void?"
          description="x"
          mutate={() => Promise.resolve()}
          successMessage="ok"
          submitLabel="Void"
          invalidateKey={[
            ['cashflow', 'expenses'],
            ['cashflow', 'settings'],
          ]}
        />
      </QueryClientProvider>,
    );

    await user.type(screen.getByLabelText(/Reason/i), 'a valid reason here');
    await user.click(screen.getByRole('button', { name: /Void/ }));

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ['cashflow', 'expenses'],
      });
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ['cashflow', 'settings'],
      });
    });
  });
});
