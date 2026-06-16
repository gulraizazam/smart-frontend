/**
 * WhatsApp inbox API client + window-state helpers.
 *
 * Transport is polling (no websockets on shared hosting): the conversation
 * list and open thread refetch on short intervals; the sidebar badge on a
 * longer one. All requests go through `api.ts` (envelope unwrap + ApiError).
 */
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData, type QueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface WhatsappMessage {
  id: number;
  /** WhatsApp's message id — used to pin reactions onto their target bubble. */
  wamid: string | null;
  direction: 'inbound' | 'outbound';
  type: string;
  body: string | null;
  status: string | null;
  /** Proxy URL for inbound media (image/voice/video/document); null for text. */
  media_url: string | null;
  /** For a 'reaction' message, the wamid of the message it reacts to. */
  reaction_to: string | null;
  /** When this message quotes another (a reply), the quoted message's wamid. */
  reply_to: string | null;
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

/** A tag's colour — one of the shared Badge design-token variants. */
export type TagColor = 'brand' | 'accent' | 'success' | 'warning' | 'danger' | 'neutral' | 'outline';

export interface WhatsappTag {
  id: number;
  name: string;
  color: TagColor;
  is_muting: boolean;
}

export interface WhatsappConversation {
  id: number;
  wa_id: string;
  profile_name: string | null;
  patient_id: number | null;
  /** Matched CRM patient (by phone), or null when unmatched. */
  patient: { id: number; name: string } | null;
  /** Staff member handling this chat, or null when unassigned. */
  assigned_to: { id: number; name: string } | null;
  last_inbound_at: string | null;
  last_read_at: string | null;
  window_open: boolean;
  window_expires_at: string | null;
  opted_out: boolean;
  resolved: boolean;
  tags: WhatsappTag[];
  /** True when a muting tag (e.g. Spam) is applied — hidden + silenced. */
  muted: boolean;
  notes_count: number;
  unread_count: number;
  last_message: WhatsappMessage | null;
}

export interface WhatsappNote {
  id: number;
  body: string;
  author: string | null;
  created_at: string;
}

interface ConversationListResponse {
  data: WhatsappConversation[];
  meta: { current_page: number; last_page: number; total: number };
}

interface ThreadResponse {
  conversation: WhatsappConversation;
  messages: WhatsappMessage[];
  /** True when older messages exist before this first page (latest 200). */
  has_more: boolean;
  /** Full message count in the conversation — drives the "X of Y" progress. */
  total: number;
}

interface OlderMessagesResponse {
  messages: WhatsappMessage[];
  has_more: boolean;
}

/** Display name: matched patient's CRM name, else WhatsApp profile name, else the phone number. */
export function conversationTitle(
  c: Pick<WhatsappConversation, 'profile_name' | 'wa_id'> & { patient?: { name: string } | null },
): string {
  return c.patient?.name?.trim() || c.profile_name?.trim() || `+${c.wa_id}`;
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

export type ConversationFilter =
  | 'all'
  | 'unread'
  | 'mine'
  | 'unassigned'
  | 'resolved'
  | 'muted'
  | 'window_closed';

export function useWhatsappConversations(filter: ConversationFilter, search = '') {
  return useInfiniteQuery({
    queryKey: ['whatsapp', 'conversations', filter, search.trim()] as const,
    queryFn: ({ pageParam, signal }) => {
      const params = new URLSearchParams();
      // 'all' carries no flag (and the backend hides muted by default).
      if (filter !== 'all') params.set(filter, '1');
      if (search.trim()) params.set('search', search.trim());
      if (pageParam > 1) params.set('page', String(pageParam));
      const qs = params.toString();
      return api.get<ConversationListResponse>(
        `/api/whatsapp/conversations${qs ? `?${qs}` : ''}`,
        { raw: true, signal },
      );
    },
    initialPageParam: 1,
    getNextPageParam: (last) =>
      last.meta.current_page < last.meta.last_page ? last.meta.current_page + 1 : undefined,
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
    // Reopening a chat viewed seconds ago serves cached messages instantly
    // instead of flashing a spinner while the 10s poll refetches.
    staleTime: 5_000,
  });
}

/**
 * Fetch one page of OLDER messages (the 50 before `before`, the oldest message
 * currently shown). The thread query keeps polling the latest 200; the caller
 * accumulates these older pages alongside it.
 */
export function useLoadOlderMessages(conversationId: number) {
  return useMutation({
    mutationFn: (before: number) =>
      api.get<OlderMessagesResponse>(
        `/api/whatsapp/conversations/${conversationId}/older?before=${before}`,
      ),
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

export interface WhatsappHealth {
  /** False when replies are flowing but Meta has sent no webhook back — the
   *  subscription is likely down (incoming customer messages won't arrive). */
  healthy: boolean;
  last_webhook_at: string | null;
  last_outbound_at: string | null;
}

export function useWhatsappHealth(enabled: boolean) {
  return useQuery({
    queryKey: ['whatsapp', 'health'] as const,
    queryFn: ({ signal }) => api.get<WhatsappHealth>('/api/whatsapp/health', { signal }),
    enabled,
    refetchInterval: 60_000,
    refetchIntervalInBackground: true,
  });
}

export type QualityRating = 'GREEN' | 'YELLOW' | 'RED';

export interface WhatsappNumberQuality {
  /** Meta's quality rating for the sending number, or null when unknown. */
  quality_rating: QualityRating | null;
  display_phone_number: string | null;
}

export function useWhatsappNumberQuality(enabled: boolean) {
  return useQuery({
    queryKey: ['whatsapp', 'number-quality'] as const,
    queryFn: ({ signal }) => api.get<WhatsappNumberQuality>('/api/whatsapp/number-quality', { signal }),
    enabled,
    // Meta moves this on a rolling multi-day window; the backend caches it an
    // hour, so a slow client poll is plenty.
    refetchInterval: 30 * 60_000,
    staleTime: 30 * 60_000,
  });
}

/** Append a message to the cached thread, or replace one by id. */
function patchThread(
  qc: QueryClient,
  conversationId: number,
  fn: (messages: WhatsappMessage[]) => WhatsappMessage[],
): ThreadResponse | undefined {
  const key = ['whatsapp', 'thread', conversationId] as const;
  const previous = qc.getQueryData<ThreadResponse>(key);
  if (previous) {
    qc.setQueryData<ThreadResponse>(key, { ...previous, messages: fn(previous.messages) });
  }
  return previous;
}

export function useWhatsappReply(conversationId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ message, replyToWamid }: { message: string; replyToWamid?: string }) =>
      api.post<WhatsappMessage>(`/api/whatsapp/conversations/${conversationId}/reply`, {
        message,
        ...(replyToWamid ? { reply_to_wamid: replyToWamid } : {}),
      }),
    // Optimistic: show the bubble instantly instead of waiting for the POST +
    // a thread refetch (two round-trips on a slow link).
    onMutate: async ({ message, replyToWamid }) => {
      await qc.cancelQueries({ queryKey: ['whatsapp', 'thread', conversationId] });
      const tempId = -Date.now();
      const temp: WhatsappMessage = {
        id: tempId,
        wamid: null,
        direction: 'outbound',
        type: 'text',
        body: message,
        status: 'sending',
        media_url: null,
        reaction_to: null,
        reply_to: replyToWamid ?? null,
        created_at: new Date().toISOString(),
      };
      const previous = patchThread(qc, conversationId, (m) => [...m, temp]);
      return { previous, tempId };
    },
    onError: (_e, _vars, ctx) => {
      if (ctx?.previous) qc.setQueryData(['whatsapp', 'thread', conversationId], ctx.previous);
    },
    // Swap the temp bubble for the real message from the response — no extra
    // thread GET. The conversations list still refreshes for ordering.
    onSuccess: (data, _vars, ctx) => {
      patchThread(qc, conversationId, (m) => m.map((x) => (x.id === ctx?.tempId ? data : x)));
      qc.invalidateQueries({ queryKey: ['whatsapp', 'conversations'] });
    },
  });
}

/** Send media (voice note, photo, video, or document) with an optional caption. */
export function useWhatsappReplyMedia(conversationId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ file, filename, caption }: { file: Blob; filename: string; caption?: string }) => {
      const form = new FormData();
      form.append('file', file, filename);
      if (caption) form.append('caption', caption);
      return api.post<WhatsappMessage>(`/api/whatsapp/conversations/${conversationId}/reply-media`, form);
    },
    // Append the sent media straight from the response (it carries media_url)
    // instead of refetching the whole thread; the upload spinner covers the
    // wait. List refreshes for ordering/last-message.
    onSuccess: (data) => {
      patchThread(qc, conversationId, (m) => [...m, data]);
      qc.invalidateQueries({ queryKey: ['whatsapp', 'conversations'] });
    },
  });
}

