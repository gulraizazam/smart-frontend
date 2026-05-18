import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Pins the client/server validation lockstep for the category form: the
 * zod `description` cap must match the backend rule (max:500 in
 * CashFlowCategoriesController store/update + StoreCategorySuggestionRequest).
 * Before this, the SPA allowed 1000 → a 501–1000 char description passed
 * client validation and 422'd on submit.
 */

const { createMock, updateMock } = vi.hoisted(() => ({
  createMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(() =>
    Promise.resolve({ id: 1, name: 'X', description: null, is_active: true }),
  ),
  updateMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(() =>
    Promise.resolve({ id: 1, name: 'X', description: null, is_active: true }),
  ),
}));

vi.mock('@/lib/cashflow-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/cashflow-api')>(
    '@/lib/cashflow-api',
  );
  return { ...actual, createCashFlowCategory: createMock, updateCashFlowCategory: updateMock };
});

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { CategoryFormDialog } from './category-form-dialog';

function wrap(children: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

afterEach(() => {
  createMock.mockReset();
  createMock.mockImplementation(() =>
    Promise.resolve({ id: 1, name: 'X', description: null, is_active: true }),
  );
  updateMock.mockReset();
});

describe('CategoryFormDialog — description length matches backend max:500', () => {
  it('rejects a description longer than 500 characters and does not submit', async () => {
    render(wrap(<CategoryFormDialog mode="create" open onOpenChange={() => {}} />));

    fireEvent.change(screen.getByLabelText(/Name/i), {
      target: { value: 'Utilities' },
    });
    fireEvent.change(screen.getByLabelText(/Description/i), {
      target: { value: 'a'.repeat(501) },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    expect(
      await screen.findByText('Description must be 500 characters or less'),
    ).toBeInTheDocument();
    expect(createMock).not.toHaveBeenCalled();
  });

  it('accepts a 500-character description', async () => {
    render(wrap(<CategoryFormDialog mode="create" open onOpenChange={() => {}} />));

    fireEvent.change(screen.getByLabelText(/Name/i), {
      target: { value: 'Utilities' },
    });
    fireEvent.change(screen.getByLabelText(/Description/i), {
      target: { value: 'a'.repeat(500) },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Utilities', description: 'a'.repeat(500) }),
    );
  });
});
