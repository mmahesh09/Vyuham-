import Image from "next/image";

import { DATABASE_LOGOS } from "@/components/marketing/integration-grid";
import { PointerHighlight } from "@/components/ui/pointer-highlight";
import { SiteNav } from "@/components/marketing/site-nav";
import { TrackedLink } from "@/components/marketing/tracked-link";

/**
 * Homepage hero (Banner): the two-tone headline, one sentence and the two actions, then the real Sales
 * dashboard across the container, starting above the fold. Its caption names the databases it reads.
 */
export function Hero() {
  return (
    <div className="relative isolate">
      <SiteNav variant="overlay" />
      <section id="top" aria-labelledby="hero-title" className="s-hero">
        <div className="s-container">
          <h1 id="hero-title" className="s-h1">
            <PointerHighlight rectangleClassName="border-primary/70 dark:border-primary/70" pointerClassName="text-primary">
              One copy
            </PointerHighlight>{" "}
            of your data. <span className="s-quiet">Two teams working on it.</span>
          </h1>

          <div className="s-grid s-hero__row">
            <p className="s-lead s-hero__lead">
              Engineers build the tables and analysts ask the questions, under one set of access rules.
            </p>
            <div className="s-hero__act">
              <div className="s-actions">
                <TrackedLink place="hero" href="/signup" className="s-btn s-btn--primary">
                  Start for free
                </TrackedLink>
                <TrackedLink place="hero" href="/try" className="s-btn s-btn--ghost">
                  Try the sample data
                </TrackedLink>
              </div>
              <p className="s-terms">Free during the beta. No card needed.</p>
            </div>
          </div>
        </div>
      </section>

      <section aria-label="The product: a Sales dashboard" className="s-shot-band">
        <div className="s-container">
          <figure className="s-figure">
            <div className="s-shot">
              <Image
                src="/product/dashboard.webp"
                width={2400}
                height={1500}
                alt="A Sales dashboard in Vyuham: revenue, orders, average order and customers, with revenue over time and revenue by product, each chart opening with a sentence such as “Total amount up 25% in Nov 2026”."
                priority
                sizes="(min-width: 1440px) 1312px, 100vw"
              />
            </div>
            <figcaption id="databases" className="s-works s-anchor">
              <p className="s-caption">
                Upload Excel or CSV, or connect PostgreSQL, MySQL, SQL Server or Amazon Redshift wherever it’s hosted. Hosts are examples, not partners.
              </p>
              <div className="s-marquee" role="region" aria-label="Databases and hosts Vyuham connects to" tabIndex={0}>
                <div className="s-marquee__track">
                  {[0, 1].map((copy) => (
                    <ul key={copy} aria-hidden={copy === 1 || undefined}>
                      {DATABASE_LOGOS.map((l) => (
                        <li key={l.name}>
                          <svg viewBox="0 0 24 24" aria-hidden>
                            <path d={l.path} fill="currentColor" />
                          </svg>
                          {l.name}
                        </li>
                      ))}
                    </ul>
                  ))}
                </div>
              </div>
            </figcaption>
          </figure>
        </div>
      </section>
    </div>
  );
}
