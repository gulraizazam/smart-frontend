import { useState } from 'react';
import { AlertTriangle, Calendar, FileText, UserMinus, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { ActionQueueItem } from '@/lib/management-dashboard/practitioners/derive';

/**
 * Inbox panel — Linear-style alert queue. Each card is one signal firing
 * on one practitioner; severity tints the left rail. Manager works the
 * queue top-to-bottom. Snooze is local-only (in-memory) — page reload
 * brings back any unresolved alerts. Actions wire to the drawer.
 */
export function InboxPanel({
  items,
  onOpenDoctor,
  onAction,
}: {
  items: ActionQueueItem[];
  onOpenDoctor: (id: number) => void;
  onAction: (item: ActionQueueItem, kind: 'view' | 'schedule' | 'reassign' | 'open_at_risk') => void;
}) {
  const [snoozed, setSnoozed] = useState<Set<string>>(new Set());

  const visible = items.filter((i) => !snoozed.has(i.id));

  return (
    <section className="flex h-full flex-col rounded-lg border border-hairline/60 bg-elevated">
      <header className="flex items-center justify-between border-b border-hairline/60 px-3 py-2">
        <h3 className="text-[12.5px] font-semibold tracking-tight text-fg">
          Action Queue
        </h3>
        <span
          className={cn(
            'rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums',
            visible.length === 0 && 'bg-emerald-50 text-emerald-700',
            visible.length > 0 && visible.length <= 3 && 'bg-amber-50 text-amber-700',
            visible.length > 3 && 'bg-rose-50 text-rose-700',
          )}
        >
          {visible.length}
        </span>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {visible.length === 0 ? (
          <div className="flex h-full items-center justify-center px-4 py-10 text-center text-[12.5px] text-fg-subtle">
            All clear — nothing needs your attention right now.
          </div>
        ) : (
          <ul className="space-y-1.5">
            {visible.map((item) => (
              <li key={item.id}>
                <AlertCard
                  item={item}
                  onDismiss={() => setSnoozed((prev) => new Set(prev).add(item.id))}
                  onOpenDoctor={() => onOpenDoctor(item.doctor_id)}
                  onAction={(kind) => onAction(item, kind)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function AlertCard({
  item,
  onDismiss,
  onOpenDoctor,
  onAction,
}: {
  item: ActionQueueItem;
  onDismiss: () => void;
  onOpenDoctor: () => void;
  onAction: (kind: 'view' | 'schedule' | 'reassign' | 'open_at_risk') => void;
}) {
  const railClass =
    item.severity === 'critical'
      ? 'bg-rose-500'
      : item.severity === 'warning'
        ? 'bg-amber-400'
        : 'bg-slate-300';

  const Icon =
    item.kind === 'feedback_drop'
      ? AlertTriangle
      : item.kind === 'low_util'
        ? UserMinus
        : item.kind === 'at_risk_count'
          ? AlertTriangle
          : FileText;

  return (
    <div className="group relative flex gap-2 rounded-md bg-surface/60 p-2 ring-1 ring-inset ring-hairline transition-colors hover:bg-surface">
      <span className={cn('w-0.5 shrink-0 rounded-full', railClass)} aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <button
            type="button"
            onClick={onOpenDoctor}
            className="truncate text-[12.5px] font-semibold text-fg hover:underline"
          >
            {item.doctor_name}
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="shrink-0 rounded p-0.5 text-fg-subtle opacity-0 transition-opacity hover:bg-elevated hover:text-fg group-hover:opacity-100"
            aria-label="Dismiss alert"
          >
            <X className="size-3" />
          </button>
        </div>
        <div className="mt-0.5 flex items-start gap-1 text-[11.5px] text-fg-muted">
          <Icon className="mt-px size-3 shrink-0 text-fg-subtle" />
          <span className="leading-snug">{item.detail}</span>
        </div>
        <div className="mt-1.5 flex flex-wrap gap-1">
          {actionsForKind(item.kind).map((a) => (
            <button
              key={a.kind}
              type="button"
              onClick={() => onAction(a.kind)}
              className="inline-flex items-center gap-1 rounded-full bg-elevated px-2 py-0.5 text-[10.5px] font-medium text-fg ring-1 ring-inset ring-hairline transition-colors hover:bg-fg hover:text-elevated"
            >
              {a.icon ? <a.icon className="size-2.5" /> : null}
              {a.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function actionsForKind(kind: ActionQueueItem['kind']): Array<{
  kind: 'view' | 'schedule' | 'reassign' | 'open_at_risk';
  label: string;
  icon?: typeof Calendar;
}> {
  switch (kind) {
    case 'feedback_drop':
      return [
        { kind: 'schedule', label: 'Schedule 1:1', icon: Calendar },
        { kind: 'view', label: 'View profile' },
      ];
    case 'low_util':
      return [
        { kind: 'reassign', label: 'Reassign cases', icon: UserMinus },
        { kind: 'view', label: 'View profile' },
      ];
    case 'at_risk_count':
      return [
        { kind: 'open_at_risk', label: 'Open at-risk list', icon: FileText },
        { kind: 'view', label: 'View profile' },
      ];
    case 'trend_down':
      return [
        { kind: 'schedule', label: 'Schedule review', icon: Calendar },
        { kind: 'view', label: 'View profile' },
      ];
  }
}
