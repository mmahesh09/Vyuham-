import { ArrowRight, Play } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { Fragment } from "react";

import SlideTextButton from "@/components/kokonutui/slide-text-button";
import { HeroSky } from "@/components/marketing/hero-sky";
import { DATABASE_LOGOS } from "@/components/marketing/integration-grid";
import { FeatureRail } from "@/components/marketing/feature-rail";
import { AskVisual, EngineeringVisual, LearningVisual } from "@/components/marketing/home-visuals";
import { Key } from "@/components/marketing/section-head";
import { RowField } from "@/components/marketing/row-field";
import { ServiceFigure } from "@/components/marketing/service-figure";
import { StageField, type Field } from "@/components/marketing/stage-field";
import { WhyExplorer } from "@/components/marketing/why-explorer";
import { StatusBadge } from "@/components/ui/status-badge";
import LogoCloud from "@/components/ui/logo-cloud-3";
import { OrbitingCircles } from "@/components/ui/orbiting-circles";
import type { FeatureId } from "@/content/features";
import { formatDate, type PostMeta } from "@/lib/blog";

import "./light-home.css";

/*
 * The homepage's sections, in order. The composition follows modal.com (the owner's reference, 2026-12-26); the colours,
 * type, words and pictures are Vyuham's. Every number is the sample workspace's own (its screens are in public/product).
 */

export function Actions({ place, more }: { place: string; more: { href: string; label: string } }) {
  return (
    <div className="d-act">
      <SlideTextButton place={place} href="/signup" text="Get started free" animateIn={false} className="d-btn d-btn--ink tracking-normal md:min-w-0" />
      <SlideTextButton place={place} href={more.href} text={more.label} animateIn={false} className="d-btn tracking-normal md:min-w-0" />
    </div>
  );
}

/** Keeps the product's name as it is when a browser translates the page. */
function brand(text: string) {
  return text.split("Vyuham").flatMap((part, i) => (i ? [<span key={i} translate="no">Vyuham</span>, part] : [part]));
}

function DbLogo({ name }: { name: string }) {
  const logo = DATABASE_LOGOS.find((l) => l.name === name);
  if (!logo) return null;
  return (
    <svg viewBox="0 0 24 24" fill={logo.color ?? "#0a0a0a"} className="d-logo" aria-hidden>
      <path d={logo.path} />
    </svg>
  );
}

/* ---------- Hero ---------- */

/** One span per word, so the words can arrive in turn. The spaces stay real text: it reads and copies as one line. */
function Words({ text, from = 0, className }: { text: string; from?: number; className?: string }) {
  return text.split(" ").map((word, i) => (
    <Fragment key={i}>
      {i > 0 && " "}
      <span className={className} style={{ "--i": from + i } as React.CSSProperties}>
        {word}
      </span>
    </Fragment>
  ));
}

/** Databases Vyuham reads and hosts that run them, by ring. */
const RINGS = [
  { radius: 430, seconds: 190, names: ["PostgreSQL", "Supabase", "MySQL", "Neon", "MariaDB"] },
  { radius: 590, seconds: 260, names: ["Google Cloud", "Render", "DigitalOcean", "MySQL", "Railway", "PostgreSQL", "Vultr"] },
];

export function LightHero() {
  return (
    <section id="top" aria-labelledby="hero-title" className="d-hero">
      <HeroSky />
      <div className="d-orbit" aria-hidden>
        <svg viewBox="-800 -800 1600 1600">
          {[270, 430, 590, 750].map((r) => (
            <circle key={r} r={r} />
          ))}
          <circle className="d-arc" r={430} pathLength={100} />
          <circle className="d-arc d-arc--b" r={590} pathLength={100} />
        </svg>
        {RINGS.map((ring, i) => (
          <OrbitingCircles key={ring.radius} radius={ring.radius} duration={ring.seconds} iconSize={58} path={false} reverse={i === 1} className="d-orb">
            {ring.names.map((name) => (
              <DbLogo key={name} name={name} />
            ))}
          </OrbitingCircles>
        ))}
      </div>

      <div className="d-hero__in">
        <h1 id="hero-title" className="d-h1 d-words">
          <Words text="All your data." /> <br />
          <Words text="One powerful workspace." from={3} className="d-hot" />
        </h1>
        <p className="d-lead">
          Connect your databases and files, build pipelines and analyse the results in one place today. Machine learning and AI agents are
          coming.
        </p>
        <Actions place="hero" more={{ href: "/platform", label: "Explore the platform" }} />
        <a href="#demo" className="d-watch">
          <Play aria-hidden /> Watch the demo
        </a>
      </div>
      <figure className="d-hero__shot">
        <div>
          <Image
            src="/product/dashboard.webp"
            alt="The Sales dashboard in Vyuham: revenue, orders, average order and customers, with charts of revenue over time and by product."
            width={2400}
            height={1500}
            sizes="(max-width: 40rem) 960px, (min-width: 1160px) 1080px, 94vw"
            priority
          />
        </div>
        <figcaption>The Sales dashboard in Vyuham, on sample data</figcaption>
      </figure>
      <LogoCloud />
    </section>
  );
}

