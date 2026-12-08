import Image from "next/image";

import { SiteNav } from "@/components/marketing/site-nav";
import { TrackedLink } from "@/components/marketing/tracked-link";

const HEADLINE = ["Engineers build the tables.", "Analysts ask them in plain English."] as const;

/** One headline clause, word by word: each word rises out of its mask 55ms after the one before (see .s-mw). */
function Words({ text, from }: { text: string; from: number }) {
  return text.split(" ").map((word, i) => (
    <span key={i} aria-hidden>
      {i > 0 && " "}
      <span className="s-mw">
        <span className="s-rise" style={{ "--i": from + i } as React.CSSProperties}>
          {word}
        </span>
      </span>
    </span>
  ));
}

/**
 * Homepage hero (Banner): the two-tone headline, one sentence and the two actions, then the real Sales
 * dashboard across the container, starting above the fold.
 */
export function Hero() {
  return (
    <div className="relative isolate">
      <SiteNav variant="overlay" />
      <section id="top" aria-labelledby="hero-title" className="s-hero">
        <div className="s-container">
          <h1 id="hero-title" className="s-h1 s-h1--s"aria-label={`${HEADLINE[0]} ${HEADLINE[1]}`}>
            <Words text={HEADLINE[0]} from={0} />{" "}
            <span className="s-quiet">
              <Words text={HEADLINE[1]} from={HEADLINE[0].split(" ").length} />
            </span>
          </h1>

          <div className="s-grid s-hero__row">
            <p className="s-lead s-hero__lead s-rise" style={{ "--i": 11 } as React.CSSProperties}>
              Vyuham brings data engineering and analytics together on one copy of your data. Engineers connect
              databases and build pipelines with quality checks. Analysts ask questions in plain English and share
              dashboards, with sensitive columns masked by role.
            </p>
            <div className="s-hero__act s-rise" style={{ "--i": 13 } as React.CSSProperties}>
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
          </figure>
        </div>
      </section>
    </div>
  );
}
