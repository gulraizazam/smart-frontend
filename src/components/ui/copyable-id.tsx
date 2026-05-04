import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useCopyToClipboard } from '@/lib/use-copy-to-clipboard';

/**
 * Click-to-copy ID — renders the ID as a small inline button styled
 * like text, copies the raw `value` on click, and flashes a green ✓
 * for ~1.5s as success feedback.
 *
 * Used for the "C-218250" pill on every patient row across the app
 * (PatientCell shared, Plans local PatientCell, Patients listing).
 * Pass the rendered display in `children` and the value to copy in
 * `value` — `children` can be a highlighted React node, `value` should
 * be the raw lookup id (no `C-` prefix — that's what every backend
 * accepts).
 *
 * Click stops propagation so a copy click inside a clickable row
 * doesn't also fire the row's onClick (open-detail dialog).
 */
export function CopyableId({
  value,
  ariaLabel,
  className,
  children,
}: {
  value: string;
  /** Accessible label, e.g. "Copy patient id C-218250". Defaults to
   * "Copy". */
  ariaLabel?: string;
  className?: string;
  children: ReactNode;
}) {
  const { copied, copy } = useCopyToClipboard();
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        void copy(value);
      }}
      title={copied ? 'Copied' : 'Click to copy'}
      aria-label={ariaLabel ?? 'Copy'}
      className={cn(
        'inline-flex items-center gap-0.5 rounded tabular-nums transition-colors',
        'hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
        copied && 'text-emerald-600 hover:text-emerald-600',
        className,
      )}
    >
      <span>{children}</span>
      {copied && <Check className="size-3" aria-hidden />}
    </button>
  );
}
