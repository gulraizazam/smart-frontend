/**
 * Display formatters — pure, no allocations beyond the result string.
 * Centralise so dashboard, tables, and KPI cards stay consistent.
 */

const numberFmt = new Intl.NumberFormat('en-US');
const compactFmt = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

export function formatNumber(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return '—';
  return numberFmt.format(n);
}

export function formatCompact(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return '—';
  return compactFmt.format(n);
}

// One formatter per currency, built lazily and reused — `formatCurrency`
// and `formatCurrencyParts` must stay in lockstep on locale/rounding, so
// they share this. (Also drops the per-call Intl allocation the old
// inline construction paid on every render.)
const currencyFmtCache = new Map<string, Intl.NumberFormat>();
function currencyFmt(currency: string): Intl.NumberFormat {
  let fmt = currencyFmtCache.get(currency);
  if (!fmt) {
    fmt = new Intl.NumberFormat('en-PK', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    });
    currencyFmtCache.set(currency, fmt);
  }
  return fmt;
}

export function formatCurrency(n: number | null | undefined, currency = 'PKR'): string {
  if (n == null || Number.isNaN(n)) return '—';
  return currencyFmt(currency).format(n);
}

/**
 * "PKR 1,234" with an explicit currency prefix and a leading minus for
 * negatives — the cash-panel display convention (deliberately the "PKR"
 * literal, not the Intl "Rs" symbol {@link formatCurrency} produces).
 * Single source for the cash flow / FDM cash panels.
 */
export function formatPkr(n: number): string {
  if (Number.isNaN(n)) return '—';
  const sign = n < 0 ? '-' : '';
  return `${sign}PKR ${Math.abs(n).toLocaleString('en-PK', { maximumFractionDigits: 0 })}`;
}

/**
 * Split a currency value into its symbol ("Rs") and the numeric text
 * ("1,234", "-500") so a caller can style them independently — e.g. a
 * small muted symbol next to a bold tabular figure. Same locale and
 * rounding as {@link formatCurrency}. Null/NaN yields an empty symbol so
 * only the em-dash placeholder renders.
 */
export function formatCurrencyParts(
  n: number | null | undefined,
  currency = 'PKR',
): { symbol: string; value: string } {
  if (n == null || Number.isNaN(n)) return { symbol: '', value: '—' };
  const parts = currencyFmt(currency).formatToParts(n);
  const symbol = parts.find((p) => p.type === 'currency')?.value ?? '';
  // Everything that isn't the symbol, minus the whitespace literal that
  // sat between symbol and number (we lay them out ourselves now).
  const value = parts
    .filter(
      (p) =>
        p.type !== 'currency' &&
        !(p.type === 'literal' && /^\s+$/.test(p.value)),
    )
    .map((p) => p.value)
    .join('');
  return { symbol, value };
}

export function formatPercent(n: number | null | undefined, fractionDigits = 1): string {
  if (n == null || Number.isNaN(n)) return '—';
  return `${n.toFixed(fractionDigits)}%`;
}

/**
 * Format a date-only value (DOB, joining date, etc.) into a short readable
 * label like "1 Jan 1996". Handles two server shapes safely:
 *
 *  • `"1996-01-01"` — date column without a time. We parse the parts and
 *    construct a local-midnight Date, so a negative-offset browser (e.g.
 *    UTC-5) doesn't render the prior day from `new Date("1996-01-01")`'s
 *    implicit UTC-midnight interpretation.
 *
 *  • `"1995-12-31T19:00:00.000000Z"` — a timestamp Laravel emits when the
 *    column is cast as a datetime. The Z is honest UTC and `new Date()`
 *    will project it into the browser's local TZ, which for a Pakistan
 *    user correctly lands on Jan 1, 1996.
 *
 * Returns "—" for empty / unparseable input so callers can pass the value
 * directly without a guard.
 */
export function formatDateOnly(input: string | Date | null | undefined): string {
  if (!input) return '—';
  if (typeof input === 'string') {
    const dateOnly = input.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (dateOnly) {
      const [, y, m, d] = dateOnly;
      const local = new Date(Number(y), Number(m) - 1, Number(d));
      return local.toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
    }
  }
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

/**
 * Short "5 Apr 26" visit-date label (day-month-year2) — the at-risk panels'
 * last/next-visit convention. Single source for the at-risk overview panel
 * and modal. (Distinct from {@link formatTableDate}'s "Apr 5, 26" cell form.)
 */
export function formatVisitDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: '2-digit' });
}

