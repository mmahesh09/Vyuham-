import type { PricingPlan } from "@/components/ui/pricing-section";
import { annualPrice, formatBytes, PLANS, type PlanConfig } from "@/features/billing/plans";

const n = (v: number) => v.toLocaleString("en-IN");

/** What each plan is chosen for. The full list is the comparison table on /pricing. */
const STANDOUT: Record<string, string> = {
  free: "File uploads and plain-English questions",
  starter: "Database connections and scheduled pipelines",
  pro: "Data quality rules and Predict a column",
  business: "Audit log",
  enterprise: "Every feature on Business, with invoice billing",
};

/** A plan's limits, in the same order on every plan so they compare across. */
function limits(p: PlanConfig): PricingPlan["limits"] {
  const custom = p.monthly_price === null;
  return [
    { label: "Chosen for", value: STANDOUT[p.id] },
    { label: "Workspaces", value: custom ? "Custom" : n(p.workspaces!) },
    { label: "Storage", value: custom ? "Custom" : formatBytes(p.storage_bytes!) },
    { label: "AI credits", value: custom ? "Custom" : `${n(p.ai_credits_per_month!)} a month${p.ai_credit_scope === "workspace" ? " per workspace" : ""}` },
    { label: "Pipeline runs", value: custom ? "Custom" : `${n(p.pipeline_runs_per_day!)} a day` },
    { label: "Support", value: p.support },
  ];
}

/** The plans on /pricing, from the backend's plan config. */
export const PRICING_PLANS: PricingPlan[] = PLANS.map((p) => ({
  id: p.id,
  name: p.name,
  description: p.description,
  monthlyPrice: p.monthly_price,
  annualPrice: annualPrice(p.monthly_price),
  editors: p.seats,
  viewers: p.viewers,
  limits: limits(p),
  cta: p.cta,
  recommended: p.highlight,
}));

export const PAID_NOTE = "Paid plans open soon. You start on Free.";
export const PRICE_FOOTNOTE =
  "Prices in Indian rupees, before applicable taxes. Vyuham is free during the beta: no card is taken and nothing is charged until paid plans open.";