/* ---------- The three services beside a rail that follows the scroll ---------- */

const SERVICES: { id: string; title: string; feature?: FeatureId; lead: string; points: { title: string; text: string; feature?: FeatureId }[]; more: { href: string; label: string }; visual: React.ReactNode; field: Field }[] = [
  {
    id: "data-analytics",
    title: "Ask a question, get a chart",
    lead: "Type a question in plain English. Vyuham gives you a chart, a one-line answer and the rows behind it.",
    points: [
      { title: "No SQL needed", text: "Ask the way you would ask a colleague. If you prefer SQL, the SQL Workbench is there too." },
      { title: "See what changed", text: "The Why panel compares two periods and shows which part of the business moved the number." },
      { title: "Honest forecasts", text: "Every forecast shows its range, and how far off it was on past periods." },
    ],
    more: { href: "/product/analytics", label: "Explore data analytics" },
    visual: <AskVisual />,
    field: "rows",
  },
  {
    id: "data-engineering",
    title: "Build pipelines you can trust",
    lead: "A pipeline cleans and combines your data, step by step. Only rows that pass your checks reach the tables your team uses.",
    points: [
      { title: "Clean in stages", text: "Remove duplicates, filter, join and add up, from raw data (Bronze) to finished tables (Gold)." },
      { title: "Bad data is stopped", text: "If a check stops the run, your dashboards keep the last good data." },
      { title: "Drafted by AI, approved by you", text: "Describe the table you need. Nothing will be saved until you approve the pipeline.", feature: "ai-pipelines" },
    ],
    more: { href: "/product/data-engineering", label: "Explore data engineering" },
    visual: <EngineeringVisual />,
    field: "lanes",
  },
  {
    id: "machine-learning",
    title: "Predict what comes next",
    feature: "machine-learning",
    lead: "Pick a column to predict. Vyuham will train several models and test each one on rows it has never seen.",
    points: [
      { title: "Compared with a guess", text: "You will see the accuracy in plain words, next to what a simple guess would score." },
      { title: "Reasons you can read", text: "See which columns mattered most to the prediction." },
      { title: "Results you can trace", text: "Save the predictions as a dataset that links back to its source." },
    ],
    more: { href: "/platform#ai-ml", label: "See what is coming" },
    visual: <LearningVisual />,
    field: "nodes",
  },
];

