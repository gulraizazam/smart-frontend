import { Sparkles } from 'lucide-react';
import { type ConfigurablePreviewRow } from '@/lib/plan-api';

/**
 * Preview card for a configurable Buy/Get discount selection.
 *
 * Shown after the operator picks a configurable discount from the
 * dropdown but BEFORE clicking Add row. Mirrors the legacy admin's
 * `#configurable_preview` alert box (`create-plan.js:2295–2326`) so the
 * operator can see the BUY + GET rows that will be staged on commit
 * — without that, configurable discounts feel like a black box that
 * silently materialises N rows on Add click.
 *
 * Why not gate the Add click behind a confirm modal: the legacy admin
 * uses an inline preview (not a modal) and the operator is already
 * implicitly confirming by clicking Add row. A modal would add an
 * extra click for the high-frequency case where the operator already
 * understands the discount.
 *
 * Pure presentation — receives the `preview_rows` array straight from
 * the `fetchDiscountInfo` response. Returns null on empty/missing
 * input so the caller doesn't need to guard.
 */
interface Props {
  rows: ConfigurablePreviewRow[] | undefined;
  /** Discount name shown in the header — when omitted, defaults to
   *  "Configurable discount". */
  discountName?: string | null;
}

export function ConfigurableDiscountPreview({ rows, discountName }: Props) {
  if (!rows || rows.length === 0) return null;

  const fmt = (n: number | string) =>
    Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const total = rows.reduce((sum, r) => sum + Number(r.net_amount ?? 0), 0);
  const buyCount = rows.filter((r) => r.row_type === 'buy').length;
  const getCount = rows.filter((r) => r.row_type === 'get').length;

  return (
    <div
      role="region"
      aria-label="Configurable discount preview"
      className="mt-2 rounded-lg ring-1 ring-inset ring-accent-cyan/30 bg-accent-cyan/5"
    >
      <div className="flex items-center gap-2 border-b border-accent-cyan/20 px-3 py-2">
        <Sparkles className="size-3.5 shrink-0 text-accent-cyan" aria-hidden />
        <span className="text-[12.5px] font-medium text-fg">
          {discountName || 'Configurable discount'}
        </span>
        <span className="text-[11.5px] text-fg-subtle">
          · {buyCount} BUY + {getCount} GET
          {' = '}
          {rows.length} {rows.length === 1 ? 'row' : 'rows'} on commit
        </span>
      </div>
      <table className="w-full border-separate border-spacing-0 text-[12px]">
        <thead>
          <tr className="bg-surface/50 text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
            <th className="px-3 py-1.5 text-left">Type</th>
            <th className="px-3 py-1.5 text-left">Service</th>
            <th className="px-3 py-1.5 text-right">Regular</th>
            <th className="px-3 py-1.5 text-left">Discount</th>
            <th className="px-3 py-1.5 text-right">Net</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const isBuy = r.row_type === 'buy';
            const discountLabel = (r.discount_type ?? '').toLowerCase().includes('compliment')
              ? 'FREE'
              : r.discount_type === '-' || !r.discount_type
                ? '—'
                : r.discount_type;
            return (
              <tr key={`${r.service_id}-${i}`} className="border-t border-accent-cyan/15">
                <td className="px-3 py-1.5">
                  <span
                    className={
                      'inline-flex rounded-full px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-inset '
                      + (isBuy
                        ? 'bg-accent-cyan/15 text-accent-cyan ring-accent-cyan/30'
                        : 'bg-success-soft text-success ring-success/20')
                    }
                  >
                    {isBuy ? 'BUY' : 'GET'}
                  </span>
                </td>
                <td className="px-3 py-1.5 text-fg">{r.service_name}</td>
                <td className="px-3 py-1.5 text-right nums-tabular text-fg-muted">
                  {fmt(r.service_price)}
                </td>
                <td className="px-3 py-1.5 text-fg-muted">
                  {discountLabel === 'FREE' ? (
                    <span className="inline-flex items-center rounded-full bg-success-soft px-1.5 py-0.5 text-[10px] font-semibold text-success ring-1 ring-success/20">
                      FREE
                    </span>
                  ) : (
                    discountLabel
                  )}
                </td>
                <td className="px-3 py-1.5 text-right nums-tabular text-fg">
                  {fmt(r.net_amount)}
                </td>
              </tr>
            );
          })}
          <tr className="border-t-2 border-accent-cyan/30 bg-surface/30">
            <td className="px-3 py-1.5 font-medium text-fg" colSpan={4}>
              Total on commit
            </td>
            <td className="px-3 py-1.5 text-right nums-tabular font-semibold text-fg">
              {fmt(total)}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
