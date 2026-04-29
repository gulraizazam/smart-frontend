/**
 * Management Dashboard formatters. Mirror legacy public/assets/js/pages/
 * management-dashboard/charts.js so numbers read identically to the old
 * Blade view.
 */

export function mdCurrencyCompact(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  if (n >= 1e6) return `PKR ${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `PKR ${(n / 1e3).toFixed(1)}K`;
  return `PKR ${Math.round(n).toLocaleString()}`;
}

export function mdCurrencyFull(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return `PKR ${Math.round(n).toLocaleString()}`;
}

export function mdPercent(n: number | null | undefined, digits = 1): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return `${n.toFixed(digits)}%`;
}

/**
 * Human-friendly period label derived from a from/to pair. Matches the
 * known presets first (Today / Yesterday / This Month / …) and falls
 * back to "Apr 1 → Apr 22, '26" format when the pair is custom.
 */
export function periodLabel(from: string, to: string): string {
  if (!from || !to) return '';
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  const iso = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };
  const add = (d: Date, n: number) => {
    const c = new Date(d);
    c.setDate(c.getDate() + n);
    return c;
  };
  const today = iso(t);
  const yesterday = iso(add(t, -1));
  const last7 = iso(add(t, -6));
  const monthStart = iso(new Date(t.getFullYear(), t.getMonth(), 1));
  const lastMonthStart = iso(new Date(t.getFullYear(), t.getMonth() - 1, 1));
  const lastMonthEnd = iso(new Date(t.getFullYear(), t.getMonth(), 0));
  // Week start = Monday (matches shared DateRangePicker default).
  const day = t.getDay();
  const offset = (day - 1 + 7) % 7;
  const weekStart = iso(add(t, -offset));

  if (from === today && to === today) return 'Today';
  if (from === yesterday && to === yesterday) return 'Yesterday';
  if (from === last7 && to === today) return 'Last 7 Days';
  if (from === weekStart && to === today) return 'This Week';
  if (from === monthStart && to === today) return 'This Month';
  if (from === lastMonthStart && to === lastMonthEnd) return 'Last Month';

  // Custom — "Apr 1 → Apr 22, '26", dropping the year when same as "now".
  const fmt = (s: string, withYear: boolean) =>
    new Date(s).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      ...(withYear ? { year: '2-digit' } : {}),
    });
  const fy = new Date(from).getFullYear();
  const ty = new Date(to).getFullYear();
  const sameYear = fy === ty;
  return `${fmt(from, !sameYear)} → ${fmt(to, true)}`;
}

/**
 * Compact range label from YYYY-MM-DD strings. 2-digit year ('25) when the
 * range isn't in the current calendar year. Matches legacy Sales Momentum tile.
 */
export function formatRangeLabel(fromStr: string | null, toStr: string | null): string {
  if (!fromStr || !toStr) return '';
  const [fy, fm, fd] = fromStr.split('-').map(Number);
  const [ty, tm, td] = toStr.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const thisYear = new Date().getFullYear();
  const shortYear = (y: number) => `'${String(y).slice(-2)}`;

  if (fy === ty && fm === tm) {
    const base = `${months[fm - 1]} ${fd}–${td}`;
    return fy === thisYear ? base : `${base} ${shortYear(fy)}`;
  }
  if (fy === ty) {
    const base = `${months[fm - 1]} ${fd} – ${months[tm - 1]} ${td}`;
    return fy === thisYear ? base : `${base} ${shortYear(fy)}`;
  }
  return `${months[fm - 1]} ${fd} ${shortYear(fy)} – ${months[tm - 1]} ${td} ${shortYear(ty)}`;
}

export function shortMonth(yyyymm: string): string {
  const parts = String(yyyymm).split('-');
  if (parts.length !== 2) return yyyymm;
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const idx = Math.max(0, Math.min(11, parseInt(parts[1], 10) - 1));
  return `${names[idx]} ${parts[0].slice(2)}`;
}

export function fullMonth(yyyymm: string): string {
  const parts = String(yyyymm).split('-');
  if (parts.length !== 2) return yyyymm;
  const names = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const idx = Math.max(0, Math.min(11, parseInt(parts[1], 10) - 1));
  return `${names[idx]} ${parts[0]}`;
}

/**
 * Strip the leading "Cutera " brand prefix from a branch / centre name so
 * dashboard rows aren't visually dominated by the same word repeated. Falls
 * back to the original string if the prefix isn't there or the result would
 * be empty (defensive — every branch has a real name after the prefix).
 *
 * Replaces 4 near-identical local copies (named `stripCutera` /
 * `stripCuteraPrefix`) across the management-dashboard panels.
 */
export function stripBranchPrefix(name: string | null | undefined): string {
  if (!name) return '';
  return name.replace(/^\s*cutera\s+/i, '').trim() || name;
}
