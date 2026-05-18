import { formatCurrencyParts } from '@/lib/format';
import { cn } from '@/lib/cn';

/**
 * THE shared "quiet currency" figure for the cash-flow workspace — the
 * rail rows and the ledger header (`SheetHeader`) both render money this
 * way so they can never visually drift: a small muted symbol ("Rs")
 * baseline-aligned next to a bold tabular number, right-alignable into a
 * ledger column. Single source via `formatCurrencyParts` (one locale +
 * rounding policy) — don't hand-split a currency string again.
 *
 * Size and tone are the caller's call: pass `symbolClassName` /
 * `valueClassName` to scale it (rail ~12.5px, header ~20px) and to tint
 * the number (e.g. `text-warning` when a staff member still owes).
 * Null/NaN renders just an em dash, never an empty symbol.
 */
export function CurrencyFigure({
  amount,
  className,
  symbolClassName,
  valueClassName,
}: {
  amount: number | null | undefined;
  /** Wrapper — layout only (e.g. `min-w-[4.75rem] justify-end`). */
  className?: string;
  /** Size the muted symbol (colour/weight come from the base). */
  symbolClassName?: string;
  /** Size + tone the number (e.g. `text-[20px] text-warning`). */
  valueClassName?: string;
}) {
  const { symbol, value } = formatCurrencyParts(amount);
  return (
    <span
      className={cn(
        'inline-flex items-baseline gap-1 tabular-nums',
        className,
      )}
    >
      {symbol && (
        <span className={cn('font-normal text-fg-subtle', symbolClassName)}>
          {symbol}
        </span>
      )}
      <span className={cn('font-semibold', valueClassName)}>{value}</span>
    </span>
  );
}
