import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { HeroMotion } from "@/components/marketing/hero-motion";
import { WorkspacePreview } from "@/components/marketing/workspace-preview";

/**
 * Homepage hero on a 12-column grid: the headline in two lines (the second quieter), the pitch and
 * the actions beneath it, then the product. `HeroMotion` reveals the lines through masks.
 */
export function Hero() {
  return (
    <section id="top" aria-labelledby="hero-title" className="relative">
      <HeroMotion />
      <div className="mx-auto w-full max-w-[1240px] px-[clamp(20px,5vw,48px)] pb-[clamp(64px,8vw,112px)] pt-[clamp(32px,4vw,48px)]">
        <h1
          id="hero-title"
          className="mt-[clamp(32px,5vw,72px)] text-[clamp(44px,7vw,112px)] font-semibold leading-[0.94] tracking-[-0.055em] text-text"
        >
          <span className="block overflow-hidden pb-[0.08em]">
            <span data-hero="line" className="block">Analytics and data pipelines</span>
          </span>
          <span className="block overflow-hidden pb-[0.08em]">
            <span data-hero="line" className="block text-faint">on one copy of your data.</span>
          </span>
        </h1>

        <div className="mt-[clamp(40px,5vw,64px)] grid gap-10 border-t border-line pt-8 md:grid-cols-12 md:gap-6">
          <p data-hero="text" className="max-w-[44ch] text-[clamp(17px,1.4vw,19px)] leading-[1.6] text-muted md:col-span-6">
            Upload Excel or CSV, or connect PostgreSQL or MySQL. Clean the data with pipelines and SQL, ask questions in
            plain English, and share the dashboard.
          </p>

          <div data-hero="text" className="flex flex-col items-start gap-6 md:col-span-5 md:col-start-8 md:self-end">
            <div className="flex flex-wrap items-center gap-3 max-[420px]:w-full max-[420px]:flex-col">
              <Link
                href="/signup"
                className="btn-primary inline-flex h-12 items-center justify-center gap-2 rounded-md px-6 text-[15px] font-semibold max-[420px]:w-full"
              >
                Start for free
                <ArrowRight className="size-4" strokeWidth={2} aria-hidden />
              </Link>
              <Link
                href="/try"
                className="btn-ghost inline-flex h-12 items-center justify-center rounded-md px-6 text-[15px] font-semibold max-[420px]:w-full"
              >
                Try the sample data
              </Link>
            </div>
          </div>
        </div>

        <figure data-hero="media" className="mt-[clamp(56px,7vw,96px)]">
          <div className="figure-frame">
            <WorkspacePreview />
          </div>
          <figcaption className="mt-4 flex flex-wrap justify-between gap-x-6 gap-y-1 font-mono text-[11px] uppercase tracking-[0.08em] text-faint">
            <span>The SQL Workbench, with sample data</span>
            <span>Free during the beta · No card needed</span>
          </figcaption>
        </figure>
      </div>
    </section>
  );
}
