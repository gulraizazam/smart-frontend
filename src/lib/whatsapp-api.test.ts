import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import {
  conversationTitle,
  messageDayLabel,
  messageTimeLabel,
  useAssignConversation,
  useCannedReplies,
  useCreateCannedReply,
  useUpdateCannedReply,
  useDeleteCannedReply,
  useMarkConversationRead,
  useMarkConversationUnread,
  useWhatsappTyping,
  useWhatsappReact,
  useLoadOlderMessages,
  useResolveConversation,
  useRetryMessage,
  useCreateTag,
  useDeleteTag,
  useTagConversation,
  useUntagConversation,
  useWhatsappConversations,
  useWhatsappHealth,
  useWhatsappNumberQuality,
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
      put: vi.fn().mockResolvedValue({}),
      delete: vi.fn().mockResolvedValue({}),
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
  return { wrapper, spy, qc };
}

describe('conversationTitle', () => {
  it('prefers the profile name and falls back to the phone number', () => {
    expect(conversationTitle({ profile_name: 'Ayesha', wa_id: '923001234567' })).toBe('Ayesha');
    expect(conversationTitle({ profile_name: '  ', wa_id: '923001234567' })).toBe('+923001234567');
    expect(conversationTitle({ profile_name: null, wa_id: '923001234567' })).toBe('+923001234567');
  });

  it('prefers the matched patient name over the profile name and phone', () => {
    expect(conversationTitle({ profile_name: 'wa name', wa_id: '923001234567', patient: { name: 'Bilal Ahmed' } })).toBe('Bilal Ahmed');
    expect(conversationTitle({ profile_name: 'wa name', wa_id: '923001234567', patient: null })).toBe('wa name');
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

  it('useWhatsappConversations builds the resolved + search query params', async () => {
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useWhatsappConversations('resolved', 'zara'), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.get).toHaveBeenCalledWith(
      '/api/whatsapp/conversations?resolved=1&search=zara',
      expect.objectContaining({ raw: true }),
    );
  });

  it('useWhatsappConversations sends the window_closed filter', async () => {
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useWhatsappConversations('window_closed'), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.get).toHaveBeenCalledWith(
      '/api/whatsapp/conversations?window_closed=1',
      expect.objectContaining({ raw: true }),
    );
  });

  it('useWhatsappConversations fetches the next page when more pages exist', async () => {
    (api.get as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: [], meta: { current_page: 1, last_page: 2, total: 60 },
    });
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useWhatsappConversations('all'), { wrapper });

    await waitFor(() => expect(result.current.hasNextPage).toBe(true));
    result.current.fetchNextPage();

    // Page 2 carries the ?page=2 param (page 1 omits it).
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith('/api/whatsapp/conversations?page=2', expect.objectContaining({ raw: true })),
    );
  });

  it('useWhatsappHealth GETs the health endpoint', async () => {
    (api.get as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ healthy: true, last_webhook_at: null, last_outbound_at: null });
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useWhatsappHealth(true), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.get).toHaveBeenCalledWith('/api/whatsapp/health', expect.objectContaining({}));
  });

  it('useWhatsappNumberQuality GETs the number-quality endpoint', async () => {
    (api.get as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ quality_rating: 'GREEN', display_phone_number: '+92 311 1113366' });
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useWhatsappNumberQuality(true), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.get).toHaveBeenCalledWith('/api/whatsapp/number-quality', expect.objectContaining({}));
  });

  it('useResolveConversation POSTs the flag and refreshes list + thread', async () => {
    const { wrapper, spy } = makeWrapper();
    const { result } = renderHook(() => useResolveConversation(7), { wrapper });

    await result.current.mutateAsync(true);

    expect(api.post).toHaveBeenCalledWith('/api/whatsapp/conversations/7/resolve', { resolved: true });
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['whatsapp', 'conversations'] }));
  });

  it('useRetryMessage POSTs to the message retry endpoint', async () => {
    const { wrapper, spy } = makeWrapper();
    const { result } = renderHook(() => useRetryMessage(7), { wrapper });

    await result.current.mutateAsync(99);

    expect(api.post).toHaveBeenCalledWith('/api/whatsapp/conversations/7/messages/99/retry');
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['whatsapp', 'thread', 7] }));
  });

  it('useWhatsappReply optimistically inserts the bubble, swaps in the response, and refreshes the list (no thread refetch)', async () => {
    const { wrapper, spy, qc } = makeWrapper();
    qc.setQueryData(['whatsapp', 'thread', 7], { conversation: { id: 7 }, messages: [] });
    vi.mocked(api.post).mockResolvedValueOnce({
      id: 55, wamid: 'wamid.55', direction: 'outbound', type: 'text', body: 'On our way!', status: 'accepted', media_url: null, reaction_to: null, reply_to: null, created_at: '2026-06-15 12:00:00',
    });

    const { result } = renderHook(() => useWhatsappReply(7), { wrapper });
    await result.current.mutateAsync({ message: 'On our way!' });

    expect(api.post).toHaveBeenCalledWith('/api/whatsapp/conversations/7/reply', { message: 'On our way!' });
    // (no reply_to_wamid key when it's a plain reply)
    // The real message from the response lands in the thread cache directly.
    await waitFor(() => {
      const thread = qc.getQueryData(['whatsapp', 'thread', 7]) as { messages: Array<{ id: number }> };
      expect(thread.messages.some((m) => m.id === 55)).toBe(true);
    });
    expect(spy).toHaveBeenCalledWith({ queryKey: ['whatsapp', 'conversations'] });
    // Thread is updated in-place, NOT invalidated (no extra GET).
    expect(spy).not.toHaveBeenCalledWith({ queryKey: ['whatsapp', 'thread', 7] });
  });

  it('useWhatsappReply rolls the optimistic bubble back when the send fails', async () => {
    const { wrapper, qc } = makeWrapper();
    qc.setQueryData(['whatsapp', 'thread', 7], { conversation: { id: 7 }, messages: [] });
    vi.mocked(api.post).mockRejectedValueOnce(new Error('boom'));

    const { result } = renderHook(() => useWhatsappReply(7), { wrapper });
    await result.current.mutateAsync({ message: 'On our way!' }).catch(() => {});

    const thread = qc.getQueryData(['whatsapp', 'thread', 7]) as { messages: unknown[] };
    expect(thread.messages).toHaveLength(0); // optimistic insert rolled back
  });

  it('useWhatsappReply passes reply_to_wamid when quoting a message', async () => {
    const { wrapper, qc } = makeWrapper();
    qc.setQueryData(['whatsapp', 'thread', 7], { conversation: { id: 7 }, messages: [] });
    vi.mocked(api.post).mockResolvedValueOnce({
      id: 56, wamid: 'wamid.56', direction: 'outbound', type: 'text', body: 'Yes, 5pm', status: 'accepted',
      media_url: null, reaction_to: null, reply_to: 'wamid.IN9', created_at: '2026-06-15 12:00:00',
    });

    const { result } = renderHook(() => useWhatsappReply(7), { wrapper });
    await result.current.mutateAsync({ message: 'Yes, 5pm', replyToWamid: 'wamid.IN9' });

    expect(api.post).toHaveBeenCalledWith('/api/whatsapp/conversations/7/reply', {
      message: 'Yes, 5pm',
      reply_to_wamid: 'wamid.IN9',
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

  it('useWhatsappReplyMedia POSTs multipart and appends the sent media from the response', async () => {
    const { wrapper, spy, qc } = makeWrapper();
    qc.setQueryData(['whatsapp', 'thread', 7], { conversation: { id: 7 }, messages: [] });
    vi.mocked(api.post).mockResolvedValueOnce({
      id: 77, wamid: 'wamid.77', direction: 'outbound', type: 'image', body: 'June offers', status: 'accepted',
      media_url: '/api/whatsapp/conversations/7/media/77', reaction_to: null, reply_to: null, created_at: '2026-06-15 12:00:00',
    });

    const { result } = renderHook(() => useWhatsappReplyMedia(7), { wrapper });
    await result.current.mutateAsync({
      file: new Blob(['imgbytes'], { type: 'image/jpeg' }),
      filename: 'offer.jpg',
      caption: 'June offers',
    });

    expect(api.post).toHaveBeenCalledWith('/api/whatsapp/conversations/7/reply-media', expect.any(FormData));
    const form = vi.mocked(api.post).mock.calls.at(-1)?.[1] as FormData;
    expect(form.get('file')).toBeInstanceOf(File); // Blob + filename → File part
    expect(form.get('caption')).toBe('June offers');
    // The sent media (with media_url) is appended straight from the response.
    await waitFor(() => {
      const thread = qc.getQueryData(['whatsapp', 'thread', 7]) as { messages: Array<{ id: number }> };
      expect(thread.messages.some((m) => m.id === 77)).toBe(true);
    });
    expect(spy).toHaveBeenCalledWith({ queryKey: ['whatsapp', 'conversations'] });
  });

  it('useAssignConversation POSTs the assignee and refreshes list + thread', async () => {
    const { wrapper, spy } = makeWrapper();
    const { result } = renderHook(() => useAssignConversation(7), { wrapper });

    await result.current.mutateAsync(42);

    expect(api.post).toHaveBeenCalledWith('/api/whatsapp/conversations/7/assign', { assigned_to_id: 42 });
    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith({ queryKey: ['whatsapp', 'conversations'] });
      expect(spy).toHaveBeenCalledWith({ queryKey: ['whatsapp', 'thread', 7] });
    });
  });

  it('useCannedReplies GETs the canned-replies endpoint', async () => {
    const { wrapper } = makeWrapper();
    vi.mocked(api.get).mockResolvedValueOnce([{ id: 1, title: 'Prices', body: 'x' }]);
    const { result } = renderHook(() => useCannedReplies(true), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.get).toHaveBeenCalledWith('/api/whatsapp/canned-replies', expect.anything());
  });

  it('useCreateCannedReply POSTs the reply and useDeleteCannedReply DELETEs it', async () => {
    const { wrapper, spy } = makeWrapper();
    const create = renderHook(() => useCreateCannedReply(), { wrapper });
    await create.result.current.mutateAsync({ title: 'Hours', body: '10–10' });
    expect(api.post).toHaveBeenCalledWith('/api/whatsapp/canned-replies', { title: 'Hours', body: '10–10' });

    const edit = renderHook(() => useUpdateCannedReply(), { wrapper });
    await edit.result.current.mutateAsync({ id: 5, title: 'Open hours', body: '10am–10pm' });
    expect(api.put).toHaveBeenCalledWith('/api/whatsapp/canned-replies/5', { title: 'Open hours', body: '10am–10pm' });

    const del = renderHook(() => useDeleteCannedReply(), { wrapper });
    await del.result.current.mutateAsync(5);
    expect(api.delete).toHaveBeenCalledWith('/api/whatsapp/canned-replies/5');
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['whatsapp', 'canned-replies'] }));
  });

  it('tag conversation POSTs and untag DELETEs, refreshing the list', async () => {
    const { wrapper, spy } = makeWrapper();
    const tagConv = renderHook(() => useTagConversation(7), { wrapper });
    await tagConv.result.current.mutateAsync(5);
    expect(api.post).toHaveBeenCalledWith('/api/whatsapp/conversations/7/tags', { tag_id: 5 });

    const untag = renderHook(() => useUntagConversation(7), { wrapper });
    await untag.result.current.mutateAsync(5);
    expect(api.delete).toHaveBeenCalledWith('/api/whatsapp/conversations/7/tags/5');
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['whatsapp', 'conversations'] }));
  });

  it('useCreateTag POSTs and useDeleteTag DELETEs a tag definition', async () => {
    const { wrapper } = makeWrapper();
    const create = renderHook(() => useCreateTag(), { wrapper });
    await create.result.current.mutateAsync({ name: 'Hot lead', color: 'warning', is_muting: false });
    expect(api.post).toHaveBeenCalledWith('/api/whatsapp/tags', { name: 'Hot lead', color: 'warning', is_muting: false });

    const del = renderHook(() => useDeleteTag(), { wrapper });
    await del.result.current.mutateAsync(3);
    expect(api.delete).toHaveBeenCalledWith('/api/whatsapp/tags/3');
  });

  it('useMarkConversationRead optimistically clears the row badge + drops the count, then reconciles', async () => {
    const { wrapper, spy, qc } = makeWrapper();
    qc.setQueryData(['whatsapp', 'conversations', 'all', ''], {
      pages: [{ data: [{ id: 7, unread_count: 3 }], meta: { current_page: 1, last_page: 1, total: 1 } }],
      pageParams: [1],
    });
    qc.setQueryData(['whatsapp', 'unread-count'], { count: 5, latest: null });

    const { result } = renderHook(() => useMarkConversationRead(), { wrapper });
    await result.current.mutateAsync(7);

    expect(api.post).toHaveBeenCalledWith('/api/whatsapp/conversations/7/read');
    // Optimistic: the row's badge is zeroed and the app-wide count dropped by 1.
    const list = qc.getQueryData(['whatsapp', 'conversations', 'all', '']) as { pages: Array<{ data: Array<{ unread_count: number }> }> };
    expect(list.pages[0].data[0].unread_count).toBe(0);
    expect((qc.getQueryData(['whatsapp', 'unread-count']) as { count: number }).count).toBe(4);
    // onSettled reconciles with the server.
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['whatsapp', 'unread-count'] }));
  });

  it('useWhatsappTyping POSTs to the typing endpoint', async () => {
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useWhatsappTyping(7), { wrapper });
    await result.current.mutateAsync();
    expect(api.post).toHaveBeenCalledWith('/api/whatsapp/conversations/7/typing');
  });

  it('useLoadOlderMessages GETs the older page before a cursor', async () => {
    const { wrapper } = makeWrapper();
    vi.mocked(api.get).mockResolvedValueOnce({ messages: [], has_more: false });
    const { result } = renderHook(() => useLoadOlderMessages(7), { wrapper });
    await result.current.mutateAsync(200);
    expect(api.get).toHaveBeenCalledWith('/api/whatsapp/conversations/7/older?before=200');
  });

  it('useWhatsappReact POSTs the emoji + target wamid and appends the reaction to the thread', async () => {
    const { wrapper, qc } = makeWrapper();
    qc.setQueryData(['whatsapp', 'thread', 7], { conversation: { id: 7 }, messages: [] });
    vi.mocked(api.post).mockResolvedValueOnce({
      id: 99, wamid: 'wamid.R1', direction: 'outbound', type: 'reaction', body: '👍',
      status: 'accepted', media_url: null, reaction_to: 'wamid.IN1', created_at: '2026-06-15 12:00:00',
    });

    const { result } = renderHook(() => useWhatsappReact(7), { wrapper });
    await result.current.mutateAsync({ wamid: 'wamid.IN1', emoji: '👍' });

    expect(api.post).toHaveBeenCalledWith('/api/whatsapp/conversations/7/react', {
      wamid: 'wamid.IN1',
      emoji: '👍',
    });
    await waitFor(() => {
      const thread = qc.getQueryData(['whatsapp', 'thread', 7]) as { messages: { id: number }[] };
      expect(thread.messages.map((m) => m.id)).toContain(99);
    });
  });

  it('useMarkConversationUnread optimistically re-flags the row + bumps the count', async () => {
    const { wrapper, spy, qc } = makeWrapper();
    qc.setQueryData(['whatsapp', 'conversations', 'all', ''], {
      pages: [{ data: [{ id: 7, unread_count: 0 }], meta: { current_page: 1, last_page: 1, total: 1 } }],
      pageParams: [1],
    });
    qc.setQueryData(['whatsapp', 'unread-count'], { count: 2, latest: null });

    const { result } = renderHook(() => useMarkConversationUnread(), { wrapper });
    await result.current.mutateAsync(7);

    expect(api.post).toHaveBeenCalledWith('/api/whatsapp/conversations/7/unread');
    // Optimistic: the row shows unread again and the app-wide count goes up by 1.
    const list = qc.getQueryData(['whatsapp', 'conversations', 'all', '']) as { pages: Array<{ data: Array<{ unread_count: number }> }> };
    expect(list.pages[0].data[0].unread_count).toBe(1);
    expect((qc.getQueryData(['whatsapp', 'unread-count']) as { count: number }).count).toBe(3);
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['whatsapp', 'unread-count'] }));
  });
});
