import type { ReactNode } from 'react';

/**
 * List-page header — title + total count + right-side actions slot.
 * Single source of truth for the header strip on every list route
 * (Plans, Treatments, Vouchers, Patients, Leads, …) so spacing,
 * typography, and the "{N} total" badge stay identical.
 *
 * Layout: `<title> <total>` on the left, `actions` flush right via
 * `ml-auto`. The wrapping div uses `flex-wrap` so on narrow screens the
 * actions cluster wraps under the title rather than overflowing.
 */
export function ListPageHeader({
  title,
  total,
  actions,
}: {
  title: string;
  total?: number;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex items-baseline gap-2.5">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {typeof total === 'number' && total > 0 && (
          <span className="text-[13px] text-fg-subtle nums-tabular">
            <span className="font-medium text-fg-muted">{total.toLocaleString()}</span> total
          </span>
        )}
      </div>
      {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
    </div>
  );
}
