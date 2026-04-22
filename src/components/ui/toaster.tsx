import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { toast, useToasts, type ToastItem } from '@/lib/toast';

/**
 * Top-right toast stack. Rendered via `createPortal` into document.body so
 * nothing in ancestor CSS (overflow / transform / contain) can clip it,
 * and layered at z-[9999] so Radix Dialog / Dropdown portals (default z-50)
 * can never sit above it.
 *
 * Visual spec:
 *   • White card with a coloured icon badge + bold title
 *   • 2px progress bar at the bottom counting down to auto-dismiss
 *   • Hovering pauses the progress animation (CSS) — no JS timer fiddle
 */
export function Toaster() {
  const items = useToasts();

  if (typeof document === 'undefined') return null;
  if (items.length === 0) return null;

  return createPortal(
    <div
      role="region"
      aria-label="Notifications"
      className="pointer-events-none fixed right-4 top-4 z-[9999] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2.5"
    >
      {items.map((t) => (
        <ToastRow key={t.id} toast={t} />
      ))}
    </div>,
    document.body,
  );
}

/**
 * Solid-fill toast palette. The whole card is the accent colour, foreground
 * content is white. `shadow` carries a subtle tinted glow so the card lifts
 * off the background on any page theme.
 */
const TOKENS = {
  success: {
    surface: 'bg-success text-white',
    shadow:
      'shadow-[0_14px_30px_-12px_rgb(16_185_129/0.45),0_4px_12px_-4px_rgb(15_23_42/0.12)]',
    Icon: CheckCircle2,
  },
  danger: {
    surface: 'bg-danger text-white',
    shadow:
      'shadow-[0_14px_30px_-12px_rgb(239_68_68/0.45),0_4px_12px_-4px_rgb(15_23_42/0.12)]',
    Icon: AlertTriangle,
  },
  warning: {
    surface: 'bg-warning text-white',
    shadow:
      'shadow-[0_14px_30px_-12px_rgb(245_158_11/0.50),0_4px_12px_-4px_rgb(15_23_42/0.12)]',
    Icon: TriangleAlert,
  },
  info: {
    surface: 'bg-info text-white',
    shadow:
      'shadow-[0_14px_30px_-12px_rgb(6_182_212/0.45),0_4px_12px_-4px_rgb(15_23_42/0.12)]',
    Icon: Info,
  },
} as const;

function ToastRow({ toast: t }: { toast: ToastItem }) {
  const duration = t.duration ?? 3000;
  const { surface, shadow, Icon } = TOKENS[t.type];

  // JS timer mirrors the CSS countdown. Kept in sync with the bar so the
  // user's mental model ("the bar runs out → it goes away") holds.
  const remaining = useRef(duration);
  const startedAt = useRef<number | null>(null);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    startedAt.current = Date.now();
    const handle = window.setTimeout(() => toast.dismiss(t.id), remaining.current);
    return () => {
      window.clearTimeout(handle);
      if (startedAt.current != null) {
        remaining.current = Math.max(
          0,
          remaining.current - (Date.now() - startedAt.current),
        );
      }
    };
  }, [t.id, paused]);

  return (
    <div
      role={t.type === 'danger' ? 'alert' : 'status'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={cn(
        'pointer-events-auto relative overflow-hidden rounded-xl',
        surface,
        shadow,
      )}
      style={{ animation: 'toast-in 220ms cubic-bezier(0.16, 1, 0.3, 1) both' }}
    >
      <div className="flex items-center gap-3 px-3.5 py-3">
        <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-white/20 text-white ring-1 ring-inset ring-white/25">
          <Icon className="size-4" />
        </span>
        {/* Message is the only text — the colour + icon already convey
            success/danger/warning, so there's no fixed "Something went
            wrong" header (which got confusing when a red toast is used
            for a *successful* destructive action, e.g. "User deleted"). */}
        <div className="min-w-0 flex-1 text-[13px] font-medium leading-snug text-white break-words">
          {t.message}
        </div>
        <button
          type="button"
          aria-label="Dismiss"
          onClick={() => toast.dismiss(t.id)}
          className="-mr-1 inline-flex size-6 shrink-0 items-center justify-center rounded-md text-white/80 transition-colors hover:bg-white/15 hover:text-white"
        >
          <X className="size-3.5" />
        </button>
      </div>
      {/* Countdown bar — scales X from 1→0 over the toast's duration.
          Paused via CSS when the card is hovered. White-on-tint gives a
          clean contrast against the solid-colour surface. */}
      <div className="absolute bottom-0 left-0 right-0 h-[3px] bg-black/10">
        <div
          className="h-full origin-left bg-white/80"
          style={{
            animation: `toast-progress ${duration}ms linear forwards`,
            animationPlayState: paused ? 'paused' : 'running',
          }}
        />
      </div>
    </div>
  );
}

