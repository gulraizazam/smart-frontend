/**
 * WhatsApp new-message alerting — desktop notification + chime + tab-title
 * count. The decision/format helpers are pure (unit-tested); the
 * side-effecting bits (Notification, Web Audio, document.title) are guarded
 * so they no-op safely under SSR/tests and on platforms that lack them.
 */
import { conversationTitle, type LatestInbound } from '@/lib/whatsapp-api';

export interface NotificationContent {
  title: string;
  body: string;
}

/**
 * What to alert on, given the previously-seen inbound message id and the
 * latest one. Returns null (no alert) on first load, when there is nothing
 * new, or when the latest message id is unchanged. Anything else — including
 * the very first message arriving while the page is open (null → id) — is a
 * new message worth a notification.
 */
export function notificationFor(
  prevId: number | null,
  next: LatestInbound | null,
  isFirstLoad: boolean,
): NotificationContent | null {
  if (isFirstLoad || !next || prevId === next.message_id) return null;
  return {
    title: conversationTitle(next),
    body: next.preview?.trim() || 'Sent an attachment',
  };
}

/** Tab title with an unread-count prefix, e.g. "(3) Smart Aesthetics". 0 → base unchanged. */
export function unreadTitle(base: string, count: number): string {
  const clean = base.replace(/^\(\d+\)\s*/, '');
  return count > 0 ? `(${count}) ${clean}` : clean;
}

export function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

/** Show a desktop notification if the user has granted permission. */
export function showDesktopNotification(content: NotificationContent, onClick?: () => void): void {
  if (!notificationsSupported() || Notification.permission !== 'granted') return;
  try {
    const n = new Notification(content.title, {
      body: content.body,
      tag: 'whatsapp-inbox', // coalesce a burst of alerts into one
      icon: '/favicon.ico',
    });
    if (onClick) {
      n.onclick = () => {
        window.focus();
        onClick();
        n.close();
      };
    }
  } catch {
    /* Notification construction can throw on some platforms — non-fatal. */
  }
}

let audioCtx: AudioContext | null = null;

/** Short two-tone chime via Web Audio (no asset shipped). Best-effort. */
export function playChime(): void {
  if (typeof window === 'undefined') return;
  const Ctx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return;
  try {
    audioCtx ??= new Ctx();
    if (audioCtx.state === 'suspended') void audioCtx.resume();
    const start = audioCtx.currentTime;
    const gain = audioCtx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.15, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.4);
    gain.connect(audioCtx.destination);
    const osc = audioCtx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, start);
    osc.frequency.setValueAtTime(880, start + 0.12);
    osc.connect(gain);
    osc.start(start);
    osc.stop(start + 0.4);
  } catch {
    /* Autoplay policy or no audio device — non-fatal. */
  }
}
