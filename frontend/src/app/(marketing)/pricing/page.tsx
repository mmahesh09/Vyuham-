import { Check, Minus } from "lucide-react";
import type { Metadata } from "next";

import { FaqSection, type Faq } from "@/components/marketing/faq-section";
import { JsonLd, breadcrumbs, faqPage, webPage } from "@/components/marketing/json-ld";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { PricingSection } from "@/components/ui/pricing-section";
import { getExchangeRate } from "@/features/billing/exchange-rate";
import { PLAN_CONFIG, PLANS } from "@/features/billing/plans";
import { BETA_LIMITS, PAID_NOTE, priceFootnote, PRICING_PLANS } from "@/features/billing/pricing-plans";
import { openGraph } from "@/lib/site";

const TITLE = "Pricing: free during the beta";
const DESCRIPTION =
  "Vyuham is free during the beta. See what you get today, the planned prices, and what each plan will include in people, storage and pipeline runs.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/pricing" },
  openGraph: openGraph("/pricing", TITLE, DESCRIPTION),
};

const TONE: Record<string, string> = {
  Limited: "text-muted",
  Planned: "text-muted",
  "Planned, limited": "text-muted",
  Custom: "text-highlight",
};

/** The two answers most rows give, drawn. The words stay for screen readers. */
const MARK: Record<string, React.ReactNode> = {
  Included: <Check aria-hidden />,
  "Not included": <Minus aria-hidden />,
};

/** A feature that isn't switched on yet gets no tick, whichever plan it will come with. */
const SOON: Record<string, string> = { Included: "Planned", Limited: "Planned, limited" };

/** The prices come from the plan settings, so an answer can't disagree with the table above it. */
const PAID = PLANS.filter((p) => p.monthly_price).map((p) => `${p.name} at $${p.monthly_price}`);
const FAQ: Faq = [
  { q: "How much does Vyuham cost?", a: "Nothing during the beta, and no card is needed. Paid plans aren't on sale yet." },
  { q: "What will the paid plans cost?", a: `The planned monthly prices are ${PAID.join(", ")}, with ${PLAN_CONFIG.annual_discount_percent}% off for paying yearly. Enterprise has custom limits and a custom price. Each price is for the company, not for each person, and is before tax.` },
  { q: "What are the limits during the beta?", a: "Every workspace gets 2 GB of storage and 200 datasets. One uploaded file can be up to 10 MB or 1,000,000 rows. The plan limits don't apply yet." },
  { q: "Are AI features included?", a: "AI help isn't switched on yet, so nothing uses AI credits today. Plain-English questions work now, because fixed rules read them without an AI model." },
];

/** Rebuilt hourly, so a failed rate fetch is retried soon; the rate itself is fetched once a day. */
export const revalidate = 3600;

export default async function PricingPage() {
  const rate = await getExchangeRate();
  return (
    <div className="flex min-h-screen flex-col">
      <JsonLd data={{ "@context": "https://schema.org", "@graph": [webPage("/pricing", TITLE, DESCRIPTION), breadcrumbs([["Home", "/"], ["Pricing", "/pricing"]]), faqPage(FAQ)] }} />
      <SiteHeader />
      <main className="flex-1">
        <div className="relative isolate overflow-x-clip">
          <PricingSection
            title="Power your data. Not your overhead."
            subtitle="Vyuham is free during the beta. These are the plans and prices we intend to open after it."
            plans={PRICING_PLANS}
            annualDiscountPercent={PLAN_CONFIG.annual_discount_percent}
            paidNote={PAID_NOTE}
            inrPerUsd={rate?.inr ?? null}
            footnote={priceFootnote(rate)}
          />
        </div>

        <section aria-labelledby="beta" className="s-section s-rule">
          <div className="s-container">
            <div className="p-head s-gap-head">
              <h2 id="beta" className="s-h2">
                What you get today
              </h2>
              <p className="s-body">
                Every account has the same limits during the beta, and the plan limits above don&apos;t apply yet. AI help and
                machine learning are coming soon, and the comparison below marks them.
              </p>
            </div>
            <dl className="p-beta">
              {BETA_LIMITS.map((l) => (
                <div key={l.label}>
                  <dt>{l.label}</dt>
                  <dd>
                    <b>{l.value}</b> {l.note}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section aria-labelledby="compare" className="s-section s-rule s-anchor">
          <div className="s-container">
            <h2 id="compare" className="s-h2 s-gap-head">
              Compare plans
            </h2>
            {/* On small screens the table scrolls inside its own box, never the page, and the feature column stays pinned. */}
            <p className="p-scroll-hint">Scroll the table sideways to see every plan.</p>
            <div className="p-table" tabIndex={0} role="region" aria-labelledby="compare">
              <table className="s-index s-compare">
                <thead>
                  <tr>
                    <th scope="col" className="s-compare__pin">
                      Feature
                    </th>
                    {PLANS.map((p) => (
                      <th key={p.id} scope="col" data-pro={p.highlight || undefined}>
                        {p.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                {PLAN_CONFIG.comparison.map((group) => (
                  <tbody key={group.group}>
                    <tr>
                      <th colSpan={PLANS.length + 1} scope="colgroup" className="s-compare__group">
                        <span>{group.group}</span>
                      </th>
                    </tr>
                    {group.rows.map((row) => (
                      <tr key={row.label}>
                        <th scope="row" className="s-compare__pin">
                          {row.label}
                          {"soon" in row && <StatusBadge status="coming_soon" className="p-soon" />}
                        </th>
                        {row.values.map((value) => ("soon" in row && SOON[value]) || value).map((v, i) => (
                          <td key={PLANS[i].id} data-pro={PLANS[i].highlight || undefined} data-no={v === "Not included" || undefined} className={TONE[v] ?? "text-text"}>
                            {MARK[v] ? (
                              <>
                                {MARK[v]}
                                <span className="sr-only">{v}</span>
                              </>
                            ) : (
                              v
                            )}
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
                AI credits <StatusBadge feature="ai-help" className="ml-1 align-middle" />
              </h2>
              <p className="s-lead">
                AI help isn&apos;t switched on yet, so nothing uses credits today. When it opens, each task will cost a set number
                of credits, and your allowance will renew at the start of each month.
              </p>
              <p className="s-body">
                A task will only use credits when the AI returns an answer. Questions that fixed rules can read, and SQL you write
                yourself, won&apos;t use any.
              </p>
            </div>
            <table className="s-index col-span-12 lg:col-start-6 lg:col-span-7 xl:col-start-7 xl:col-span-6 self-start">
              <thead>
                <tr>
                  <th scope="col">Task</th>
                  <th scope="col" className="text-right">
                    Planned cost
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
                        <span className="s-num p-credits">
                          {Array.from({ length: cost }, (_, i) => (
                            <i key={i} aria-hidden />
                          ))}
                          <span>
                            {cost} {cost === 1 ? "credit" : "credits"}
                          </span>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <FaqSection faq={FAQ} title="Pricing questions" />
      </main>
      <SiteFooter />
    </div>
  );
}
