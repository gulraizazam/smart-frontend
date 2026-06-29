/**
 * Unread-conversation count for the sidebar's WhatsApp entry. Polls the
 * lightweight count endpoint (60s) only when the user can view the inbox;
 * renders nothing at zero so the sidebar stays quiet by default.
 */
import { usePermissions } from '@/lib/permissions';
import { useWhatsappUnreadCount } from '@/lib/whatsapp-api';

export function WhatsAppNavBadge() {
  const { has } = usePermissions();
  const { data } = useWhatsappUnreadCount(has('whatsapp.inbox.view'));

  if (!data || data.count <= 0) return null;

  return (
    <span
      aria-label={`${data.count} unread WhatsApp conversations`}
      className="ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-accent-cyan px-1.5 py-0.5 text-11 font-semibold leading-none text-brand-navy nums-tabular"
    >
      {data.count > 99 ? '99+' : data.count}
    </span>
  );
}
