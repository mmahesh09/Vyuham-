import type { PricingPlan } from "@/components/ui/pricing-section";
import type { ExchangeRate } from "@/features/billing/exchange-rate";
import { annualPrice, formatBytes, PLANS, type PlanConfig } from "@/features/billing/plans";

const n = (v: number) => v.toLocaleString("en-IN");

/** What each plan is chosen for. The full list is the comparison table on /pricing. */
const STANDOUT: Record<string, string> = {
  free: "File uploads and plain-English questions",
  starter: "Database connections and scheduled pipelines",
  pro: "Data quality rules and public dashboard links",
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
    { label: "AI credits (coming soon)", value: custom ? "Custom" : `${n(p.ai_credits_per_month!)} a month${p.ai_credit_scope === "workspace" ? " per workspace" : ""}` },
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

export const PAID_NOTE = "Only Free is open today. Paid plans are not on sale yet.";

/** The disclaimer under the plans. Rupees are only mentioned when there is a rate to show them with. */
export function priceFootnote(rate: ExchangeRate | null): string {
  const day = rate && new Date(rate.date).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return [
    "Planned prices in US dollars, before applicable taxes.",
    day && `Rupee amounts are approximate, based on the US dollar exchange rate of ${day}, and change with it.`,
    "No card is taken, and nothing is charged until paid plans open.",
  ]
    .filter(Boolean)
    .join(" ");
}

/** What every workspace gets today, whatever the plan table says. The caps are the backend's defaults (backend/app/config.py, max_*). */
export const BETA_LIMITS = [
  { label: "Price", value: "$0", note: "No card needed" },
  { label: "Each file", value: "10 MB", note: "Up to 1,000,000 rows" },
  { label: "Storage", value: "2 GB", note: "For each workspace" },
  { label: "Datasets", value: "200", note: "For each workspace" },
];
