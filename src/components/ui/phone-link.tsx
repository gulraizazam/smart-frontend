import { Check, Phone } from 'lucide-react';
import { cn } from '@/lib/cn';
import { highlightDigits } from '@/lib/highlight';
import { useCopyToClipboard } from '@/lib/use-copy-to-clipboard';

/**
 * Phone number display — adapts the primary action to the input device:
 *
 *   - **Touch (mobile / tablet)**: rendered as a `tel:` link so tapping
 *     opens the dialer. Calling is the primary intent on a phone.
 *   - **Desktop / mouse**: rendered as a button that copies the number
 *     to the clipboard with a brief green ✓ as success feedback. There's
 *     no dialer to launch on most desktops, so the useful action is
 *     "paste this into WhatsApp / SMS / search".
 *
 * Both elements are always rendered in the DOM; the right one is shown
 * via a `(pointer: coarse)` media query, so the switch is purely
 * presentational and has no JS/hydration cost.
 *
 * Single source of truth for "render a patient's phone number" — list
 * rows, detail headers, patient cards, dashboard tiles all use this.
 *
 * Click stops propagation by default so a copy/call click inside a
 * clickable row doesn't also fire the row's onClick (open-detail).
 */
export function PhoneLink({
  phone,
  copyValue,
  search,
  className,
  iconClassName,
  stopPropagation = true,
}: {
  phone: string;
  /** Value passed to the clipboard. Defaults to `phone` — override
   * with the raw / unformatted digits when the displayed `phone`
   * carries spaces (e.g. patient listing uses `formatPhone()` which
   * produces "0300 648 3974", but WhatsApp wants "03006483974"). */
  copyValue?: string;
  /** When provided, digits inside `phone` that match `search` get
   * highlighted via `highlightDigits` — same affordance the
   * search-aware patient cell uses. */
  search?: string;
  className?: string;
  iconClassName?: string;
  stopPropagation?: boolean;
}) {
  const { copied, copy } = useCopyToClipboard();
  const display = search ? highlightDigits(phone, search) : phone;
  const valueToCopy = copyValue ?? phone;

  return (
    <span className={cn('inline-flex items-center gap-1', className)}>
      <Phone className={cn('size-3 shrink-0 text-fg-subtle', iconClassName)} aria-hidden />
      {/* Touch devices: tel: link (call). Hidden on fine pointers. */}
      <a
        href={`tel:${phone}`}
        onClick={stopPropagation ? (e) => e.stopPropagation() : undefined}
        className="hidden tabular-nums hover:text-fg [@media(pointer:coarse)]:inline"
      >
        {display}
      </a>
      {/* Desktop: click-to-copy. Hidden on coarse pointers. */}
      <button
        type="button"
        onClick={(e) => {
          if (stopPropagation) e.stopPropagation();
          void copy(valueToCopy);
        }}
        title={copied ? 'Copied' : 'Click to copy'}
        aria-label={copied ? 'Phone number copied' : 'Copy phone number'}
        className={cn(
          'inline-flex items-center gap-0.5 tabular-nums transition-colors hover:text-fg',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
          '[@media(pointer:coarse)]:hidden',
          copied && 'text-emerald-600 hover:text-emerald-600',
        )}
      >
        <span>{display}</span>
        {copied && <Check className="size-3" aria-hidden />}
      </button>
    </span>
  );
}
