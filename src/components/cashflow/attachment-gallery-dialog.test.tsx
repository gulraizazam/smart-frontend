import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ExpenseAttachment } from '@/lib/cashflow-api';

import { AttachmentGalleryDialog, toDrivePreviewUrl } from './attachment-gallery-dialog';

/**
 * Multi-file gallery — pins the navigation contract (counter/nav-chrome
 * visibility, prev/next + dot-jump cycling) and the signed-URL fetch.
 * The actual <img>/<embed> render is browser-native and not worth
 * asserting on.
 */

vi.mock('@/lib/cashflow-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/cashflow-api')>('@/lib/cashflow-api');
  return {
    ...actual,
    getExpenseAttachmentSignedUrl: vi.fn(async (id: number) => ({
      url: `https://signed.example/${id}?token=abc`,
      expires_at: '2026-05-14T12:00:00Z',
    })),
  };
});

function withQueryClient(children: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

function makeAttachment(over: Partial<ExpenseAttachment> = {}): ExpenseAttachment {
  return {
    id: 1,
    expense_id: 100,
    file_name: 'invoice.jpg',
    file_size: 12345,
    mime_type: 'image/jpeg',
    sha256: 'abc'.repeat(20).slice(0, 64),
    ...over,
  };
}

describe('AttachmentGalleryDialog', () => {
  it('renders the file name and hides nav chrome for a single attachment', async () => {
    render(
      withQueryClient(
        <AttachmentGalleryDialog
          open
          attachments={[makeAttachment({ id: 1, file_name: 'solo.jpg' })]}
          onClose={() => {}}
        />,
      ),
    );

    expect(await screen.findByText('solo.jpg')).toBeInTheDocument();
    // Single file → no prev/next buttons, no "X of Y" counter, no dots.
    expect(screen.queryByRole('button', { name: /previous/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /next/i })).toBeNull();
    expect(screen.queryByText(/\bof\b/)).toBeNull();
  });

  it('uses a caller-provided signed-url getter (not the hardcoded expense default)', async () => {
    // The default getter (getExpenseAttachmentSignedUrl) is mocked above;
    // passing fetchSignedUrl must override it so the gallery serves
    // vendor / movement attachments too.
    const fetchSignedUrl = vi.fn(async (id: number) => ({
      url: `https://vendor.example/${id}`,
    }));

    render(
      withQueryClient(
        <AttachmentGalleryDialog
          open
          attachments={[makeAttachment({ id: 77, file_name: 'po.jpg' })]}
          onClose={() => {}}
          fetchSignedUrl={fetchSignedUrl}
          queryKeyScope="vendor"
        />,
      ),
    );

    await screen.findByText('po.jpg');
    await waitFor(() => expect(fetchSignedUrl).toHaveBeenCalledWith(77, expect.anything()));
    // The download link points at the URL minted by the custom getter.
    expect(await screen.findByRole('link', { name: /download/i })).toHaveAttribute(
      'href',
      'https://vendor.example/77',
    );
  });

  it('shows the counter + prev/next + dot strip for 2+ attachments and cycles correctly', async () => {
    const user = userEvent.setup();
    render(
      withQueryClient(
        <AttachmentGalleryDialog
          open
          attachments={[
            makeAttachment({ id: 1, file_name: 'one.jpg' }),
            makeAttachment({ id: 2, file_name: 'two.pdf', mime_type: 'application/pdf' }),
            makeAttachment({ id: 3, file_name: 'three.png', mime_type: 'image/png' }),
          ]}
          onClose={() => {}}
        />,
      ),
    );

    expect(await screen.findByText('one.jpg')).toBeInTheDocument();
    expect(screen.getByText(/1 of 3/)).toBeInTheDocument();

    // Forward through every attachment via the Next button.
    const next = screen.getByRole('button', { name: /next attachment/i });
    await user.click(next);
    await waitFor(() => expect(screen.getByText('two.pdf')).toBeInTheDocument());
    expect(screen.getByText(/2 of 3/)).toBeInTheDocument();

    await user.click(next);
    await waitFor(() => expect(screen.getByText('three.png')).toBeInTheDocument());

    // Wrap around — Next on the last file returns to the first.
    await user.click(next);
    await waitFor(() => expect(screen.getByText('one.jpg')).toBeInTheDocument());

    // Prev wraps the other way.
    const prev = screen.getByRole('button', { name: /previous attachment/i });
    await user.click(prev);
    await waitFor(() => expect(screen.getByText('three.png')).toBeInTheDocument());

    // Dot strip jumps directly — three dots, picking the second jumps
    // to attachment index 1 ("two.pdf").
    const dots = screen.getAllByRole('button', { name: /jump to attachment/i });
    expect(dots).toHaveLength(3);
    await user.click(dots[1]);
    await waitFor(() => expect(screen.getByText('two.pdf')).toBeInTheDocument());
  });

  it('renders the legacy-URL mode with a Drive /preview iframe', () => {
    // Merged in 2026-05-14 — the gallery now serves the legacy
    // `attachment_url` path too, so the old standalone preview dialog
    // could be retired. Drive `view` URLs get rewritten to `/preview`.
    render(
      <AttachmentGalleryDialog
        open
        onClose={() => {}}
        legacyUrl="https://drive.google.com/file/d/PREVIEWME/view"
      />,
    );

    const iframe = screen.getByTitle('Attachment preview') as HTMLIFrameElement;
    expect(iframe.src).toBe('https://drive.google.com/file/d/PREVIEWME/preview');

    const openInDrive = screen.getByRole('link', { name: /Open in Drive/i });
    expect(openInDrive).toHaveAttribute('href', 'https://drive.google.com/file/d/PREVIEWME/view');
  });

  it('falls back to an "open in new tab" link for non-Drive legacy URLs', () => {
    render(
      <AttachmentGalleryDialog
        open
        onClose={() => {}}
        legacyUrl="https://www.dropbox.com/s/abc/file.pdf"
      />,
    );

    expect(screen.queryByTitle('Attachment preview')).toBeNull();
    expect(screen.getByText(/preview unavailable/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open in a new tab/i }))
      .toHaveAttribute('href', 'https://www.dropbox.com/s/abc/file.pdf');
  });

  describe('zoom controls', () => {
    // 2026-05-14: images get inline zoom + pan so users can read tight
    // line items on invoice screenshots. Wheel-to-zoom and drag-to-pan
    // are hard to simulate cleanly in jsdom, so the button-driven
    // surface is what we lock down here.

    it('starts at 100% with zoom-out disabled and zoom-in enabled', async () => {
      render(
        withQueryClient(
          <AttachmentGalleryDialog
            open
            attachments={[makeAttachment({ file_name: 'invoice.jpg' })]}
            onClose={() => {}}
          />,
        ),
      );

      await screen.findByText('invoice.jpg');
      expect(screen.getByRole('button', { name: /reset zoom/i })).toHaveTextContent('100%');
      expect(screen.getByRole('button', { name: /zoom out/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: /zoom in/i })).not.toBeDisabled();
    });

    it('zooms in / out / resets via the inline controls', async () => {
      const user = userEvent.setup();
      render(
        withQueryClient(
          <AttachmentGalleryDialog
            open
            attachments={[makeAttachment({ file_name: 'invoice.jpg' })]}
            onClose={() => {}}
          />,
        ),
      );
      await screen.findByText('invoice.jpg');

      const zoomIn = screen.getByRole('button', { name: /zoom in/i });
      const zoomOut = screen.getByRole('button', { name: /zoom out/i });
      const reset = screen.getByRole('button', { name: /reset zoom/i });

      // +25% per click on the In button.
      await user.click(zoomIn);
      expect(reset).toHaveTextContent('125%');
      await user.click(zoomIn);
      expect(reset).toHaveTextContent('150%');

      // Zoom out steps back symmetrically and re-disables at 100%.
      expect(zoomOut).not.toBeDisabled();
      await user.click(zoomOut);
      expect(reset).toHaveTextContent('125%');

      // Clicking the % readout snaps straight back to 100%.
      await user.click(reset);
      expect(reset).toHaveTextContent('100%');
      expect(zoomOut).toBeDisabled();
    });

    it('omits zoom controls for non-image attachments', async () => {
      render(
        withQueryClient(
          <AttachmentGalleryDialog
            open
            attachments={[makeAttachment({
              file_name: 'doc.pdf',
              mime_type: 'application/pdf',
            })]}
            onClose={() => {}}
          />,
        ),
      );

      await screen.findByText('doc.pdf');
      // No zoom chrome — PDFs use the browser's native viewer which
      // owns its own zoom UI.
      expect(screen.queryByRole('button', { name: /zoom in/i })).toBeNull();
      expect(screen.queryByRole('button', { name: /zoom out/i })).toBeNull();
      expect(screen.queryByRole('button', { name: /reset zoom/i })).toBeNull();
    });
  });
});

