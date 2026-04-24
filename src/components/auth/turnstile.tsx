import { useEffect, useRef } from 'react';

/**
 * Cloudflare Turnstile widget — progressive CAPTCHA on the login form.
 *
 * The site key is provisioned server-side and sent to the SPA only when
 * the backend's `LoginCaptchaGate` decides the current IP needs a
 * challenge. We therefore don't embed the key at build time and don't
 * mount the widget unconditionally — it appears only after the server
 * tells us `captcha_required: true`.
 *
 * The Turnstile script is loaded once lazily. Subsequent mounts reuse
 * the same global; `turnstile.render` is idempotent per container.
 */

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          callback?: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: () => void;
          theme?: 'light' | 'dark' | 'auto';
        },
      ) => string;
      remove: (widgetId: string) => void;
      reset: (widgetId?: string) => void;
    };
  }
}

const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
let scriptLoadingPromise: Promise<void> | null = null;

function ensureTurnstileScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (scriptLoadingPromise) return scriptLoadingPromise;
  scriptLoadingPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src^="${SCRIPT_SRC}"]`);
    const script = existing ?? document.createElement('script');
    if (!existing) {
      script.src = `${SCRIPT_SRC}?render=explicit`;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
    script.addEventListener('load', () => resolve(), { once: true });
    script.addEventListener('error', () => reject(new Error('Failed to load Turnstile')), {
      once: true,
    });
  });
  return scriptLoadingPromise;
}

export function TurnstileChallenge({
  siteKey,
  onToken,
  onExpire,
}: {
  siteKey: string;
  onToken: (token: string) => void;
  onExpire?: () => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    ensureTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return;
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          callback: onToken,
          'expired-callback': onExpire,
          'error-callback': onExpire,
          theme: 'light',
        });
      })
      .catch(() => {
        /* surfaced by the login form as a generic fail */
      });
    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          /* widget may already be torn down by Turnstile itself */
        }
        widgetIdRef.current = null;
      }
    };
  }, [siteKey, onToken, onExpire]);

  return <div ref={containerRef} className="flex justify-center" />;
}
