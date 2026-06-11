import { describe, it, expect, vi, afterEach } from 'vitest';

/**
 * Pins the popup-blocked false-positive fix (2026-06-11).
 *
 * The reprint/print paths used `window.open(url, '_blank', 'noopener')`
 * and treated a `null` return as "popup blocked". But per the HTML spec,
 * `window.open()` returns `null` whenever `noopener` is in the features
 * string — even when the tab opened fine — so every successful print
 * showed a "Popup blocked" toast (seen right after cancelling the print
 * dialog). The window.open stub below emulates that real browser
 * contract, so re-adding `noopener` turns the first test red.
 */

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { openPrintWindow } from './print-window';
import { toast } from '@/lib/toast';

/** Emulates the spec: `noopener` in features → null, even on success. */
function stubBrowserOpen(fake: Window | null) {
  return vi.spyOn(window, 'open').mockImplementation(
    (_url?: string | URL, _target?: string, features?: string) =>
      features?.includes('noopener') ? null : fake,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('openPrintWindow', () => {
  it('returns the tab handle and shows NO popup-blocked toast when the tab opens', () => {
    const fake = {} as Window;
    const openSpy = stubBrowserOpen(fake);

    const result = openPrintWindow('/treatments/1/invoice/print?auto=1');

    expect(openSpy).toHaveBeenCalledWith('/treatments/1/invoice/print?auto=1', '_blank');
    expect(result).toBe(fake);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('toasts and returns null when the browser genuinely blocks the popup', () => {
    stubBrowserOpen(null);

    const result = openPrintWindow('/treatments/1/invoice/print?auto=1');

    expect(result).toBeNull();
    expect(toast.error).toHaveBeenCalledWith(
      'Popup blocked. Allow popups for this site to print.',
    );
  });
});
