import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { Shot } from "@/components/marketing/product-story";
import { SiteNav } from "@/components/marketing/site-nav";
import { TrackedLink } from "@/components/marketing/tracked-link";
import { container, h1, lede, pill, quiet } from "@/components/marketing/tokens";

/**
 * Homepage hero: a left-aligned two-tone headline, then a real screenshot of a dashboard in the app,
 * tilted back slightly and fading into the page. The only light is the layout's faint glow from the top.
 */
export function Hero() {
  return (
    <div className="relative isolate">
      <SiteNav variant="overlay" />
      <section id="top" aria-labelledby="hero-title" className="pt-[clamp(56px,10vh,120px)]">
        <div className={`${container} flex flex-col items-start gap-7`}>
          <Link
            href="/signup"
            className="group inline-flex items-center gap-2.5 rounded-full border border-line-strong bg-surface/60 py-1 pl-1 pr-3.5 text-[13px] text-text backdrop-blur-sm transition-colors hover:border-white/30"
          >
            <span className="rounded-full bg-primary px-2 py-0.5 text-[11.5px] font-semibold text-primary-foreground">Beta</span>
            Free during the beta. No card needed.
            <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </Link>

          <h1 id="hero-title" className={h1}>
            One copy of your data. <span className={`${quiet} sm:block`}>Two teams working on it.</span>
          </h1>

          <p className={`${lede} max-w-[54ch]`}>
            Engineers build the tables, analysts ask the questions, and the same access rules hold for both. Upload Excel or
            CSV, or connect PostgreSQL or MySQL.
          </p>

          <div className="flex flex-wrap gap-3 max-[420px]:w-full max-[420px]:flex-col">
            <TrackedLink place="hero" href="/signup" className={`btn-primary ${pill}`}>
              Start for free
              <ArrowRight className="size-4" aria-hidden />
            </TrackedLink>
            <TrackedLink place="hero" href="/try" className={`btn-ghost ${pill}`}>
              Try the sample data
            </TrackedLink>
          </div>
        </div>

        <div className="mx-auto mt-[clamp(56px,8vw,96px)] w-full max-w-[1320px] px-[clamp(16px,4vw,32px)] [perspective:2400px]">
          <Shot
            src="/product/dashboard.webp"
            width={2400}
            height={1500}
            alt="A Sales dashboard in Vyuham: revenue, orders, average order and customers, with revenue over time and revenue by product, each chart opening with a sentence such as “Total amount up 25% in Nov 2026”."
            priority
            fade
            sizes="(min-width: 1320px) 1260px, 100vw"
            className="hero-shot max-sm:w-[170%] max-sm:max-w-none"
          />
        </div>
      </section>
    </div>
  );
}
