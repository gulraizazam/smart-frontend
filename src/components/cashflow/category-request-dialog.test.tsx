import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Pins the Phase-5 inline category-suggest flow:
 *   - Submit button disabled when `name` is empty.
 *   - Submit calls `createCategorySuggestion` with the typed payload.
 *   - Description is optional and may be omitted.
 */

const { createCategorySuggestionMock } = vi.hoisted(() => ({
  createCategorySuggestionMock: vi.fn<(...args: unknown[]) => Promise<unknown>>(
    () => Promise.resolve({ id: 1, name: 'X', description: null, status: 'pending' }),
  ),
}));

vi.mock('@/lib/cashflow-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/cashflow-api')>(
    '@/lib/cashflow-api',
  );
  return {
    ...actual,
    createCategorySuggestion: createCategorySuggestionMock,
  };
});

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { CategoryRequestDialog } from './category-request-dialog';

function wrap(children: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

afterEach(() => {
  createCategorySuggestionMock.mockReset();
  createCategorySuggestionMock.mockImplementation(
    () => Promise.resolve({ id: 1, name: 'X', description: null, status: 'pending' }),
  );
});

describe('CategoryRequestDialog', () => {
  it('renders the dialog title and the two fields', async () => {
    render(wrap(<CategoryRequestDialog open onOpenChange={() => {}} />));

    expect(await screen.findByText('Suggest a category')).toBeInTheDocument();
    expect(screen.getByLabelText(/Category name/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Description/i)).toBeInTheDocument();
  });

  it('submits with name + description and closes via onOpenChange(false)', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(wrap(<CategoryRequestDialog open onOpenChange={onOpenChange} />));

    await user.type(screen.getByLabelText(/Category name/i), 'Vehicle maintenance');
    await user.type(screen.getByLabelText(/Description/i), 'Servicing and parts');
    await user.click(screen.getByRole('button', { name: /Submit suggestion/i }));

    await waitFor(() => {
      expect(createCategorySuggestionMock).toHaveBeenCalledWith({
        name: 'Vehicle maintenance',
        description: 'Servicing and parts',
      });
    });
    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  it('submits with description=null when the description field is left blank', async () => {
    const user = userEvent.setup();
    render(wrap(<CategoryRequestDialog open onOpenChange={() => {}} />));

    await user.type(screen.getByLabelText(/Category name/i), 'Postage');
    await user.click(screen.getByRole('button', { name: /Submit suggestion/i }));

    await waitFor(() => {
      expect(createCategorySuggestionMock).toHaveBeenCalledWith({
        name: 'Postage',
        description: null,
      });
    });
  });

  it('does NOT submit when the name is empty (server min:1)', async () => {
    const user = userEvent.setup();
    render(wrap(<CategoryRequestDialog open onOpenChange={() => {}} />));

    // Dirty the description so the submit button is enabled, leaving name empty.
    await user.type(screen.getByLabelText(/Description/i), 'why this matters');
    await user.click(screen.getByRole('button', { name: /Submit suggestion/i }));

    expect(createCategorySuggestionMock).not.toHaveBeenCalled();
    expect(await screen.findByText(/Category name is required/i)).toBeInTheDocument();
  });
});
