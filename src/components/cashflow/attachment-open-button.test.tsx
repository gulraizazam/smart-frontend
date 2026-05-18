import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const { toastErrorMock } = vi.hoisted(() => ({ toastErrorMock: vi.fn() }));
vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: toastErrorMock, info: vi.fn() },
}));

import { AttachmentOpenButton } from './attachment-open-button';

afterEach(() => {
  toastErrorMock.mockReset();
  vi.restoreAllMocks();
});

describe('AttachmentOpenButton', () => {
  it('mints a signed URL for the first id and opens it in a new tab', async () => {
    const user = userEvent.setup();
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    const fetchSignedUrl = vi
      .fn<(id: number) => Promise<{ url: string }>>()
      .mockResolvedValue({ url: 'https://r2.example/signed' });

    render(
      <AttachmentOpenButton attachmentIds={[5, 6]} count={2} fetchSignedUrl={fetchSignedUrl} />,
    );

    await user.click(screen.getByRole('button', { name: /Open 2 attachments/i }));

    await waitFor(() => expect(fetchSignedUrl).toHaveBeenCalledWith(5));
    expect(openSpy).toHaveBeenCalledWith(
      'https://r2.example/signed',
      '_blank',
      'noopener,noreferrer',
    );
  });

  it('toasts when the signed-url fetch fails', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'open').mockReturnValue(null);
    const fetchSignedUrl = vi
      .fn<(id: number) => Promise<{ url: string }>>()
      .mockRejectedValue(new Error('expired'));

    render(
      <AttachmentOpenButton attachmentIds={[9]} count={1} fetchSignedUrl={fetchSignedUrl} />,
    );

    await user.click(screen.getByRole('button', { name: /Open attachment/i }));
    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledWith('expired'));
  });
});