/** Assign the conversation to a staff member (id) or unassign (null). */
export function useAssignConversation(conversationId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (assignedToId: number | null) =>
      api.post<WhatsappConversation>(`/api/whatsapp/conversations/${conversationId}/assign`, {
        assigned_to_id: assignedToId,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['whatsapp', 'conversations'] });
      qc.invalidateQueries({ queryKey: ['whatsapp', 'thread', conversationId] });
    },
  });
}

/** Mark a conversation resolved/done (true) or reopen it (false). */
export function useResolveConversation(conversationId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (resolved: boolean) =>
      api.post<WhatsappConversation>(`/api/whatsapp/conversations/${conversationId}/resolve`, { resolved }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['whatsapp', 'conversations'] });
      qc.invalidateQueries({ queryKey: ['whatsapp', 'thread', conversationId] });
    },
  });
}

/** Resend a failed outbound text message. */
export function useRetryMessage(conversationId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (messageId: number) =>
      api.post<WhatsappMessage>(`/api/whatsapp/conversations/${conversationId}/messages/${messageId}/retry`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['whatsapp', 'thread', conversationId] });
      qc.invalidateQueries({ queryKey: ['whatsapp', 'conversations'] });
    },
  });
}

export interface CannedReply {
  id: number;
  title: string;
  body: string;
}

