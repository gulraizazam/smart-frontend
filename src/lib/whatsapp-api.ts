/**
 * WhatsApp inbox API client + window-state helpers.
 *
 * Transport is polling (no websockets on shared hosting): the conversation
 * list and open thread refetch on short intervals; the sidebar badge on a
 * longer one. All requests go through `api.ts` (envelope unwrap + ApiError).
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface WhatsappMessage {
  id: number;
  direction: 'inbound' | 'outbound';
  type: string;
  body: string | null;
  status: string | null;
  /** Proxy URL for inbound media (image/voice/video/document); null for text. */
  media_url: string | null;
  created_at: string;
}

/** Summary of the newest inbound message — drives the desktop notification. */
export interface LatestInbound {
  message_id: number;
  conversation_id: number;
  wa_id: string;
  profile_name: string | null;
  preview: string | null;
}

export interface WhatsappConversation {
  id: number;
  wa_id: string;
  profile_name: string | null;
  patient_id: number | null;
  last_inbound_at: string | null;
  last_read_at: string | null;
  window_open: boolean;
  window_expires_at: string | null;
  unread_count: number;
  last_message: WhatsappMessage | null;
}

interface ConversationListResponse {
  data: WhatsappConversation[];
  meta: { current_page: number; last_page: number; total: number };
}

interface ThreadResponse {
  conversation: WhatsappConversation;
  messages: WhatsappMessage[];
}

/** Display name for a conversation: profile name, else the phone number. */
export function conversationTitle(c: Pick<WhatsappConversation, 'profile_name' | 'wa_id'>): string {
  return c.profile_name?.trim() || `+${c.wa_id}`;
}

/**
 * Human label for the 24h service window. Open → "closes in 5h" (or "Xm"
 * under an hour); closed/never-opened → null (the UI shows the lock notice).
 */
export function windowRemainingLabel(windowExpiresAt: string | null, now: Date = new Date()): string | null {
  if (!windowExpiresAt) return null;
  const ms = new Date(windowExpiresAt.replace(' ', 'T')).getTime() - now.getTime();
  if (Number.isNaN(ms) || ms <= 0) return null;
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `closes in ${Math.max(minutes, 1)}m`;
  return `closes in ${Math.floor(minutes / 60)}h`;
}

/** "Today" / "Yesterday" / "Apr 5, 26" — chat date separators. */
export function messageDayLabel(createdAt: string, now: Date = new Date()): string {
  const d = new Date(createdAt.replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return createdAt;
  const day = (x: Date) => `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (day(d) === day(now)) return 'Today';
  if (day(d) === day(yesterday)) return 'Yesterday';
  const month = d.toLocaleString('en-US', { month: 'short' });
  return `${month} ${d.getDate()}, ${String(d.getFullYear()).slice(2)}`;
}

/** "14:05"-style bubble timestamp. */
export function messageTimeLabel(createdAt: string): string {
  const d = new Date(createdAt.replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

export function useWhatsappConversations(filter: 'all' | 'unread') {
  return useQuery({
    queryKey: ['whatsapp', 'conversations', filter] as const,
    queryFn: ({ signal }) =>
      api.get<ConversationListResponse>(
        `/api/whatsapp/conversations${filter === 'unread' ? '?unread=1' : ''}`,
        { raw: true, signal },
      ),
    refetchInterval: 15_000,
    // Keep polling when the tab is backgrounded — the team often works in
    // another tab/app and still needs the list to stay current.
    refetchIntervalInBackground: true,
    placeholderData: keepPreviousData,
  });
}

export function useWhatsappThread(conversationId: number | null) {
  return useQuery({
    queryKey: ['whatsapp', 'thread', conversationId] as const,
    queryFn: ({ signal }) =>
      api.get<ThreadResponse>(`/api/whatsapp/conversations/${conversationId}`, { signal }),
    enabled: conversationId != null,
    refetchInterval: 10_000,
    refetchIntervalInBackground: true,
  });
}

export interface UnreadCountResponse {
  count: number;
  latest: LatestInbound | null;
}

export function useWhatsappUnreadCount(enabled: boolean) {
  return useQuery({
    queryKey: ['whatsapp', 'unread-count'] as const,
    queryFn: ({ signal }) =>
      api.get<UnreadCountResponse>('/api/whatsapp/conversations/unread-count', { signal }),
    enabled,
    // This single cheap poll drives the sidebar badge, the tab-title count
    // AND the new-message notification, so it runs app-wide and in the
    // background. 20s keeps alerts timely without hammering the server.
    refetchInterval: 20_000,
    refetchIntervalInBackground: true,
  });
}

export function useWhatsappReply(conversationId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (message: string) =>
      api.post<WhatsappMessage>(`/api/whatsapp/conversations/${conversationId}/reply`, { message }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['whatsapp', 'thread', conversationId] });
      qc.invalidateQueries({ queryKey: ['whatsapp', 'conversations'] });
    },
  });
}

/** Send a recorded voice note (multipart upload) as a reply. */
export function useWhatsappReplyMedia(conversationId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (file: Blob) => {
      const form = new FormData();
      form.append('file', file, 'voice-note.ogg');
      return api.post<WhatsappMessage>(`/api/whatsapp/conversations/${conversationId}/reply-media`, form);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['whatsapp', 'thread', conversationId] });
      qc.invalidateQueries({ queryKey: ['whatsapp', 'conversations'] });
    },
  });
}

export function useMarkConversationRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (conversationId: number) =>
      api.post(`/api/whatsapp/conversations/${conversationId}/read`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['whatsapp', 'conversations'] });
      qc.invalidateQueries({ queryKey: ['whatsapp', 'unread-count'] });
    },
  });
}