export function FeaturesSection() {
  return (
    <section id="how" aria-labelledby="how-title" className="d-sec d-features">
      <h2 id="how-title" className="d-h2">
        Turn raw data into <Key>answers you can check</Key>
      </h2>
      <div className="d-tour">
        <FeatureRail />
        <div className="d-tour__panels">
          {SERVICES.map(({ id, title, feature, lead, points, more, visual, field }) => (
            <article key={id} id={id} aria-labelledby={`${id}-title`} className="d-feature">
              <div className="d-feature__text">
                {feature && <StatusBadge feature={feature} className="mb-3" />}
                <h3 id={`${id}-title`}>{title}</h3>
                <p className="d-lead">{brand(lead)}</p>
                <ul className="d-points">
                  {points.map((p) => (
                    <li key={p.title}>
                      <h4>
                        {p.title} {p.feature && <StatusBadge feature={p.feature} className="ml-1 align-middle" />}
                      </h4>
                      <p>{p.text}</p>
                    </li>
                  ))}
                </ul>
                <Link href={more.href} className="d-btn d-btn--s d-more">
                  {more.label} <ArrowRight aria-hidden />
                </Link>
              </div>
              <div className="d-stage">
                <StageField kind={field} />
                {visual}
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------- The same three services as figures, each with the proof it owes you ---------- */

const PRINCIPLES = [
  {
    figure: <ServiceFigure kind="analytics" label="Four bars of rising height, drawn in orange dots." />,
    title: "Data analytics",
    text: "Vyuham checks every column, filter and date in your question before it runs the query.",
  },
  {
    figure: <ServiceFigure kind="engineering" label="Three stacked layers drawn in dots: bronze, silver and gold." />,
    title: "Data engineering",
    text: "After the first sync, a refresh can copy only new and changed rows, so your database does less work.",
  },
  {
    figure: <ServiceFigure kind="learning" label="A small network of nodes with a signal crossing it, drawn in orange dots." />,
    title: "Machine learning",
    feature: "machine-learning" as const,
    text: "Each model will be scored only on rows that were kept out of its training.",
  },
];

export function PrinciplesSection() {
  return (
    <section aria-labelledby="principles-title" className="d-band d-band--warm">
      <div className="d-in">
        <h2 id="principles-title" className="d-h2">
          Checked at every step
        </h2>
        <ol className="d-rules">
          {PRINCIPLES.map(({ figure, title, feature, text }, i) => (
            <li key={title}>
              <span className="d-rules__n" aria-hidden>
                {i + 1}
              </span>
              {figure}
              <h3>
                {title} {feature && <StatusBadge feature={feature} className="ml-1 align-middle" />}
              </h3>
              <p>{brand(text)}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ---------- One dot per row ---------- */

const PROOF = [
  { title: "The rows it used", text: "Each answer says how many rows it used, and lets you open them." },
  { title: "The steps it took", text: "Read orders, added up revenue, grouped by channel: every step, in order." },
  { title: "The sums, checked", text: "Vyuham adds up the bars and tells you whether they match the total." },
  { title: "What it understood", text: "“Total revenue, by channel, from orders.” If that is not what you meant, ask again in other words." },
];

export function RowsSection() {
  return (
    <section aria-labelledby="rows-title" className="d-band d-band--cool">
      <div className="d-evidence">
        <div className="d-in d-evidence__head">
          <h2 id="rows-title" className="d-h2">
            One answer, and every row behind it
          </h2>
          <p className="d-lead">Each dot is an order in the sample workspace. “Revenue by channel” used all 5,475 of them.</p>
        </div>
        <RowField />
      </div>
      <div className="d-in">
        <ul className="d-proof">
          {PROOF.map(({ title, text }) => (
            <li key={title}>
              <h3>{title}</h3>
              <p>{brand(text)}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ---------- Why did it change: the app's Why panel, on the sample's twelve months ---------- */

export function WhySection() {
  return (
    <section id="why" aria-labelledby="why-title" className="d-sec d-why">
      <div className="d-head">
        <h2 id="why-title" className="d-h2">
          See <Key>why a number changed</Key>
        </h2>
        <p className="d-lead">Choose a month. Vyuham compares it with the month before and names what moved the number.</p>
      </div>
      <WhyExplorer />
      <div className="w-foot">
        <p>From the sample workspace: twelve months, 5,475 orders. On your own dashboards, choose “Why?” above a chart.</p>
        <Link href="/try" className="d-btn">
          Try with sample data
        </Link>
      </div>
    </section>
  );
}

/* ---------- The three newest posts, as picture cards ---------- */

export function UpdatesSection({ posts }: { posts: PostMeta[] }) {
  return (
    <section aria-labelledby="updates-title" className="d-day d-day--next">
      <div className="d-in">
        <h2 id="updates-title" className="d-h2">
          From the blog
        </h2>
        <ul className="d-posts">
          {posts.map((post) => (
            <li key={post.slug}>
              <Link href={`/blog/${post.slug}`}>
                <span className="d-posts__art">
                  <Image src={post.cover} alt="" fill sizes="(min-width: 961px) 31vw, 92vw" />
                </span>
                <h3>{post.seoTitle ?? post.title}</h3>
                <p>{post.description}</p>
                <time dateTime={post.date}>{formatDate(post.date)}</time>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ---------- The last word ---------- */

export function ClosingSection() {
  return (
    <section id="pricing" aria-labelledby="closing-title" className="d-closing">
      <div className="d-closing__art" aria-hidden>
        <Image src="/product/hero-clouds.webp" alt="" fill sizes="(min-width: 961px) 70vw, 160vw" />
      </div>
      <div className="d-in">
        <h2 id="closing-title" className="d-h2">
          Start with one table. <br />
          <span className="d-hot">Ask your first question.</span>
        </h2>
        <Actions place="closing" more={{ href: "/pricing", label: "Compare plans" }} />
        <p className="d-small">Free during the beta. No card needed.</p>
      </div>
    </section>
  );
}
