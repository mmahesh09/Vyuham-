import type { PricingPlan } from "@/components/ui/pricing-section";
import { annualPrice, formatBytes, PLANS, type PlanConfig } from "@/features/billing/plans";

const n = (v: number) => v.toLocaleString("en-IN");

/** What each plan is chosen for. The full list is the comparison table on /pricing. */
const STANDOUT: Record<string, string> = {
  free: "File uploads and plain-English questions",
  starter: "Database connections and scheduled pipelines",
  pro: "Data quality rules and Predict a column",
  business: "Audit log",
};

/** A plan's six "what you get" lines, in the same order on every card so they compare across. */
function highlights(p: PlanConfig): string[] {
  if (p.monthly_price === null) {
    return ["Custom users, storage and usage", "Every feature on Business", "Custom support agreement", "Invoice billing"];
  }
  return [
    `${p.seats} ${p.seats === 1 ? "user" : "users"}, ${p.workspaces} ${p.workspaces === 1 ? "workspace" : "workspaces"}`,
    `${formatBytes(p.storage_bytes!)} storage`,
    `${n(p.ai_credits_per_month!)} AI credits a month${p.ai_credit_scope === "workspace" ? " per workspace" : ""}`,
    `${n(p.pipeline_runs_per_day!)} pipeline runs a day`,
    STANDOUT[p.id],
    /email$/i.test(p.support) ? `${p.support} support` : p.support,
  ];
}

/** The plan cards, from the backend's plan config. Shared by /pricing and the homepage. */
export const PRICING_PLANS: PricingPlan[] = PLANS.map((p) => ({
  id: p.id,
  name: p.name,
  description: p.description,
  monthlyPrice: p.monthly_price,
  annualPrice: annualPrice(p.monthly_price),
  highlights: highlights(p),
  cta: p.cta,
  recommended: p.highlight,
}));

export const PAID_NOTE = "Paid plans open soon. You start on Free.";
export const PRICE_FOOTNOTE =
  "Prices in Indian rupees, before applicable taxes. Vyuham is free during the beta: no card is taken and nothing is charged until paid plans open.";
