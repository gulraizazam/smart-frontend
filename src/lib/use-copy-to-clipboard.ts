import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from '@/lib/toast';

/**
 * "Copy this value, briefly flag success" — drives the click-to-copy
 * UI on `<CopyableId>` (patient C-IDs) and `<PhoneLink>` (desktop
 * phone). Returns:
 *   - `copied`: `true` for `timeoutMs` after a successful copy, then
 *     flips back to `false`.
 *   - `copy(value)`: writes to the clipboard. Falls back to a toast if
 *     the browser denies permission (Safari blocks it from non-secure
 *     contexts and from non-user-initiated handlers).
 *
 * One hook per consumer — the `copied` state is per-button, so two
 * copy targets in the same row light up independently.
 */
export function useCopyToClipboard(timeoutMs: number = 1500) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  const copy = useCallback(
    async (value: string) => {
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable');
        await navigator.clipboard.writeText(value);
        setCopied(true);
        if (timer.current !== null) window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setCopied(false), timeoutMs);
      } catch {
        toast.error('Could not copy to clipboard.');
      }
    },
    [timeoutMs],
  );

  return { copied, copy };
}
