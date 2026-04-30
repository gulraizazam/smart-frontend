import { Fragment, type ReactNode } from 'react';

/**
 * Highlight matched substrings inside a piece of text. Returns the original
 * text with matched segments wrapped in a `<mark>` element. Used to make the
 * plans datatable visibly point at *what* the search matched (name token,
 * phone digits, plan id, etc.) instead of leaving the operator to scan.
 *
 * Two modes, picked by the `tokens` flag:
 *   - default (false) — single literal substring match, case-insensitive.
 *   - true            — split `query` on whitespace, highlight each token
 *                       independently. Matches "shahid hussain" against
 *                       "Hussain Shahid" the same way the backend FULLTEXT
 *                       search does.
 *
 * Empty text or query passes through untouched. Regex metacharacters in the
 * query are escaped before the alternation pattern is built.
 */
export function highlightMatch(
  text: string | null | undefined,
  query: string,
  options: { tokens?: boolean } = {},
): ReactNode {
  if (text == null || text === '') return text ?? null;
  const trimmed = (query ?? '').trim();
  if (trimmed === '') return text;

  const tokens = options.tokens
    ? trimmed.split(/\s+/).filter((t) => t.length > 0)
    : [trimmed];
  if (tokens.length === 0) return text;

  // Sort by length desc so longer tokens match first when alternatives
  // overlap (prevents "shah" eating the lead of "shahid").
  const sorted = [...tokens].sort((a, b) => b.length - a.length);
  const pattern = new RegExp(`(${sorted.map(escapeRegExp).join('|')})`, 'gi');

  return splitWithPattern(text, pattern);
}

/**
 * Highlight a numeric substring inside a phone-or-id value. Strips
 * non-digits from BOTH the query and the text first so `03212423100`
 * highlights `3212423100` inside the displayed phone, and `47429`
 * highlights `47429` inside `#47429`.
 *
 * Mirrors the backend `phonePrefixCandidates` logic — tries the typed
 * digits AND every plausible national/country-code-stripped variant, so
 * a partial typed prefix like `032342` highlights `32342` inside the
 * displayed canonical `3234237412`.
 */
export function highlightDigits(
  text: string | null | undefined,
  query: string,
): ReactNode {
  if (text == null || text === '') return text ?? null;
  const queryDigits = (query ?? '').replace(/\D+/g, '');
  if (queryDigits === '') return text;

  const candidates = phonePrefixCandidates(queryDigits);

  // Pick the longest candidate that actually appears in the text — that
  // way `032342` lights up the canonical `32342…` substring rather than
  // failing to find `032342…` literally.
  const sorted = [...candidates].sort((a, b) => b.length - a.length);
  for (const candidate of sorted) {
    const pattern = new RegExp(`(${escapeRegExp(candidate)})`, 'g');
    if (pattern.test(text)) {
      pattern.lastIndex = 0;
      return splitWithPattern(text, pattern);
    }
  }

  return text;
}

function phonePrefixCandidates(digits: string): string[] {
  const set = new Set<string>([digits]);
  if (digits.startsWith('0092')) set.add(digits.slice(4));
  if (digits.startsWith('092')) set.add(digits.slice(3));
  if (digits.startsWith('92')) set.add(digits.slice(2));
  if (digits.startsWith('0')) set.add(digits.slice(1));
  return [...set].filter((c) => c.length >= 3);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function splitWithPattern(text: string, pattern: RegExp): ReactNode {
  const parts = text.split(pattern);
  return (
    <>
      {parts.map((part, i) => {
        if (part === '') return <Fragment key={i} />;
        // Test on a fresh regex (split returned every other group as a match).
        const isMatch = i % 2 === 1;
        return isMatch ? (
          <mark
            key={i}
            className="rounded bg-yellow-200/80 px-0.5 text-fg"
          >
            {part}
          </mark>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        );
      })}
    </>
  );
}

/**
 * Classify a free-text search the same way the backend
 * `PlanService::classifySearchInput` does. Lets the cell renderer pick
 * which fields to highlight (and which to surface) without sniffing
 * the regex itself in JSX.
 */
export type SearchShape =
  | { type: 'patient_code'; digits: string }
  | { type: 'phone'; digits: string }
  | { type: 'short_id'; digits: string }
  | { type: 'text' }
  | { type: 'empty' };

export function classifySearch(q: string): SearchShape {
  const trimmed = (q ?? '').trim();
  if (trimmed === '') return { type: 'empty' };

  const codeMatch = /^[CcPp]-(\d+)$/.exec(trimmed);
  if (codeMatch) return { type: 'patient_code', digits: codeMatch[1] };

  const digits = trimmed.replace(/\D+/g, '');
  // Original consists only of digits + format characters → phone or id.
  if (digits !== '' && /^[\d\s+\-().]+$/.test(trimmed)) {
    // Leading `0` / `+` / `92` are phone tells — IDs never carry them.
    // Mirrors the backend `classifySearchInput` heuristic exactly so the
    // cell-highlighting and the actual filter agree on which bucket
    // matched.
    if (digits.startsWith('0') || trimmed.startsWith('+') || digits.startsWith('92')) {
      return { type: 'phone', digits };
    }
    if (digits.length >= 7) return { type: 'phone', digits };
    if (digits.length <= 6) return { type: 'short_id', digits };
  }

  return { type: 'text' };
}
