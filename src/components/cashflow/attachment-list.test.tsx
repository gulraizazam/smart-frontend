import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { AttachmentList } from './attachment-list';

const PDF = { id: 5, file_name: 'invoice.pdf', file_size: 2048, mime_type: 'application/pdf' };
const IMG = { id: 6, file_name: 'receipt.png', file_size: 4096, mime_type: 'image/png' };

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('AttachmentList', () => {
  it('renders one clickable row per file — not a single "N files" chip', () => {
    const fetchSignedUrl = vi.fn().mockResolvedValue({ url: 'https://r2.example/x' });
    render(wrap(<AttachmentList attachments={[PDF, IMG]} fetchSignedUrl={fetchSignedUrl} queryKeyScope="t" />));

    expect(screen.getByRole('button', { name: /Open invoice\.pdf/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Open receipt\.png/i })).toBeInTheDocument();
    expect(screen.queryByText(/\d+ files?/i)).not.toBeInTheDocument();
  });

  it('renders a real preview thumbnail for image files once the URL resolves', async () => {
    const fetchSignedUrl = vi
      .fn<(id: number) => Promise<{ url: string }>>()
      .mockResolvedValue({ url: 'https://r2.example/thumb.png' });

    const { container } = render(
      wrap(<AttachmentList attachments={[IMG]} fetchSignedUrl={fetchSignedUrl} queryKeyScope="t" />),
    );

    // alt="" keeps the decorative thumbnail out of the a11y tree (the
    // filename is already shown as text), so query the DOM directly.
    await waitFor(() => {
      const img = container.querySelector('img');
      expect(img).toHaveAttribute('src', 'https://r2.example/thumb.png');
    });
  });

  it('opens the in-app preview popup at the clicked file (not a new browser tab)', async () => {
    const user = userEvent.setup();
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    const fetchSignedUrl = vi
      .fn<(id: number) => Promise<{ url: string }>>()
      .mockImplementation((id) => Promise.resolve({ url: `https://r2.example/${id}` }));

    render(wrap(<AttachmentList attachments={[PDF, IMG]} fetchSignedUrl={fetchSignedUrl} queryKeyScope="t" />));

    // Closed by default — no dialog yet.
    expect(screen.queryByRole('dialog')).toBeNull();

    // Click the SECOND file: the popup opens focused on that file.
    await user.click(screen.getByRole('button', { name: /Open receipt\.png/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('receipt.png')).toBeInTheDocument();
    expect(within(dialog).getByText(/2 of 2/)).toBeInTheDocument();

    // It's an in-app popup — nothing was punted to a new tab.
    expect(openSpy).not.toHaveBeenCalled();
  });
});