/**
 * Drive URL rewriter — pinned here since this is now the only file
 * that uses it.
 */
describe('toDrivePreviewUrl', () => {
  it('rewrites /file/d/{ID}/view to /preview', () => {
    expect(toDrivePreviewUrl('https://drive.google.com/file/d/ABC123/view?usp=sharing'))
      .toBe('https://drive.google.com/file/d/ABC123/preview');
  });

  it('rewrites /open?id={ID} to /file/d/{ID}/preview', () => {
    expect(toDrivePreviewUrl('https://drive.google.com/open?id=XYZ789'))
      .toBe('https://drive.google.com/file/d/XYZ789/preview');
  });

  it('rewrites docs.google.com /edit to /preview', () => {
    expect(toDrivePreviewUrl('https://docs.google.com/document/d/DOC1/edit?tab=t.0'))
      .toBe('https://docs.google.com/document/d/DOC1/preview');
  });

  it('returns null for non-Drive URLs', () => {
    expect(toDrivePreviewUrl('https://www.dropbox.com/s/abc/file.pdf')).toBeNull();
    expect(toDrivePreviewUrl('https://example.com/anything')).toBeNull();
    expect(toDrivePreviewUrl('')).toBeNull();
  });

  it('matches Drive URLs regardless of domain casing', () => {
    expect(toDrivePreviewUrl('https://Drive.Google.com/file/d/CASE1/view'))
      .toBe('https://drive.google.com/file/d/CASE1/preview');
    expect(toDrivePreviewUrl('https://DRIVE.GOOGLE.COM/open?id=CASE2'))
      .toBe('https://drive.google.com/file/d/CASE2/preview');
    expect(toDrivePreviewUrl('https://Docs.Google.com/document/d/CASE3/edit'))
      .toBe('https://Docs.Google.com/document/d/CASE3/preview');
  });
});
