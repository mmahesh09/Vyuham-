import type { PricingPlan } from "@/components/ui/pricing-section";
import { annualPrice, formatBytes, PLAN_CONFIG, PLANS, type PlanConfig } from "@/features/billing/plans";

const n = (v: number) => v.toLocaleString("en-IN");

/** A plan's "what you get" lines: limits first, then features, then support. */
function highlights(p: PlanConfig): string[] {
  if (p.monthly_price === null) {
    return ["Custom users, storage and usage", "Every feature on Business", "Custom support agreement", "Invoice billing"];
  }
  const perWs = p.ai_credit_scope === "workspace" ? " per workspace" : "";
  return [
    `${p.seats} ${p.seats === 1 ? "user" : "users"}, ${p.workspaces} ${p.workspaces === 1 ? "workspace" : "workspaces"}`,
    `${formatBytes(p.storage_bytes!)} storage`,
    `${n(p.ai_credits_per_month!)} AI credits a month${perWs}`,
    `${n(p.pipeline_runs_per_day!)} pipeline runs a day`,
    `${p.datasets} datasets, ${p.dashboards === null ? "dashboards without a set cap" : `${p.dashboards} dashboards`}`,
    ...p.features.filter((f) => f !== "analytics.ai_analyst").map((f) => PLAN_CONFIG.features[f as keyof typeof PLAN_CONFIG.features]),
    `${p.support} support`,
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
/** True while PLAN_LIMITS_ENFORCED is off (backend/app/plans.py). Change it when enforcement is switched on. */
export const BETA_ACCESS =
  "These limits start when paid plans open. During the beta, every account can use every feature below, including database connections, at no charge.";
export const PRICE_FOOTNOTE =
  "Prices in Indian rupees, before applicable taxes. Vyuham is free during the beta: no card is taken and nothing is charged until paid plans open.";
