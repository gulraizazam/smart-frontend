/**
 * Single source of truth for a plan line's "Regular" and "Discount"
 * columns in the View (PlanDetailDialog) and Edit (PlanCreateDialog)
 * dialogs.
 *
 * crm2 parity (crm2 is the agreed source of truth — it created ~all
 * existing plans and displays them correctly): both columns come straight
 * from the values stored on the `package_bundles` row at sale time —
 * Regular = `service_price`, Discount = `discount_price` — for EVERY row
 * type (service / bundle / service_bundle / membership). See
 * `crm2/public/assets/js/pages/patients/plan-form.js` (it renders
 * `packagebundle.service_price` and `packagebundle.discount_price`).
 *
 * Why this matters — collision immunity: `package_bundles.bundle_id` is an
 * overloaded id resolved by `source_type` (a `services.id` for a single
 * service, a `bundles.id` for a bundle, …). The dialogs used to derive
 * Regular from the LIVE catalog relation (`bundle.services_price`) without
 * checking `source_type`, so a single-service line whose id happened to
 * also exist as a `bundles.id` pulled an unrelated bundle's catalog price
 * (e.g. plan #50438 showed 29,995 / −20,000 instead of 9,995 / 0). Reading
 * only the stored columns — which this helper does — makes the result
 * immune to that collision; the catalog value can never leak in.
 */

/** Raw stored fields needed for the Regular/Discount columns. Both the
 *  edit `StagedPlanRow` and the view `PackageBundle` satisfy this. */
export type StoredRowPricing = {
  service_price?: number | string | null;
  discount_price?: number | string | null;
};

export type RowPricingDisplay = {
  regularPrice: number;
  discountDelta: number;
};

export function deriveRowPricing(row: StoredRowPricing): RowPricingDisplay {
  return {
    regularPrice: Number(row.service_price ?? 0),
    discountDelta: Number(row.discount_price ?? 0),
  };
}
