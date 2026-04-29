import { DASHBOARD_PERMS } from '@/lib/management-dashboard/permissions';
import { ServiceInterestPanel } from '../panels/service-interest-panel';
import { LeadDeepDivePanel } from '../panels/lead-deepdive-panel';
import { ServiceCategoryTrendPanel } from '../panels/service-category-trend-panel';
import { RevenueConcentrationPanel } from '../panels/revenue-concentration-panel';
import { Gated } from '../shared/gated';

const P = DASHBOARD_PERMS.marketing;

/**
 * Marketing section — lead-acquisition / lead-quality signal plus
 * customer-concentration analysis.
 *
 *   • Service Interest        — what prospects enquire about
 *   • Lead Conversion         — gender funnel → rescue $ → per-lead economics
 *   • Service Category Trend  — what's actually being collected per category
 *   • Sales Concentration     — Lorenz-style "what % of patients drive
 *                               what % of sales". Moved here from
 *                               Overview because it's a customer-mix
 *                               question, more at home alongside the
 *                               other "who's coming and converting"
 *                               panels than in the operational rhythm.
 *
 * All panels read from the shared filter context, so the top-bar date
 * range + branch filter apply automatically.
 */
export function MarketingSection() {
  return (
    <div className="space-y-4">
      <Gated gate={P.serviceInterest}><ServiceInterestPanel /></Gated>
      <Gated gate={P.leadConversion}><LeadDeepDivePanel /></Gated>
      <Gated gate={P.serviceCategoryTrend}><ServiceCategoryTrendPanel /></Gated>
      <Gated gate={P.salesConcentration}><RevenueConcentrationPanel /></Gated>
    </div>
  );
}
