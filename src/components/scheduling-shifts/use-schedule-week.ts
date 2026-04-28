/**
 * URL-synced week-state hook for the scheduling-shifts grid.
 *
 * The legacy page anchors the displayed week on `?date=YYYY-MM-DD`. We mirror
 * that so refresh / back-button preserve the operator's spot, and so deep
 * links from the repeating-shifts page (which navigates back with a date
 * query) just work.
 */

import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function parseDate(value: string | null): Date {
  if (value && ISO_DATE.test(value)) {
    const [y, m, d] = value.split('-').map((v) => parseInt(v, 10));
    const dt = new Date(y, m - 1, d);
    if (!Number.isNaN(dt.getTime())) return dt;
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today;
}

function formatDate(d: Date): string {
  const y = d.getFullYear();
  const m = (d.getMonth() + 1).toString().padStart(2, '0');
  const day = d.getDate().toString().padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function startOfWeek(d: Date): Date {
  // Mon = 1; treat Sunday as +6 days back so the week always begins Monday.
  const out = new Date(d);
  out.setHours(0, 0, 0, 0);
  const dow = out.getDay();
  const diff = dow === 0 ? -6 : 1 - dow;
  out.setDate(out.getDate() + diff);
  return out;
}

const SHORT_MONTH = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

export function useScheduleWeek() {
  const [params, setParams] = useSearchParams();
  const anchorDate = useMemo(() => parseDate(params.get('date')), [params]);

  const weekStart = useMemo(() => startOfWeek(anchorDate), [anchorDate]);
  const weekEnd = useMemo(() => {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + 6);
    return d;
  }, [weekStart]);

  const days: Date[] = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(weekStart);
      d.setDate(d.getDate() + i);
      return d;
    });
  }, [weekStart]);

  const startDate = formatDate(weekStart);
  const endDate = formatDate(weekEnd);

  const setAnchor = useCallback(
    (d: Date) => {
      const next = new URLSearchParams(params);
      next.set('date', formatDate(d));
      setParams(next, { replace: false });
    },
    [params, setParams],
  );

  const goPrev = useCallback(() => {
    const d = new Date(weekStart);
    d.setDate(d.getDate() - 7);
    setAnchor(d);
  }, [weekStart, setAnchor]);

  const goNext = useCallback(() => {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + 7);
    setAnchor(d);
  }, [weekStart, setAnchor]);

  const goToday = useCallback(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    setAnchor(d);
  }, [setAnchor]);

  const label = useMemo(() => {
    const sm = SHORT_MONTH[weekStart.getMonth()];
    const em = SHORT_MONTH[weekEnd.getMonth()];
    const sy = weekStart.getFullYear();
    const ey = weekEnd.getFullYear();
    if (sy !== ey) {
      return `${sm} ${weekStart.getDate()}, ${sy} – ${em} ${weekEnd.getDate()}, ${ey}`;
    }
    if (sm === em) {
      return `${sm} ${weekStart.getDate()}–${weekEnd.getDate()}, ${sy}`;
    }
    return `${sm} ${weekStart.getDate()} – ${em} ${weekEnd.getDate()}, ${sy}`;
  }, [weekStart, weekEnd]);

  return {
    weekStart,
    weekEnd,
    startDate,
    endDate,
    days,
    label,
    goPrev,
    goNext,
    goToday,
    setAnchor,
    formatDate,
  };
}

export const dayKey = formatDate;