export function useCannedReplies(enabled: boolean) {
  return useQuery({
    queryKey: ['whatsapp', 'canned-replies'] as const,
    queryFn: ({ signal }) => api.get<CannedReply[]>('/api/whatsapp/canned-replies', { signal }),
    enabled,
    staleTime: 60_000,
  });
}

export function useCreateCannedReply() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { title: string; body: string }) =>
      api.post<CannedReply>('/api/whatsapp/canned-replies', input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['whatsapp', 'canned-replies'] }),
  });
}

export function useUpdateCannedReply() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, title, body }: { id: number; title: string; body: string }) =>
      api.put<CannedReply>(`/api/whatsapp/canned-replies/${id}`, { title, body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['whatsapp', 'canned-replies'] }),
  });
}

export function useDeleteCannedReply() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.delete(`/api/whatsapp/canned-replies/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['whatsapp', 'canned-replies'] }),
  });
}

export function useTags(enabled: boolean) {
  return useQuery({
    queryKey: ['whatsapp', 'tags'] as const,
    queryFn: ({ signal }) => api.get<WhatsappTag[]>('/api/whatsapp/tags', { signal }),
    enabled,
    staleTime: 60_000,
  });
}

export function useCreateTag() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; color: TagColor; is_muting?: boolean }) =>
      api.post<WhatsappTag>('/api/whatsapp/tags', input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['whatsapp', 'tags'] }),
  });
}

export function useDeleteTag() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.delete(`/api/whatsapp/tags/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['whatsapp', 'tags'] });
      qc.invalidateQueries({ queryKey: ['whatsapp', 'conversations'] });
    },
  });
}

/** Apply a tag to a conversation. */
export function useTagConversation(conversationId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (tagId: number) =>
      api.post<WhatsappConversation>(`/api/whatsapp/conversations/${conversationId}/tags`, { tag_id: tagId }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['whatsapp', 'conversations'] });
      qc.invalidateQueries({ queryKey: ['whatsapp', 'thread', conversationId] });
    },
  });
}

