"use client";

import { ArrowRight, Building2, Check, Landmark, Layers, Sprout, Zap, type LucideIcon } from "lucide-react";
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

/** One icon per plan id, growing with the plan. Unknown ids get none. */
const PLAN_ICONS: Partial<Record<string, LucideIcon>> = {
  free: Sprout,
  starter: Zap,
  pro: Layers,
  business: Building2,
  enterprise: Landmark,
};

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
  const compact = start && plans.length > 3;

  return (
    <section className="relative w-full py-16 sm:py-24">
      {/* Embedded (start-aligned) it sits on the page's 1240px grid and fits all plans in one row on wide screens. */}
      <div className={cn("mx-auto w-full", start ? "max-w-[1200px] px-[clamp(16px,4vw,32px)]" : "max-w-[1480px] px-[clamp(16px,4vw,48px)]")}>
        <div className={cn("mb-12 flex flex-col", start ? "items-start text-left" : "items-center text-center")}>
          {eyebrow && <div className="mb-6">{eyebrow}</div>}
          <Heading className="mb-4 max-w-3xl text-balance font-display text-[clamp(32px,4vw,48px)] font-semibold leading-[1.06] tracking-[-0.03em] text-text">
            {title}
          </Heading>
          <p className="max-w-xl text-balance text-[16.5px] leading-relaxed text-muted">{subtitle}</p>

          <div className="mt-9 flex items-center gap-3" role="group" aria-label="Billing period">
            <span className={cn("text-sm font-medium", annual ? "text-faint" : "text-text")}>Monthly</span>
            <button
              type="button"
              role="switch"
              aria-checked={annual}
              aria-label="Bill annually"
              onClick={() => setAnnual((a) => !a)}
              className="relative flex h-6 w-11 cursor-pointer items-center rounded-full bg-surface-2 ring-1 ring-line transition-colors hover:bg-line focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight"
            >
              <span
                className={cn(
                  "absolute size-4 rounded-full bg-text transition-transform duration-200 ease-out motion-reduce:transition-none",
                  annual ? "translate-x-6" : "translate-x-1",
                )}
              />
            </button>
            <span className={cn("flex items-center gap-2 text-sm font-medium", annual ? "text-text" : "text-faint")}>
              Annually
              <span className="rounded-full border border-line-strong px-2 py-0.5 text-[12px] text-highlight">
                Save {annualDiscountPercent}%
              </span>
            </span>
          </div>
        </div>

        <div
          className={cn(
            "grid w-full grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:items-start",
            compact ? "xl:grid-cols-5 xl:gap-3" : start ? "lg:gap-5" : "2xl:grid-cols-5",
          )}
        >
          {plans.map((plan) => (
            <PlanCard key={plan.id} plan={plan} annual={annual} paidNote={paidNote} compact={compact} maxHighlights={maxHighlights} />
          ))}
        </div>

        {after && <div className="mt-8">{after}</div>}
        {footnote && <div className="mt-10 text-center text-sm text-faint">{footnote}</div>}
      </div>
    </section>
  );
}

function PlanCard({
  plan,
  annual,
  paidNote,
  compact = false,
  maxHighlights,
}: {
  plan: PricingPlan;
  annual: boolean;
  paidNote?: string;
  compact?: boolean;
  maxHighlights?: number;
}) {
  const custom = plan.monthlyPrice === null;
  const free = plan.monthlyPrice === 0;
  const shown = custom ? null : annual && plan.annualPrice !== null ? Math.round(plan.annualPrice / 12) : plan.monthlyPrice;
  const savings = !custom && !free && plan.annualPrice !== null ? plan.monthlyPrice! * 12 - plan.annualPrice : 0;
  const Icon = PLAN_ICONS[plan.id];
  const lines = maxHighlights ? plan.highlights.slice(0, maxHighlights) : plan.highlights;
  const more = plan.highlights.length - lines.length;

  return (
    <div
      className={cn(
        "relative flex min-w-0 flex-col rounded-2xl border p-7 transition-colors",
        compact && "xl:p-5",
        plan.recommended
          ? "border-line-strong bg-surface-2"
          : "border-line bg-surface hover:border-line-strong",
      )}
    >
      {plan.recommended && (
        <span className="absolute inset-x-8 -top-px h-px bg-gradient-to-r from-transparent via-primary to-transparent" aria-hidden />
      )}
      {/* Icon and badge share the top row, so the badge never narrows the description. */}
      <div className="mb-5">
        {(Icon || plan.recommended) && (
          <div className="mb-4 flex min-h-10 items-center justify-between gap-3">
            {Icon ? (
              <span
                className={cn(
                  "flex size-10 items-center justify-center rounded-lg border",
                  plan.recommended ? "border-line-strong bg-bg text-primary" : "border-line-strong bg-bg text-muted",
                )}
              >
                <Icon className="size-[18px]" strokeWidth={1.75} aria-hidden />
              </span>
            ) : (
              <span />
            )}
            {plan.recommended && (
              <span className="shrink-0 rounded-full border border-primary px-2 py-0.5 text-[12px] font-medium text-primary">
                Recommended
              </span>
            )}
          </div>
        )}
        <h3 className="text-lg font-semibold text-text">{plan.name}</h3>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">{plan.description}</p>
      </div>

      <div className="mb-1 flex items-baseline gap-1.5">
        <span className="font-display text-[40px] font-semibold leading-none tracking-[-0.035em] text-text tabular-nums">{shown === null ? "Custom" : inr(shown)}</span>
        {shown !== null && <span className="text-sm font-medium text-faint">{free ? "/ forever" : "/ month"}</span>}
      </div>
      <p className="mb-6 min-h-[1.25rem] text-[12.5px] text-faint">
        {custom
          ? "Priced for your organization"
          : free
            ? "No card needed"
            : annual
              ? `${inr(plan.annualPrice!)} billed yearly · save ${inr(savings)}`
              : `Billed monthly · ${inr(plan.annualPrice!)} a year on annual`}
      </p>

      <TrackedLink
        place={`pricing:${plan.id}`}
        href={plan.cta.href}
        className={cn(
          "flex h-10 w-full items-center justify-center gap-2 rounded-lg text-sm font-medium transition-colors",
          plan.recommended
            ? "btn-primary"
            : "btn-ghost",
        )}
      >
        {plan.cta.label}
        {plan.recommended && <ArrowRight className="size-4" aria-hidden />}
      </TrackedLink>
      <p className="mt-2 min-h-[1rem] text-center text-[11.5px] text-faint">{!free && !custom ? paidNote : null}</p>

      <div className="my-5 h-px w-full bg-line" />

      <ul className="flex flex-col gap-3 text-sm text-muted">
        {lines.map((h) => (
          <li key={h} className="flex items-start gap-2.5">
            <Check className={cn("mt-0.5 size-4 shrink-0", plan.recommended ? "text-primary" : "text-faint")} aria-hidden />
            <span className="min-w-0">{h}</span>
          </li>
        ))}
        {more > 0 && (
          <li className="pl-[26px]">
            <Link href="/pricing" className="text-faint underline-offset-4 transition-colors hover:text-text hover:underline">
              {more} more on the pricing page
            </Link>
          </li>
        )}
      </ul>
    </div>
  );
}
