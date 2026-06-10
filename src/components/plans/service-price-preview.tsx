import { formatCurrency } from '@/lib/format';

/**
 * Inline price read-out under the plan row builder.
 *
 * Shows the catalog list price the instant a service is picked, and — once
 * a simple discount is selected — the server-computed after-discount figure
 * beside it (struck-through original → discounted). Gives the operator the
 * "what does this cost, and what does the discount do to it" gut-check
 * BEFORE clicking Add row, instead of only seeing the numbers once the row
 * materialises in the staged table below.
 *
 * Pure presentation. `price` and `discountedNet` are both SERVER values on
 * the same basis — a no-discount `net_amount` equals the catalog
 * `service_price` (see `addServiceRow`/`fetchServiceInfo` in plan-api), so
 * the two are directly comparable and no client-side price/tax math happens
 * here. That keeps us inside the plan-api contract: the server owns pricing.
 *
 * Configurable Buy/Get discounts are handled by <ConfigurableDiscountPreview>;
 * the caller hides this line for those so the two previews never stack.
 */
interface Props {
  /** Catalog list price for the selected service. Null hides the line. */
  price: number | null;
  /** Server after-discount net (`fetchDiscountInfo.net_amount`). Null — or
   *  not below `price` — means no discount effect, so only the list price
   *  shows. */
  discountedNet?: number | null;
}

export function ServicePricePreview({ price, discountedNet }: Props) {
  // Render nothing — rather than a bare em-dash — when the price is
  // missing or unparseable (e.g. the dropdown row arrived without a price
  // column). An incomplete read-out is worse than no read-out.
  if (price == null || Number.isNaN(price)) return null;
  const discounted = discountedNet != null && discountedNet < price;
  return (
    <div className="mt-2 flex items-baseline gap-2 text-[12px]">
      <span className="text-fg-subtle">Price</span>
      <span className={discounted ? 'text-fg-subtle line-through' : 'font-medium text-fg'}>
        {formatCurrency(price)}
      </span>
      {discounted && (
        <>
          <span className="text-fg-subtle">After discount</span>
          <span className="font-semibold text-success">{formatCurrency(discountedNet)}</span>
        </>
      )}
    </div>
  );
}
