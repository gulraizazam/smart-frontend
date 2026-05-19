import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { type CashflowAuditEntry } from '@/lib/cashflow-api';
import { cn } from '@/lib/cn';
import { ErrorBox } from '@/components/ui/error-box';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * The audit-trail timeline body, extracted so it can render BOTH inside
 * the `AuditTrailDialog` (opened from list rows) and inline at the
 * bottom of a detail drawer (movement detail). One implementation, one
 * cache key contract — callers pass the queryKey + fetcher.
 *
 * `enabled` defers the fetch until the surface is actually shown (dialog
 * open / drawer mounted with audit permission).
 */
export function AuditTrailTimeline({
  queryKey,
  fetcher,
  enabled = true,
}: {
  queryKey: readonly unknown[];
  fetcher: (signal?: AbortSignal) => Promise<CashflowAuditEntry[]>;
  enabled?: boolean;
}) {
  const query = useQuery({
    queryKey: queryKey as unknown[],
    queryFn: ({ signal }) => fetcher(signal),
    enabled,
  });

  return (
    <>
      {query.isLoading && (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      )}
      {query.error && (
        <ErrorBox>Couldn't load audit trail: {(query.error as Error).message}</ErrorBox>
      )}
      {!query.isLoading && (query.data?.length ?? 0) === 0 && (
        <p className="py-8 text-center text-[13px] text-fg-muted">No activity recorded yet.</p>
      )}
      {(query.data?.length ?? 0) > 0 && (
        <ol className="relative space-y-3 border-l border-hairline pl-4">
          {(query.data ?? []).map((entry) => (
            <li key={entry.id} className="relative">
              <span className="absolute -left-[20px] top-2 inline-block size-2 rounded-full bg-accent-cyan" aria-hidden />
              <div className="rounded-lg border border-hairline bg-surface/40 px-3 py-2">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="text-[12.5px] font-semibold text-fg">{labelAction(entry.action)}</span>
                  <span className="text-[11.5px] text-fg-muted">by {entry.user?.name ?? 'system'}</span>
                  <span className="ml-auto text-[11px] text-fg-subtle nums-tabular">
                    {formatTime(entry.created_at)}
                  </span>
                </div>
                {entry.reason && (
                  <p className="mt-1 text-[12px] italic text-fg-muted">"{entry.reason}"</p>
                )}
                <ChangeDiff action={entry.action} old={entry.old_values} next={entry.new_values} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

// Actions whose field-by-field dump is just noise — the entry created the
// row, so every column is "set to X". The header/context already shows
// the entity, and the row above shows actor + timestamp.
const CREATE_LIKE_ACTIONS = new Set(['created', 'auto_created', 'imported']);

function ChangeDiff({
  action,
  old: oldVal,
  next,
}: {
  action: string;
  old: unknown;
  next: unknown;
}) {
  const rows = useMemo(() => buildDiffRows(oldVal, next), [oldVal, next]);
  if (CREATE_LIKE_ACTIONS.has(action)) return null;
  if (rows.length === 0) return null;
  return (
    <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1 text-[11.5px]">
      {rows.map((row) => (
        <div key={row.field} className="contents">
          <dt className="font-mono text-fg-subtle">{humanizeKey(row.field)}</dt>
          <dd className="flex flex-wrap items-center gap-1.5">
            {row.kind === 'set' && (
              <>
                <span className="text-fg-subtle">set to</span>
                <ValueChip value={row.next} tone="positive" />
              </>
            )}
            {row.kind === 'cleared' && (
              <>
                <ValueChip value={row.old} tone="negative" />
                <span className="text-fg-subtle">→ cleared</span>
              </>
            )}
            {row.kind === 'changed' && (
              <>
                <ValueChip value={row.old} tone="negative" />
                <span className="text-fg-subtle" aria-hidden>→</span>
                <ValueChip value={row.next} tone="positive" />
              </>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function ValueChip({ value, tone }: { value: unknown; tone: 'positive' | 'negative' }) {
  const display = formatValue(value);
  return (
    <span
      className={cn(
        'inline-block max-w-[28ch] truncate rounded px-1.5 py-px font-mono',
        tone === 'positive'
          ? 'bg-success-soft text-success ring-1 ring-inset ring-success/20'
          : 'bg-danger-soft text-danger line-through ring-1 ring-inset ring-danger/20',
      )}
      title={display}
    >
      {display}
    </span>
  );
}

type DiffRow =
  | { field: string; kind: 'set'; next: unknown }
  | { field: string; kind: 'cleared'; old: unknown }
  | { field: string; kind: 'changed'; old: unknown; next: unknown };

function buildDiffRows(oldVal: unknown, nextVal: unknown): DiffRow[] {
  const oldObj = isPlainObject(oldVal) ? oldVal : {};
  const newObj = isPlainObject(nextVal) ? nextVal : {};
  const hidden = new Set(['updated_at', 'created_at']);
  const fields = new Set<string>([...Object.keys(oldObj), ...Object.keys(newObj)]);

  const supersededIds = new Set<string>();
  for (const f of fields) {
    if (!f.endsWith('_id')) continue;
    const rel = f.slice(0, -3);
    if (!fields.has(rel)) continue;
    const o = (oldObj as Record<string, unknown>)[rel];
    const n = (newObj as Record<string, unknown>)[rel];
    if (isPlainObject(o) || isPlainObject(n)) supersededIds.add(f);
  }

  const rows: DiffRow[] = [];
  for (const field of fields) {
    if (hidden.has(field)) continue;
    if (supersededIds.has(field)) continue;
    const o = (oldObj as Record<string, unknown>)[field];
    const n = (newObj as Record<string, unknown>)[field];
    if (sameValue(o, n)) continue;
    const oEmpty = isEmpty(o);
    const nEmpty = isEmpty(n);
    if (oEmpty && !nEmpty) rows.push({ field, kind: 'set', next: n });
    else if (!oEmpty && nEmpty) rows.push({ field, kind: 'cleared', old: o });
    else rows.push({ field, kind: 'changed', old: o, next: n });
  }
  return rows;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null && b == null) return true;
  if (typeof a !== typeof b) return false;
  if (typeof a === 'object') {
    try {
      return JSON.stringify(a) === JSON.stringify(b);
    } catch {
      return false;
    }
  }
  return false;
}

function isEmpty(v: unknown): boolean {
  return v == null || v === '' || (Array.isArray(v) && v.length === 0);
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function humanizeKey(k: string): string {
  return k
    .replace(/_id$/, '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatValue(v: unknown): string {
  if (v == null || v === '') return '∅';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') {
    if (v.length > 60) return `${v.slice(0, 57)}…`;
    return v;
  }
  if (isPlainObject(v)) {
    const name = pickName(v);
    if (name) return name;
  }
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

function pickName(o: Record<string, unknown>): string | null {
  for (const key of ['name', 'title', 'label', 'description']) {
    const v = o[key];
    if (typeof v === 'string' && v.trim()) return v;
  }
  return null;
}

function labelAction(a: string): string {
  return a.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
}
