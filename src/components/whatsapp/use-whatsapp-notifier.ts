/**
 * App-wide WhatsApp new-message notifier. Mounted once in the app chrome
 * (renders nothing). Off the single cheap unread-count poll it keeps the tab
 * title in sync with the unread count and fires a desktop notification +
 * chime whenever a new inbound message arrives — even when the crm3 tab is
 * backgrounded. This is what makes a customer message surface without anyone
 * staring at the inbox.
 */
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { usePermissions } from '@/lib/permissions';
import { useWhatsappUnreadCount } from '@/lib/whatsapp-api';
import {
  notificationFor,
  playChime,
  showDesktopNotification,
  unreadTitle,
} from '@/lib/whatsapp-notify';

export function useWhatsappNotifier(): void {
  const { has } = usePermissions();
  const enabled = has('whatsapp.inbox.view');
  const { data } = useWhatsappUnreadCount(enabled);
  const navigate = useNavigate();

  const lastIdRef = useRef<number | null>(null);
  const firstLoadRef = useRef(true);

  const latest = data?.latest ?? null;
  const count = data?.count ?? 0;

  // Tab-title unread count — visible even when the tab isn't focused.
  useEffect(() => {
    if (!enabled) return;
    const base = document.title.replace(/^\(\d+\)\s*/, '');
    document.title = unreadTitle(base, count);
    return () => {
      document.title = document.title.replace(/^\(\d+\)\s*/, '');
    };
  }, [enabled, count]);

  // Alert when a genuinely new inbound message appears.
  useEffect(() => {
    if (!enabled || data === undefined) return;

    const content = notificationFor(lastIdRef.current, latest, firstLoadRef.current);
    lastIdRef.current = latest?.message_id ?? lastIdRef.current;
    firstLoadRef.current = false;

    if (content) {
      showDesktopNotification(content, () => navigate('/whatsapp'));
      playChime();
    }
  }, [enabled, data, latest, navigate]);
}

/** Side-effect-only component for mounting the notifier in the app chrome. */
export function WhatsAppNotifier(): null {
  useWhatsappNotifier();
  return null;
}
