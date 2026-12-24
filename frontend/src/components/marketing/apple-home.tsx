import Image from "next/image";

import DotField from "@/components/kokonutui/dot-field";
import { AskDemo } from "@/components/marketing/apple-ask";
import { RoleTable } from "@/components/marketing/apple-story";
import {
  DatabasesVisual,
  ForecastVisual,
  PipelineVisual,
  QualityVisual,
  SqlVisual,
  WhyVisual,
} from "@/components/marketing/apple-visuals";
import { Floor } from "@/components/marketing/apple-backdrop";
import { KeepVisual, MaskEverywhere } from "@/components/marketing/apple-extras";
import { HeroFilm } from "@/components/marketing/apple-film";
import { AiDraft, AlsoReads, LiveRevenue } from "@/components/marketing/live-cards";
import { TrackedLink } from "@/components/marketing/tracked-link";

import "./apple-home.css";
import "./apple-story.css";

/** A section's headline and its one sentence: centred, or `side` by side across the page. */
function Head({ id, title, side = false, children }: { id: string; title: string; side?: boolean; children?: React.ReactNode }) {
  return (
    <div className={side ? "a-head a-head--side" : "a-head"}>
      <h2 id={id} className="a-h2">
        {title}
      </h2>
      {children && <p className="a-lead">{children}</p>}
    </div>
  );
}

/** The two actions, the same pair at the top and the bottom of the page. */
function Actions({ place, more }: { place: string; more: { href: string; label: string } }) {
  return (
    <div className="a-act">
      <TrackedLink place={place} href="/signup" className="s-btn s-btn--primary">
        Start for free
      </TrackedLink>
      <TrackedLink place={place} href={more.href} className="a-more">
        {more.label}
      </TrackedLink>
    </div>
  );
}

export function AppleHero() {
  return (
    <section id="top" aria-labelledby="hero-title" className="a-sec a-hero">
      <div className="a-head">
        <h1 id="hero-title" className="a-h1">
          <span>One platform. Your data.</span> <span>Your infrastructure. Your&nbsp;intelligence.</span>
        </h1>
        <p className="a-lead">Data engineering and analytics in one workspace, on the databases you already run.</p>
        <Actions place="hero" more={{ href: "/try", label: "Try it with sample data" }} />
      </div>
      <HeroFilm />
    </section>
  );
}

export function GlanceSection() {
  return (
    <section id="numbers" aria-labelledby="numbers-title" className="a-sec a-sec--glance">
      <Head side id="numbers-title" title="Your numbers. At a glance.">
        Revenue, orders, products and customers on one live dashboard.
      </Head>
      <div className="a-screen a-screen--dashboard">
        <div>
          <Image
            src="/product/dashboard.webp"
            width={2400}
            height={1500}
            sizes="(min-width: 1240px) 1156px, (min-width: 761px) 95vw, 180vw"
            alt="The Sales dashboard in Vyuham: revenue, orders, average order and customers, revenue over time, revenue by product, and a filters panel for date range, region and product."
          />
        </div>
      </div>
      <LiveRevenue />
    </section>
  );
}

/** `shape` sets the tile's width and ground in the grid. Each drawing uses the sample workspace's own numbers. */
const TILES: { title: string; text: string; shape: "wide" | "split" | "long" | "short" | "dark"; visual: React.ReactNode }[] = [
  {
    title: "Clean your data on a canvas.",
    text: "Remove duplicates, filter rows and stop bad ones at a quality gate before they reach your Gold table.",
    shape: "wide",
    visual: <PipelineVisual />,
  },
  { title: "See what comes next.", text: "A forecast on your chart, with the range it expects.", shape: "long", visual: <ForecastVisual /> },
  { title: "Know why it moved.", text: "Why shows which segments drove the change.", shape: "short", visual: <WhyVisual /> },
  {
    title: "Let AI draft it. You approve it.",
    text: "Say which table you need. The AI Data Engineer writes the pipeline and test-runs it on your data.",
    shape: "split",
    visual: <AiDraft />,
  },
  { title: "Write SQL with help.", text: "AI drafts, explains and fixes your query.", shape: "dark", visual: <SqlVisual /> },
  { title: "Catch the unusual.", text: "Checks run each time your data refreshes.", shape: "long", visual: <QualityVisual /> },
];

export function WorkSection() {
  return (
    <section id="how" aria-labelledby="how-title" className="a-sec a-soft">
      <Head side id="how-title" title="One place to work.">
        Engineers build the tables. Analysts ask about them. Everyone works on the same data.
      </Head>
      <div className="a-tiles">
        {TILES.map((t) => (
          <article key={t.title} className={`a-tile a-tile--${t.shape}`}>
            <div className="a-tile__text">
              <h3 className="a-h3">{t.title}</h3>
              <p>{t.text}</p>
            </div>
            {t.visual}
          </article>
        ))}
      </div>
    </section>
  );
}

export function AskSection() {
  return (
    <section id="intelligence" aria-labelledby="intelligence-title" className="a-sec">
      <Head id="intelligence-title" title="Just ask.">
        Type a question in plain English. Get a chart and a one-line answer.
      </Head>
      <AskDemo />
      <ul className="a-facts">
        <li>
          <b>Checked.</b> Every column, filter and date is checked against your tables before the query runs.
        </li>
        <li>
          <b>Shown.</b> Each answer says which rows it used and how it was worked out.
        </li>
        <li>
          <b>Logged.</b> Every AI request is written to the log.
        </li>
      </ul>
    </section>
  );
}

export function DatabasesSection() {
  return (
    <section id="databases" aria-labelledby="databases-title" className="a-sec a-soft a-clip">
      <Floor field="sides" />
      <Head id="databases-title" title="Works with what you run.">
        Vyuham reads your databases. It never writes to them.
      </Head>
      <DatabasesVisual />
      <AlsoReads />
    </section>
  );
}

export function PrivacySection() {
  return (
    <section id="privacy" aria-labelledby="privacy-title" className="a-sec">
      <Head id="privacy-title" title="Private by role.">
        Mask a column once. It stays masked in every query, dashboard, export and link.
      </Head>
      <RoleTable />
      <MaskEverywhere />
    </section>
  );
}

export function PriceSection() {
  return (
    <section id="pricing" aria-labelledby="pricing-title" className="a-sec a-soft a-dots">
      <DotField className="a-dots__field a-dots__field--warm">
      <p className="a-zero" aria-hidden>
        ₹0
      </p>
      <Head id="pricing-title" title="Free during the beta.">
        No card needed. Keep everything you build.
      </Head>
      <Actions place="closing" more={{ href: "/pricing", label: "Compare every plan" }} />
      <KeepVisual />
      </DotField>
    </section>
  );
}
