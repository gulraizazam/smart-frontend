import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { PlanDetailDialog } from './plan-detail-dialog';

/**
 * Pins the "Save PDF" contract (2026-06-10): the button must trigger an
 * immediate file download via downloadPlanPdf — NOT open the print-styled
 * tab (operators reported that as "nothing downloads"). The print tab
 * remains the Print button's job.
 */
const { getMock, downloadMock } = vi.hoisted(() => ({
  getMock: vi.fn(),
  downloadMock: vi.fn(),
}));

vi.mock('@/lib/api', () => ({
  api: { get: getMock, post: vi.fn(), put: vi.fn(), delete: vi.fn() },
  ApiError: class ApiError extends Error {},
}));

vi.mock('@/lib/plan-api', () => ({
  downloadPlanPdf: downloadMock,
  fetchPlanEditData: vi.fn().mockResolvedValue({}),
}));

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

afterEach(() => {
  getMock.mockReset();
  downloadMock.mockReset();
});

describe('PlanDetailDialog — Save PDF', () => {
  it('downloads the PDF immediately instead of opening the print tab', async () => {
    getMock.mockResolvedValue({
      package: { id: 50408, name: '50408', patient_id: 34 },
      packagebundles: [],
      packageservices: [],
      packageadvances: [],
      membership: null,
      grand_total: 0,
    });
    downloadMock.mockResolvedValue(undefined);
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);

    render(wrap(<PlanDetailDialog planId={50408} open onOpenChange={vi.fn()} />));

    await userEvent.click(await screen.findByRole('button', { name: /save pdf/i }));

    await waitFor(() => expect(downloadMock).toHaveBeenCalledWith(50408));
    expect(openSpy).not.toHaveBeenCalled();
    openSpy.mockRestore();
  });

  it('disables the button while the download is in flight', async () => {
    getMock.mockResolvedValue({
      package: { id: 50408, name: '50408', patient_id: 34 },
      packagebundles: [],
      packageservices: [],
      packageadvances: [],
      membership: null,
      grand_total: 0,
    });
    let release!: () => void;
    downloadMock.mockImplementation(
      () => new Promise<void>((resolve) => { release = resolve; }),
    );

    render(wrap(<PlanDetailDialog planId={50408} open onOpenChange={vi.fn()} />));

    await userEvent.click(await screen.findByRole('button', { name: /save pdf/i }));

    expect(await screen.findByRole('button', { name: /saving/i })).toBeDisabled();
    release();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /save pdf/i })).toBeEnabled(),
    );
  });
});
