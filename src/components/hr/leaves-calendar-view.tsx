import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { LeavesCalendarResponse } from './leave-types';

/**
 * Month-scoped leaves calendar — fed from
 *   GET /api/hr/leave-applications/calendar?month=M&year=Y
 *
 * Shows pending + approved leaves as status-coloured chips on each day.
 * Keeps the same visual weight as the list table so switching tabs doesn't
 * feel jarring.
 */
interface Props {
  month: number;
  year: number;
  onMonthChange: (next: { month: number; year: number }) => void;
  onDayClick?: (date: string) => void;
  onItemClick?: (applicationId: number) => void;
}

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function LeavesCalendarView({ month, year, onMonthChange, onItemClick }: Props) {
  const calendar = useQuery({
    queryKey: ['hr-leaves', 'calendar', year, month],
    queryFn: () =>
      api.get<LeavesCalendarResponse>(
        `/api/hr/leave-applications/calendar?month=${month}&year=${year}`,
      ),
    placeholderData: (prev) => prev,
  });

  const items = calendar.data?.items ?? [];

  const grid = useMemo(() => buildMonthGrid(year, month, items), [year, month, items]);

  const monthLabel = new Date(year, month - 1, 1).toLocaleString(undefined, {
    month: 'long',
    year: 'numeric',
  });

  const step = (delta: number) => {
    const target = new Date(year, month - 1 + delta, 1);
    onMonthChange({ month: target.getMonth() + 1, year: target.getFullYear() });
  };

  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-hairline px-4 py-3">
        <div className="flex items-center gap-1.5">
          <Button variant="secondary" size="sm" onClick={() => step(-1)} aria-label="Previous month">
            <ChevronLeft className="size-3.5" />
          </Button>
          <Button variant="secondary" size="sm" onClick={() => step(1)} aria-label="Next month">
            <ChevronRight className="size-3.5" />
          </Button>
        </div>
        <div className="flex-1 text-center">
          <div className="text-[13px] font-semibold text-fg">{monthLabel}</div>
          <div className="mt-0.5 inline-flex items-center gap-3 text-[11px] text-fg-subtle">
            <span className="inline-flex items-center gap-1">
              <span className="size-2 rounded-full bg-warning" /> Pending
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="size-2 rounded-full bg-success" /> Approved
            </span>
          </div>
        </div>
        <div className="w-[140px]" aria-hidden />
      </div>

      {calendar.isLoading && !calendar.data ? (
        <div className="flex items-center justify-center py-12 text-fg-muted text-[13px]">
          <Loader2 className="size-4 animate-spin mr-2" /> Loading…
        </div>
      ) : (
        <div className="grid grid-cols-7 divide-x divide-hairline/60 border-b border-hairline bg-surface/50">
          {WEEKDAY_LABELS.map((d) => (
            <div
              key={d}
              className="px-2 py-1.5 text-center text-[11px] font-semibold uppercase tracking-wide text-fg-subtle"
            >
              {d}
            </div>
          ))}
        </div>
      )}

      {!calendar.isLoading || calendar.data ? (
        <div className="grid grid-cols-7 divide-x divide-hairline/60">
          {grid.map((cell, i) => {
            const isCurrentMonth = cell.month === month;
            return (
              <div
                key={i}
                className={cn(
                  'min-h-[96px] border-b border-hairline/60 p-1.5',
                  !isCurrentMonth && 'bg-surface/30 text-fg-subtle',
                )}
              >
                <div
                  className={cn(
                    'mb-1 text-[11px] nums-tabular',
                    cell.isToday && 'inline-flex size-5 items-center justify-center rounded-full bg-accent-cyan text-white font-semibold',
                    !cell.isToday && 'text-fg-subtle',
                  )}
                >
                  {cell.day}
                </div>
                <div className="space-y-1">
                  {cell.items.slice(0, 3).map((item) => (
                    <button
                      key={`${item.id}-${cell.day}`}
                      type="button"
                      onClick={() => onItemClick?.(item.id)}
                      className={cn(
                        'flex w-full items-center gap-1 rounded px-1 py-0.5 text-[10.5px] text-left transition-colors hover:brightness-110',
                        item.status === 'approved'
                          ? 'bg-success-soft text-success'
                          : 'bg-warning-soft text-warning',
                      )}
                    >
                      <span
                        className={cn(
                          'size-1.5 shrink-0 rounded-full',
                          item.status === 'approved' ? 'bg-success' : 'bg-warning',
                        )}
                      />
                      <span className="truncate font-medium">{item.user_name}</span>
                    </button>
                  ))}
                  {cell.items.length > 3 && (
                    <div className="px-1 text-[10px] text-fg-subtle">
                      +{cell.items.length - 3} more
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {items.length === 0 && !calendar.isLoading && (
        <div className="border-t border-hairline px-4 py-6 text-center">
          <Badge variant="neutral">No leaves in this month</Badge>
        </div>
      )}
    </Card>
  );
}

type DayCell = {
  day: number;
  month: number;
  year: number;
  isToday: boolean;
  items: LeavesCalendarResponse['items'];
};

/**
 * Build a 6×7 calendar grid starting on Monday, padded with prev/next
 * month's leading/trailing days so every row stays 7 cells wide.
 */
function buildMonthGrid(
  year: number,
  month: number, // 1-based
  items: LeavesCalendarResponse['items'],
): DayCell[] {
  const firstOfMonth = new Date(year, month - 1, 1);
  // JS: Sunday=0, Monday=1… we want Monday=0 as the week start.
  const jsDow = firstOfMonth.getDay();
  const mondayDow = (jsDow + 6) % 7;

  const gridStart = new Date(year, month - 1, 1 - mondayDow);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Index items by day number within the selected month for O(1) lookup.
  const out: DayCell[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(gridStart);
    d.setDate(gridStart.getDate() + i);
    const iso = toLocalISO(d);
    const dayItems = items.filter((it) => iso >= it.start_date && iso <= it.end_date);
    out.push({
      day: d.getDate(),
      month: d.getMonth() + 1,
      year: d.getFullYear(),
      isToday: d.getTime() === today.getTime(),
      items: dayItems,
    });
  }
  // Trim trailing full empty week if the last row is entirely in next month
  // and empty — keeps the grid compact when a month only needs 5 rows.
  const lastRowAllNextMonth = out.slice(35, 42).every((c) => c.month !== month);
  return lastRowAllNextMonth ? out.slice(0, 35) : out;
}

function toLocalISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
