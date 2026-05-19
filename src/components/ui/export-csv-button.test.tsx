import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const { downloadBlobMock } = vi.hoisted(() => ({
  downloadBlobMock: vi.fn<(...a: unknown[]) => Promise<void>>(),
}));
vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, downloadBlob: downloadBlobMock };
});
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { ExportCsvButton } from './export-csv-button';

function wrap(children: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

afterEach(() => downloadBlobMock.mockReset());

describe('ExportCsvButton', () => {
  it('downloads in one click when no confirm is set (default)', async () => {
    const user = userEvent.setup();
    downloadBlobMock.mockResolvedValue(undefined);
    render(wrap(<ExportCsvButton url="/api/x/export?a=1" />));

    await user.click(screen.getByRole('button', { name: /Export CSV/i }));
    await waitFor(() =>
      expect(downloadBlobMock).toHaveBeenCalledWith('GET', '/api/x/export?a=1'),
    );
  });

  it('prompts first when confirm is set, then downloads on confirm', async () => {
    const user = userEvent.setup();
    downloadBlobMock.mockResolvedValue(undefined);
    render(wrap(<ExportCsvButton url="/api/x/export?a=1" confirm={{}} />));

    await user.click(screen.getByRole('button', { name: /Export CSV/i }));
    // Dialog opened; nothing downloaded yet.
    const dialog = await screen.findByRole('dialog');
    expect(downloadBlobMock).not.toHaveBeenCalled();

    await user.click(
      // The dialog's confirm button is labelled exactly "Export".
      [...dialog.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Export')!,
    );
    await waitFor(() =>
      expect(downloadBlobMock).toHaveBeenCalledWith('GET', '/api/x/export?a=1'),
    );
  });

  it('cancel closes the prompt without downloading', async () => {
    const user = userEvent.setup();
    render(wrap(<ExportCsvButton url="/api/x/export" confirm={{}} />));

    await user.click(screen.getByRole('button', { name: /Export CSV/i }));
    await screen.findByRole('dialog');
    await user.click(screen.getByRole('button', { name: /Cancel/i }));
    expect(downloadBlobMock).not.toHaveBeenCalled();
  });
});
