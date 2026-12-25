import type { Metadata } from "next";

import { ArchLight } from "@/components/marketing/hero-light";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { PricingSection } from "@/components/ui/pricing-section";
import { PLAN_CONFIG, PLANS } from "@/features/billing/plans";
import { PAID_NOTE, PRICE_FOOTNOTE, PRICING_PLANS } from "@/features/billing/pricing-plans";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Pricing",
  description:
    "Vyuham plans for the whole platform: data engineering, analytics and BI, AI, automation and governance in one workspace. Start free; see what each plan includes in users, storage, AI credits and pipeline runs.",
  alternates: { canonical: "/pricing" },
};

const TONE: Record<string, string> = {
  Included: "text-text",
  "Not included": "text-faint",
  Limited: "text-muted",
  Custom: "text-highlight",
};

export default function PricingPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex-1">
        <div className="relative isolate overflow-x-clip">
          <ArchLight />
          <PricingSection
            title="Power your data. Not your overhead."
            subtitle="Analytics, data engineering and AI in one platform. Start free and scale when your team is ready."
            plans={PRICING_PLANS}
            annualDiscountPercent={PLAN_CONFIG.annual_discount_percent}
            paidNote={PAID_NOTE}
            footnote={PRICE_FOOTNOTE}
          />
        </div>

        <section aria-labelledby="compare" className="s-section s-rule s-anchor">
          <div className="s-container">
            <h2 id="compare" className="s-h2 s-gap-head">
              Compare plans
            </h2>
            {/* The table scrolls inside its own box on small screens; the page never does. The feature column stays pinned. */}
            <div className="overflow-x-auto">
              <table className="s-index s-compare">
                <thead>
                  <tr>
                    <th scope="col" className="s-compare__pin">
                      Feature
                    </th>
                    {PLANS.map((p) => (
                      <th key={p.id} scope="col" className={cn(p.highlight && "text-highlight")}>
                        {p.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                {PLAN_CONFIG.comparison.map((group) => (
                  <tbody key={group.group}>
                    <tr>
                      <th colSpan={PLANS.length + 1} scope="colgroup" className="s-compare__group">
                        {group.group}
                      </th>
                    </tr>
                    {group.rows.map((row) => (
                      <tr key={row.label}>
                        <th scope="row" className="s-compare__pin">
                          {row.label}
                        </th>
                        {row.values.map((v, i) => (
                          <td key={PLANS[i].id} className={TONE[v] ?? "text-text"}>
                            {v}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
            </div>
          </div>
        </section>

        <section aria-labelledby="credits" className="s-section s-rule">
          <div className="s-container s-grid">
            <div className="col-span-12 lg:col-span-5 s-stack-lg">
              <h2 id="credits" className="s-h2">
                How AI credits work
              </h2>
              <p className="s-lead">
                AI credits measure your use of Vyuham&apos;s AI features. Bigger jobs cost more: designing a whole pipeline takes
                more work than explaining one query. Credits reset at the start of each month.
              </p>
              <p className="s-body">
                You&apos;re only charged when the AI returns an answer. Failed or declined requests cost nothing. Asking questions
                on the home page and running SQL yourself don&apos;t use credits.
              </p>
            </div>
            <table className="s-index col-span-12 lg:col-start-7 lg:col-span-6 self-start">
              <thead>
                <tr>
                  <th scope="col">Task</th>
                  <th scope="col" className="text-right">
                    Cost
                  </th>
                </tr>
              </thead>
              <tbody>
                {PLAN_CONFIG.ai_credit_tasks.map((t) => {
                  const cost = PLAN_CONFIG.ai_credit_costs[t.kind as keyof typeof PLAN_CONFIG.ai_credit_costs];
                  return (
                    <tr key={t.kind}>
                      <td className="text-text">{t.label}</td>
                      <td className="text-right">
                        <span className="s-num">
                          {cost} {cost === 1 ? "credit" : "credits"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
