import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import {
  conversationTitle,
  messageDayLabel,
  messageTimeLabel,
  useMarkConversationRead,
  useWhatsappConversations,
  useWhatsappReply,
  useWhatsappReplyMedia,
  useWhatsappUnreadCount,
  windowRemainingLabel,
} from './whatsapp-api';
import { api } from '@/lib/api';

vi.mock('@/lib/api', async (importActual) => {
  const actual = await importActual<typeof import('./api')>();
  return {
    ...actual,
    api: {
      get: vi.fn().mockResolvedValue({ data: [], meta: { current_page: 1, last_page: 1, total: 0 } }),
      post: vi.fn().mockResolvedValue({}),
    },
  };
});

function makeWrapper() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const spy = vi.spyOn(qc, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: qc }, children);
  return { wrapper, spy };
}

describe('conversationTitle', () => {
  it('prefers the profile name and falls back to the phone number', () => {
    expect(conversationTitle({ profile_name: 'Ayesha', wa_id: '923001234567' })).toBe('Ayesha');
    expect(conversationTitle({ profile_name: '  ', wa_id: '923001234567' })).toBe('+923001234567');
    expect(conversationTitle({ profile_name: null, wa_id: '923001234567' })).toBe('+923001234567');
  });
});

describe('windowRemainingLabel', () => {
  const now = new Date('2026-06-10T12:00:00');

  it('shows hours remaining while the window is open', () => {
    expect(windowRemainingLabel('2026-06-10 17:30:00', now)).toBe('closes in 5h');
  });

  it('shows minutes under an hour', () => {
    expect(windowRemainingLabel('2026-06-10 12:40:00', now)).toBe('closes in 40m');
  });

  it('is null when expired or unknown', () => {
    expect(windowRemainingLabel('2026-06-10 11:59:00', now)).toBeNull();
    expect(windowRemainingLabel(null, now)).toBeNull();
  });
});

describe('messageDayLabel', () => {
  const now = new Date('2026-06-10T12:00:00');

  it('labels today, yesterday, and older dates', () => {
    expect(messageDayLabel('2026-06-10 08:00:00', now)).toBe('Today');
    expect(messageDayLabel('2026-06-09 23:59:00', now)).toBe('Yesterday');
    expect(messageDayLabel('2026-04-05 10:00:00', now)).toBe('Apr 5, 26');
  });
});

describe('messageTimeLabel', () => {
  it('formats the bubble timestamp', () => {
    expect(messageTimeLabel('2026-06-10 14:05:00')).toMatch(/2:05/);
  });
});

describe('wire contracts', () => {
  it('useWhatsappConversations GETs the list (unread filter as query param)', async () => {
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useWhatsappConversations('unread'), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.get).toHaveBeenCalledWith(
      '/api/whatsapp/conversations?unread=1',
      expect.objectContaining({ raw: true }),
    );
  });

  it('useWhatsappReply POSTs the message and refreshes thread + list', async () => {
    const { wrapper, spy } = makeWrapper();
    const { result } = renderHook(() => useWhatsappReply(7), { wrapper });

    await result.current.mutateAsync('On our way!');

    expect(api.post).toHaveBeenCalledWith('/api/whatsapp/conversations/7/reply', {
      message: 'On our way!',
    });
    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith({ queryKey: ['whatsapp', 'thread', 7] });
      expect(spy).toHaveBeenCalledWith({ queryKey: ['whatsapp', 'conversations'] });
    });
  });

  it('useWhatsappUnreadCount GETs the count endpoint and exposes the latest inbound summary', async () => {
    const { wrapper } = makeWrapper();
    vi.mocked(api.get).mockResolvedValueOnce({
      count: 3,
      latest: { message_id: 9, conversation_id: 1, wa_id: '923001234567', profile_name: 'Ayesha', preview: 'Hi' },
    });

    const { result } = renderHook(() => useWhatsappUnreadCount(true), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.get).toHaveBeenCalledWith(
      '/api/whatsapp/conversations/unread-count',
      expect.anything(),
    );
    expect(result.current.data).toEqual({
      count: 3,
      latest: expect.objectContaining({ message_id: 9, preview: 'Hi' }),
    });
  });

  it('useWhatsappReplyMedia POSTs the recording as multipart and refreshes thread + list', async () => {
    const { wrapper, spy } = makeWrapper();
    const { result } = renderHook(() => useWhatsappReplyMedia(7), { wrapper });

    await result.current.mutateAsync(new Blob(['oggbytes'], { type: 'audio/ogg' }));

    expect(api.post).toHaveBeenCalledWith(
      '/api/whatsapp/conversations/7/reply-media',
      expect.any(FormData),
    );
    const form = vi.mocked(api.post).mock.calls.at(-1)?.[1] as FormData;
    expect(form.get('file')).toBeInstanceOf(File); // Blob + filename → File part
    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith({ queryKey: ['whatsapp', 'thread', 7] });
      expect(spy).toHaveBeenCalledWith({ queryKey: ['whatsapp', 'conversations'] });
    });
  });

  it('useMarkConversationRead POSTs read and refreshes list + badge count', async () => {
    const { wrapper, spy } = makeWrapper();
    const { result } = renderHook(() => useMarkConversationRead(), { wrapper });

    await result.current.mutateAsync(7);

    expect(api.post).toHaveBeenCalledWith('/api/whatsapp/conversations/7/read');
    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith({ queryKey: ['whatsapp', 'unread-count'] });
    });
  });
});
