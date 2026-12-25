"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { TrackedLink } from "@/components/marketing/tracked-link";

import { cn } from "@/lib/utils";

export type PricingPlan = {
  id: string;
  name: string;
  description: string;
  /** Rupees a month; null = custom pricing. */
  monthlyPrice: number | null;
  /** Rupees a year after the annual discount; null = custom pricing. */
  annualPrice: number | null;
  /** Short "what you get" lines: limits first, then features. */
  highlights: string[];
  cta: { label: string; href: string };
  recommended?: boolean;
};

type Props = {
  /** Heading level for the title: h1 on /pricing, h2 where it is one section of a page. */
  as?: "h1" | "h2";
  /** Header alignment. */
  align?: "center" | "start";
  /** A label above the title. */
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  subtitle: React.ReactNode;
  plans: PricingPlan[];
  annualDiscountPercent: number;
  /** Shown under the CTA of paid plans while payments aren't switched on. */
  paidNote?: string;
  footnote?: React.ReactNode;
  /** Show at most this many "what you get" lines per card, then a link to /pricing for the rest. */
  maxHighlights?: number;
  /** Shown under the cards, above the footnote (the homepage's "larger teams" row). */
  after?: React.ReactNode;
};

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** Plan cards with a monthly/annual switch. Prices and limits come in as props (one config, many pages). */
export function PricingSection({
  as: Heading = "h1",
  align = "center",
  eyebrow,
  title,
  subtitle,
  plans,
  annualDiscountPercent,
  paidNote,
  footnote,
  maxHighlights,
  after,
}: Props) {
  const [annual, setAnnual] = useState(false);
  const start = align === "start";
  // Five plans in a page section squeeze into one row on wide screens; three get room to breathe.
  const compact = plans.length > 3;

  return (
    <div className={cn("w-full", start ? "s-section s-rule" : "s-section--s")}>
      <div className="s-container">
        <div className={cn("s-gap-head flex flex-col gap-[var(--space-lg)]", start ? "items-start" : "items-center text-center")}>
          {eyebrow}
          <Heading className={Heading === "h1" ? "s-h1 s-h1--s" : "s-h2"}>{title}</Heading>
          <p className="s-lead">{subtitle}</p>

          <div className="flex items-center gap-[var(--space-sm)]" role="group" aria-label="Billing period">
            <span className={cn("text-[15px] font-medium", annual ? "text-faint" : "text-text")}>Monthly</span>
            <button
              type="button"
              role="switch"
              aria-checked={annual}
              aria-label="Bill annually"
              onClick={() => setAnnual((a) => !a)}
              className="relative flex h-11 w-14 cursor-pointer items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight"
            >
              <span className="relative flex h-6 w-11 items-center rounded-full bg-surface-2 ring-1 ring-line-strong">
                <span
                  className={cn(
                    "absolute size-4 rounded-full bg-text transition-transform duration-200 ease-out motion-reduce:transition-none",
                    annual ? "translate-x-6" : "translate-x-1",
                  )}
                />
              </span>
            </button>
            <span className={cn("text-[15px] font-medium", annual ? "text-text" : "text-faint")}>
              Annually, save {annualDiscountPercent}%
            </span>
          </div>
        </div>

        <div className={cn("grid w-full grid-cols-1 gap-[var(--space-md)] sm:grid-cols-2 lg:grid-cols-3", compact && "xl:grid-cols-5 xl:gap-[var(--space-sm)]")}>
          {plans.map((plan) => (
            <PlanCard key={plan.id} plan={plan} annual={annual} paidNote={paidNote} maxHighlights={maxHighlights} />
          ))}
        </div>

        {after && <div className="s-mt-xl">{after}</div>}
        {footnote && <div className={cn("s-small pt-[var(--space-xl)]", !start && "text-center")}>{footnote}</div>}
      </div>
    </div>
  );
}

function PlanCard({
  plan,
  annual,
  paidNote,
  maxHighlights,
}: {
  plan: PricingPlan;
  annual: boolean;
  paidNote?: string;
  maxHighlights?: number;
}) {
  const custom = plan.monthlyPrice === null;
  const free = plan.monthlyPrice === 0;
  const shown = custom ? null : annual && plan.annualPrice !== null ? Math.round(plan.annualPrice / 12) : plan.monthlyPrice;
  const savings = !custom && !free && plan.annualPrice !== null ? plan.monthlyPrice! * 12 - plan.annualPrice : 0;
  const lines = maxHighlights ? plan.highlights.slice(0, maxHighlights) : plan.highlights;
  const more = plan.highlights.length - lines.length;

  return (
    <div
      className={cn(
        "relative flex min-w-0 flex-col gap-[var(--space-lg)] rounded-[var(--radius-card)] border p-[var(--space-lg)]",
        plan.recommended ? "border-primary/60 bg-surface" : "border-line bg-surface",
      )}
    >
      <div className="flex flex-col gap-[var(--space-xs)]">
        <h3 className="flex items-baseline justify-between gap-[var(--space-sm)] font-display text-[22px] font-semibold tracking-[-0.02em] text-text">
          {plan.name}
          {plan.recommended && <span className="font-sans text-[14px] font-medium tracking-normal text-highlight">Recommended</span>}
        </h3>
        <p className="text-[15px] leading-relaxed text-muted xl:min-h-[4lh]">{plan.description}</p>
      </div>

      <div className="flex flex-col gap-[var(--space-2xs)]">
        <p className="flex items-baseline gap-[var(--space-xs)]">
          <span className="font-display text-[44px] xl:text-[34px] font-semibold leading-none tracking-[-0.035em] text-text tabular-nums">
            {shown === null ? "Custom" : inr(shown)}
          </span>
          {shown !== null && <span className="whitespace-nowrap text-[14px] text-faint">{free ? "forever" : "a month"}</span>}
        </p>
        <p className="min-h-[1.25rem] text-[14px] text-faint xl:min-h-[2lh]">
          {custom
            ? "Priced for your organization"
            : free
              ? "No card needed"
              : annual
                ? `${inr(plan.annualPrice!)} billed yearly, saving ${inr(savings)}`
                : `Billed monthly, or ${inr(plan.annualPrice!)} a year on annual`}
        </p>
      </div>

      <div className="flex flex-col gap-[var(--space-xs)]">
        <TrackedLink
          place={`pricing:${plan.id}`}
          href={plan.cta.href}
          className={cn("s-btn w-full", plan.recommended ? "s-btn--primary" : "s-btn--ghost")}
        >
          {plan.cta.label}
        </TrackedLink>
        <p className={cn("text-center text-[13px] text-faint xl:min-h-[2lh]", (free || custom) && "max-xl:hidden")}>{!free && !custom ? paidNote : null}</p>
      </div>

      <ul className="flex flex-col gap-[var(--space-sm)] border-t border-line pt-[var(--space-lg)] text-[15px] text-muted">
        {lines.map((h) => (
          <li key={h} className="flex items-start gap-[var(--space-sm)]">
            <Check className={cn("mt-1 size-4 shrink-0", plan.recommended ? "text-primary" : "text-faint")} aria-hidden />
            <span className="min-w-0">{h}</span>
          </li>
        ))}
        {more > 0 && (
          <li className="pl-[28px]">
            <Link href="/pricing" className="s-link s-nowrap text-faint">
              {more} more on the pricing page
            </Link>
          </li>
        )}
      </ul>
    </div>
  );
}
