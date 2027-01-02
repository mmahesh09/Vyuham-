"use client";

import { useState } from "react";

import { TrackedLink } from "@/components/marketing/tracked-link";
import { formatUsd } from "@/features/billing/plans";
import { cn } from "@/lib/utils";

import "./pricing-section.css";

export type PricingPlan = {
  id: string;
  name: string;
  description: string;
  /** US dollars a month; null = custom pricing. */
  monthlyPrice: number | null;
  /** US dollars a year after the annual discount; null = custom pricing. */
  annualPrice: number | null;
  /** People on the plan; null = custom. */
  editors: number | null;
  viewers: number | null;
  /** The plan's limits, in the same order for every plan so they read across. */
  limits: { label: string; value: string }[];
  cta: { label: string; href: string };
  recommended?: boolean;
};

type Props = {
  title: React.ReactNode;
  subtitle: React.ReactNode;
  plans: PricingPlan[];
  annualDiscountPercent: number;
  /** Rupees for one US dollar; null leaves the rupee estimates out. */
  inrPerUsd: number | null;
  /** Shown above the plans while payments aren't switched on. */
  paidNote?: string;
  footnote?: React.ReactNode;
};

const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

/** Every plan on one ruled sheet, with a monthly/annual switch. Prices and limits come in as props. */
export function PricingSection({ title, subtitle, plans, annualDiscountPercent, inrPerUsd, paidNote, footnote }: Props) {
  const [annual, setAnnual] = useState(false);

  return (
    <div className="s-section--s p-top">
      <div className="s-container">
        <div className="p-head">
          <h1 className="s-h1 s-h1--s">{title}</h1>
          <div className="p-head__side">
            <p className="s-lead">{subtitle}</p>
            <div className="p-switch" role="group" aria-label="Billing period">
              <button type="button" aria-pressed={!annual} onClick={() => setAnnual(false)}>
                Monthly
              </button>
              <button type="button" aria-pressed={annual} onClick={() => setAnnual(true)}>
                Annually, save {annualDiscountPercent}%
              </button>
            </div>
          </div>
        </div>

        <div className="p-key">
          <p>
            Each dot is a person: <span data-kind="editor">editors</span> and <span data-kind="viewer">free viewers</span>.
          </p>
          {paidNote && <p>{paidNote}</p>}
        </div>

        <div className="p-sheet">
          {plans.map((plan) => (
            <Plan key={plan.id} plan={plan} annual={annual} inrPerUsd={inrPerUsd} />
          ))}
        </div>

        {footnote && <p className="s-small p-foot">{footnote}</p>}
      </div>
    </div>
  );
}

function Plan({ plan, annual, inrPerUsd }: { plan: PricingPlan; annual: boolean; inrPerUsd: number | null }) {
  const { monthlyPrice, annualPrice, editors, viewers } = plan;
  const free = monthlyPrice === 0;
  const shown = monthlyPrice === null || annualPrice === null ? null : annual ? Math.round(annualPrice / 12) : monthlyPrice;

  return (
    <section aria-labelledby={`plan-${plan.id}`} className="p-plan" data-recommended={plan.recommended || undefined}>
      <div className="p-plan__name">
        <h2 id={`plan-${plan.id}`}>
          {plan.name} {plan.recommended && <span>Recommended</span>}
        </h2>
        <p>{plan.description}</p>
      </div>

      <figure className="p-people">
        <People editors={editors} viewers={viewers} />
        <figcaption>
          {editors === null || viewers === null ? "As many as you need" : `${editors} ${editors === 1 ? "editor" : "editors"}, ${viewers} viewers`}
        </figcaption>
      </figure>

      <div className="p-price" aria-live="polite">
        <p>
          <b>{shown === null ? "Custom" : formatUsd(shown)}</b> {shown !== null && "a month"}
        </p>
        {shown !== null && !free && inrPerUsd !== null && <p>About {rupees((annual ? annualPrice! / 12 : shown) * inrPerUsd)} a month</p>}
        <p>
          {monthlyPrice === null || annualPrice === null
            ? "Priced for your organization"
            : free
              ? "No card needed"
              : annual
                ? `Planned price. ${formatUsd(annualPrice)} a year, saving ${formatUsd(monthlyPrice * 12 - annualPrice)}`
                : `Planned price. ${formatUsd(annualPrice)} if paid yearly`}
        </p>
      </div>

      <TrackedLink place={`pricing:${plan.id}`} href={plan.cta.href} className={cn("s-btn w-full", free ? "s-btn--primary" : "s-btn--ghost")}>
        {plan.cta.label}
      </TrackedLink>

      <dl className="p-limits">
        {plan.limits.map(({ label, value }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const ACROSS = 20, DOWN = 14, STEP = 10; // room for the largest plan's 265 people

/** Dots `from` to `to`, counted from the bottom left. Each is a line of no length with a round cap, so all share one path. */
const dots = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, k) => {
    const i = from + k;
    return `M${(i % ACROSS) * STEP + STEP / 2} ${(DOWN - Math.floor(i / ACROSS)) * STEP - STEP / 2}h0`;
  }).join("");

/** One dot per person on the plan. A custom plan is a full field of open places. */
function People({ editors, viewers }: { editors: number | null; viewers: number | null }) {
  const custom = editors === null || viewers === null;
  return (
    <svg viewBox={`0 0 ${ACROSS * STEP} ${DOWN * STEP}`} aria-hidden>
      {custom ? (
        <>
          <path d={dots(0, ACROSS * DOWN)} data-kind="open" />
          <path d={dots(0, ACROSS * DOWN)} data-kind="hole" />
        </>
      ) : (
        <>
          <path d={dots(editors, editors + viewers)} data-kind="viewer" />
          <path d={dots(0, editors)} data-kind="editor" />
        </>
      )}
    </svg>
  );
}
