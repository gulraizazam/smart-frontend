import { ServiceInterestPanel } from '../panels/service-interest-panel';
import { LeadDeepDivePanel } from '../panels/lead-deepdive-panel';
import { ServiceCategoryTrendPanel } from '../panels/service-category-trend-panel';

/**
 * Marketing section — home for lead-acquisition and lead-quality signal.
 * Pulls the lead-oriented panels out of Overview so management can look
 * at the marketing funnel end-to-end on its own screen:
 *
 *   • Service Interest        — what prospects enquire about
 *   • Lead Conversion         — gender funnel → rescue $ → per-lead economics
 *   • Service Category Trend  — what's actually being collected per category
 *                               (moved here from Overview to lighten that
 *                               page's first-paint cost)
 *
 * Both panels already read from the shared filter context, so the top-
 * bar date range + branch filter apply automatically.
 */
export function MarketingSection() {
  return (
    <div className="space-y-4">
      <ServiceInterestPanel />
      <LeadDeepDivePanel />
      <ServiceCategoryTrendPanel />
    </div>
  );
}
