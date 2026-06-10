import { formatCurrency, formatPercent } from '@/lib/format';

/**
 * Inline price read-out under the plan row builder.
 *
 * Shows the catalog list price the instant a service is picked, and — once
 * a simple discount is selected — a tidy read-out: the struck-through
 * "Regular" price, the discounted "Price", and a green "Save Rs 3,000
 * (30% off)" pill. Gives the operator the "what does this cost, what does
 * the discount do to it, and is that the right deal" gut-check BEFORE
 * clicking Add row, instead of only seeing the numbers once the row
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
  const saved = discounted ? price - (discountedNet as number) : 0;
  // Effective discount rate, derived from the two server prices (same basis),
  // so it's correct whether the discount was entered as a flat amount or a %.
  // Round to one decimal, then drop a trailing ".0" for the common whole-%
  // case ("30% off", not "30.0% off").
  const savedPct = discounted && price > 0 ? Math.round((saved / price) * 1000) / 10 : 0;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-12p5">
      {discounted ? (
        <>
          <span className="text-fg-subtle">
            Regular <span className="line-through">{formatCurrency(price)}</span>
          </span>
          <span className="text-fg">
            Price <span className="font-semibold">{formatCurrency(discountedNet)}</span>
          </span>
          <span className="inline-flex items-center rounded-full bg-success-soft px-2 py-0.5 text-11p5 font-medium text-success ring-1 ring-inset ring-success/20">
            Save {formatCurrency(saved)} ({formatPercent(savedPct, Number.isInteger(savedPct) ? 0 : 1)} off)
          </span>
        </>
      ) : (
        <span className="text-fg-subtle">
          Price <span className="font-medium text-fg">{formatCurrency(price)}</span>
        </span>
      )}
    </div>
  );
}
