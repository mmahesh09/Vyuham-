import Image from "next/image";

import { ArrowRight, Check, Lock, MessageSquareText, Workflow } from "lucide-react";

import { HeroAsk } from "@/components/marketing/hero-ask";
import { HeroLayers } from "@/components/marketing/hero-layers";
import { SiteNav } from "@/components/marketing/site-nav";
import { TrackedLink } from "@/components/marketing/tracked-link";

const HEADLINE = ["One platform. Your data.", "Your infrastructure. Your intelligence."] as const;
const TRUST = ["Free during the beta, no card", "Read-only connections", "Masked columns never reach the AI"];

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
 * Homepage hero (Stage): a dark stage lit orange from below. On the left the two-tone headline (quiet first
 * clause, bright second), one sentence and the actions; on the right Bronze, Silver and Gold as isometric
 * layers with the Ask plane over Gold. The real Sales dashboard follows in its own band.
 */
export function Hero() {
  return (
    <div className="relative isolate">
      <div className="s-stage">
        <SiteNav variant="overlay" />
        <section id="top" aria-labelledby="hero-title" className="s-hero s-hero--stage">
          <div className="s-container s-hero__split">
            <div className="s-hero__copy">
              <TrackedLink place="hero:announce" href="/platform" className="s-announce s-rise" style={{ "--i": 0 } as React.CSSProperties}>
                <span className="s-announce__tag">Platform</span>
                <span className="s-announce__text">Six areas in one workspace</span>
                <ArrowRight size={14} aria-hidden className="s-announce__arrow" />
              </TrackedLink>
              <h1 id="hero-title" className="s-h1 s-h1--stage" aria-label={`${HEADLINE[0]} ${HEADLINE[1]}`}>
                <span className="s-quiet">
                  <Words text={HEADLINE[0]} from={0} />
                </span>{" "}
                <Words text={HEADLINE[1]} from={HEADLINE[0].split(" ").length} />
              </h1>
              <p className="s-lead s-hero__lead s-rise" style={{ "--i": 11 } as React.CSSProperties}>
                Vyuham brings data engineering, analytics, AI, automation and operations into one workspace. Connect the databases you already run, use it in our cloud or on your own server, and keep control of your data and of who sees it.
              </p>
              <div className="s-hero__act s-rise" style={{ "--i": 13 } as React.CSSProperties}>
                <div className="s-actions">
                  <TrackedLink place="hero" href="/signup" className="s-btn s-btn--primary s-btn--split">
                    <span className="s-btn__label">Start for free</span>
                    <span className="s-btn__arrow" aria-hidden>
                      <span>→</span>
                    </span>
                  </TrackedLink>
                  <HeroAsk />
                </div>
                <ul className="s-trust" aria-label="What you get">
                  {TRUST.map((t) => (
                    <li key={t}>
                      <Check size={14} aria-hidden />
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="s-hero__art">
              <HeroLayers />
              {/* The product, in three moments from the sample workspace */}
              <div className="s-float s-float--answer" aria-hidden>
                <p className="s-float__head">
                  <MessageSquareText size={12} /> Ask · Revenue by month
                </p>
                <p className="s-float__body">Total revenue is up 27% in October.</p>
                <p className="s-float__meta">
                  <Check size={12} /> Columns, filters and dates checked
                </p>
              </div>
              <div className="s-float s-float--run" aria-hidden>
                <p className="s-float__head">
                  <Workflow size={12} /> Pipeline · orders → Gold
                </p>
                <p className="s-float__meta">
                  <span className="s-float__dot" /> Quality gate passed · merged by key
                </p>
              </div>
              <div className="s-float s-float--mask" aria-hidden>
                <Lock size={12} />
                <span className="s-float__mono">customer_email</span>
                <span className="s-float__pill">Masked</span>
              </div>
            </div>
          </div>
        </section>
      </div>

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
