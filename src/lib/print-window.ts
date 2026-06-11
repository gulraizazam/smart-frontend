import { toast } from '@/lib/toast';

/**
 * Open one of the SPA's printable routes (`…/print?auto=1`) in a new tab,
 * toasting only when the browser actually blocked it.
 *
 * Deliberately NO `noopener` feature: per the HTML spec `window.open()`
 * returns `null` whenever `noopener` is set — even when the tab opened
 * fine — so any popup-blocked check after it misfires on every successful
 * print (a "Popup blocked" toast sitting next to an open print dialog).
 * The print routes are same-origin SPA pages, so keeping the opener is
 * safe, and it's what the save-flow's pre-opened blank tab already does.
 */
export function openPrintWindow(url: string): Window | null {
  const popup = window.open(url, '_blank');
  if (!popup) {
    toast.error('Popup blocked. Allow popups for this site to print.');
  }
  return popup;
}