/** Remove a tag from a conversation. */
export function useUntagConversation(conversationId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (tagId: number) =>
      api.delete(`/api/whatsapp/conversations/${conversationId}/tags/${tagId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['whatsapp', 'conversations'] });
      qc.invalidateQueries({ queryKey: ['whatsapp', 'thread', conversationId] });
    },
  });
}

export function useNotes(conversationId: number | null) {
  return useQuery({
    queryKey: ['whatsapp', 'notes', conversationId] as const,
    queryFn: ({ signal }) => api.get<WhatsappNote[]>(`/api/whatsapp/conversations/${conversationId}/notes`, { signal }),
    enabled: conversationId != null,
  });
}

export function useAddNote(conversationId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: string) =>
      api.post<WhatsappNote>(`/api/whatsapp/conversations/${conversationId}/notes`, { body }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['whatsapp', 'notes', conversationId] });
      qc.invalidateQueries({ queryKey: ['whatsapp', 'conversations'] }); // notes_count
    },
  });
}

export function useDeleteNote(conversationId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (noteId: number) =>
      api.delete(`/api/whatsapp/conversations/${conversationId}/notes/${noteId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['whatsapp', 'notes', conversationId] });
      qc.invalidateQueries({ queryKey: ['whatsapp', 'conversations'] });
    },
  });
}

export function useMarkConversationRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (conversationId: number) =>
      api.post(`/api/whatsapp/conversations/${conversationId}/read`),
    // Optimistic: clear the row's unread badge and drop it from the app-wide
    // count instantly, instead of waiting a round-trip. onSettled reconciles.
    onMutate: async (conversationId) => {
      await qc.cancelQueries({ queryKey: ['whatsapp', 'conversations'] });
      qc.setQueriesData<InfiniteData<ConversationListResponse>>(
        { queryKey: ['whatsapp', 'conversations'] },
        (data) =>
          data && {
            ...data,
            pages: data.pages.map((p) => ({
              ...p,
              data: p.data.map((c) => (c.id === conversationId ? { ...c, unread_count: 0 } : c)),
            })),
          },
      );
      qc.setQueryData<UnreadCountResponse>(['whatsapp', 'unread-count'], (u) =>
        u ? { ...u, count: Math.max(0, u.count - 1) } : u,
      );
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['whatsapp', 'conversations'] });
      qc.invalidateQueries({ queryKey: ['whatsapp', 'unread-count'] });
    },
  });
}

/** Show the customer a "typing…" indicator while an agent composes. Fire-and-
 *  forget — it auto-clears after ~25s or when we send. */
export function useWhatsappTyping(conversationId: number) {
  return useMutation({
    mutationFn: () => api.post(`/api/whatsapp/conversations/${conversationId}/typing`),
  });
}

/** React to one of the customer's messages with an emoji (an agent 👍). */
export function useWhatsappReact(conversationId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ wamid, emoji }: { wamid: string; emoji: string }) =>
      api.post<WhatsappMessage>(`/api/whatsapp/conversations/${conversationId}/react`, {
        wamid,
        emoji,
      }),
    // Append the stored reaction so it pins onto the target bubble immediately.
    onSuccess: (data) => {
      patchThread(qc, conversationId, (m) => [...m, data]);
    },
  });
}

/** Re-flag a conversation as unread (a manual "come back to this" marker). */
export function useMarkConversationUnread() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (conversationId: number) =>
      api.post(`/api/whatsapp/conversations/${conversationId}/unread`),
    // Optimistic: show the row's unread badge + bump the app-wide count instantly.
    onMutate: async (conversationId) => {
      await qc.cancelQueries({ queryKey: ['whatsapp', 'conversations'] });
      qc.setQueriesData<InfiniteData<ConversationListResponse>>(
        { queryKey: ['whatsapp', 'conversations'] },
        (data) =>
          data && {
            ...data,
            pages: data.pages.map((p) => ({
              ...p,
              data: p.data.map((c) =>
                c.id === conversationId ? { ...c, unread_count: Math.max(1, c.unread_count) } : c,
              ),
            })),
          },
      );
      qc.setQueryData<UnreadCountResponse>(['whatsapp', 'unread-count'], (u) =>
        u ? { ...u, count: u.count + 1 } : u,
      );
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['whatsapp', 'conversations'] });
      qc.invalidateQueries({ queryKey: ['whatsapp', 'unread-count'] });
    },
  });
}
