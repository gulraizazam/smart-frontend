import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { PlanSoldByDialog } from './plan-sold-by-dialog';

/**
 * PlanSoldByDialog reassigns the sold-by user. The save payload differs by
 * mode and has regressed before:
 *   • service mode  -> { package_service_id, sold_by }  (one row)
 *   • bundle mode   -> { package_services: [...ids], sold_by }  (every
 *     session in the bundle, so a multi-session bundle stays consistent)
 * It also preselects the current sold-by and won't let Save fire with no pick.
 */
const { getMock, postMock } = vi.hoisted(() => ({ getMock: vi.fn(), postMock: vi.fn() }));
vi.mock('@/lib/api', () => ({
  api: { get: getMock, post: postMock, put: vi.fn(), delete: vi.fn() },
  ApiError: class ApiError extends Error {},
}));

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

afterEach(() => {
  getMock.mockReset();
  postMock.mockReset();
});

describe('PlanSoldByDialog', () => {
  it('service mode posts a single package_service_id', async () => {
    getMock.mockResolvedValue({ users: { '7': 'Dr A', '9': 'Dr B' }, current_sold_by: null, package_services: [] });
    postMock.mockResolvedValue({});
    render(wrap(<PlanSoldByDialog packageId={1} packageServiceId={10} locationId={2} open onOpenChange={vi.fn()} />));

    fireEvent.change(await screen.findByLabelText('Sold by'), { target: { value: '9' } });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() =>
      expect(postMock).toHaveBeenCalledWith('/api/packages/updatesoldby', { package_service_id: 10, sold_by: 9 }),
    );
  });

  it('bundle mode reassigns every child service line in one post', async () => {
    getMock.mockResolvedValue({
      users: { '9': 'Dr B' },
      current_sold_by: null,
      package_services: [{ id: 101, sold_by: null }, { id: 102, sold_by: null }],
    });
    postMock.mockResolvedValue({});
    render(wrap(<PlanSoldByDialog packageId={1} packageBundleId={20} locationId={2} open onOpenChange={vi.fn()} />));

    fireEvent.change(await screen.findByLabelText('Sold by'), { target: { value: '9' } });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() =>
      expect(postMock).toHaveBeenCalledWith('/api/packages/updatesoldby', { package_services: [101, 102], sold_by: 9 }),
    );
  });

  it('preselects the current sold-by so Save is armed; stays disabled when there is no pick', async () => {
    getMock.mockResolvedValue({ users: { '7': 'Dr A' }, current_sold_by: 7, package_services: [] });
    render(wrap(<PlanSoldByDialog packageId={1} packageServiceId={10} locationId={2} open onOpenChange={vi.fn()} />));
    await screen.findByLabelText('Sold by');
    await waitFor(() => expect(screen.getByRole('button', { name: /save/i })).toBeEnabled());
  });

  it('disables Save until a user is chosen', async () => {
    getMock.mockResolvedValue({ users: { '7': 'Dr A' }, current_sold_by: null, package_services: [] });
    render(wrap(<PlanSoldByDialog packageId={1} packageServiceId={10} locationId={2} open onOpenChange={vi.fn()} />));
    await screen.findByLabelText('Sold by');
    expect(screen.getByRole('button', { name: /save/i })).toBeDisabled();
  });
});