export function formatRelativeTime(input: string | Date | null | undefined): string {
  if (!input) return '';
  const date = input instanceof Date ? input : new Date(input);
  const diff = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86_400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 604_800) return `${Math.floor(diff / 86_400)}d ago`;
  return date.toLocaleDateString();
}

/**
 * Compact two-piece date for table cells. Accepts the legacy server format
 * ("April 5,2026 06:36 PM") and ISO. Returns { date, time } with no
 * whitespace inside each piece — render with nowrap so the cell is
 * guaranteed ≤2 lines regardless of column width.
 *
 * Falls back to splitting on the first space if parsing fails (e.g.
 * non-date strings like "—") so the cell never throws.
 */
export function formatTableDate(input: string | Date | null | undefined): { date: string; time: string } {
  if (!input) return { date: '—', time: '' };

  if (typeof input === 'string') {
    // Bare date-only string (YYYY-MM-DD) — a date column with no time
    // (movement/expense date, etc.). `new Date("2026-05-13")` parses as
    // UTC midnight and renders the PRIOR day in negative-offset
    // timezones; construct a LOCAL-midnight date instead (same fix
    // formatDateOnly uses). Returns no time.
    const dateOnly = input.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (dateOnly) {
      const [, y, mo, d] = dateOnly;
      const local = new Date(Number(y), Number(mo) - 1, Number(d));
      if (!Number.isNaN(local.getTime())) {
        const month = local.toLocaleString('en-US', { month: 'short' });
        return {
          date: `${month} ${local.getDate()}, ${String(local.getFullYear()).slice(2)}`,
          time: '',
        };
      }
    }
  }

  // Some APIs hand back "Apr 30, 2026 at 10:00 PM" or
  // "2026-04-06 18:26:23" — normalise both into something every JS
  // engine parses (" at " → " ", date/time space → "T").
  const normalised =
    typeof input === 'string'
      ? input.includes(' at ')
        ? input.replace(' at ', ' ')
        : /^\d{4}-\d{2}-\d{2} \d{2}:/.test(input)
          ? input.replace(' ', 'T')
          : input
      : input;

  const date = input instanceof Date ? input : new Date(normalised);
  if (Number.isNaN(date.getTime())) {
    // Server "April 5,2026 06:36 PM" — already pre-formatted; split it
    // into "April 5,2026" + "06:36 PM" and squash to "Apr 5, 26 / time".
    if (typeof input === 'string') {
      const m = input.match(/^([A-Za-z]+)\s+(\d+),(\d{4})\s+(.+)$/);
      if (m) {
        const monthShort = m[1].slice(0, 3);
        return { date: `${monthShort} ${m[2]}, ${m[3].slice(2)}`, time: m[4] };
      }
      const sp = input.indexOf(' ');
      return sp > 0 ? { date: input.slice(0, sp), time: input.slice(sp + 1) } : { date: input, time: '' };
    }
    return { date: '—', time: '' };
  }
  const day = date.getDate();
  const month = date.toLocaleString('en-US', { month: 'short' });
  const year2 = String(date.getFullYear()).slice(2);
  const time = date.toLocaleString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
  return { date: `${month} ${day}, ${year2}`, time };
}

/**
 * Format a Pakistani phone number for readability — local format, no
 * country code (per product preference; the +92 prefix added visual noise).
 *
 *   "3141150209"     → "0314 115 0209"
 *   "923141150209"   → "0314 115 0209"
 *   "+923141150209"  → "0314 115 0209"
 *
 * Falls back to the raw input if the digit count doesn't look local.
 */
export function formatPhone(raw: string | null | undefined): string {
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  const local = digits.startsWith('92')
    ? digits.slice(2)
    : digits.startsWith('0')
      ? digits.slice(1)
      : digits;
  if (local.length !== 10) return raw;
  return `0${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
}

export function initials(name: string | null | undefined): string {
  if (!name) return 'U';
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || 'U';
}
