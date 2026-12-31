import { ArrowRight } from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import SlideTextButton from "@/components/kokonutui/slide-text-button";
import { HeroSky } from "@/components/marketing/hero-sky";
import { DATABASE_LOGOS } from "@/components/marketing/integration-grid";
import { FeatureRail } from "@/components/marketing/feature-rail";
import { AskVisual, EngineeringVisual, LearningVisual } from "@/components/marketing/home-visuals";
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
        <h1 id="hero-title" className="d-h1">
          All your data. <br />
          <span className="d-hot">One powerful workspace.</span>
        </h1>
        <p className="d-hero__sub">Connect. Transform. Analyse. Understand.</p>
        <p className="d-lead">
          Bring your databases, data pipelines and analytics together in one platform. <span translate="no">Vyuham</span> helps teams turn raw data
          into reliable insights with transparency and control.
        </p>
        <Actions place="hero" more={{ href: "/platform", label: "Explore the platform" }} />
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
    title: "Data analytics that explains itself",
    lead: "Pose a question in plain English. Vyuham returns a chart, a succinct verdict and the rows that corroborate it.",
    points: [
      { title: "Fluent without SQL", text: "Articulate the question as you would to a colleague. The SQL Workbench awaits those who prefer it." },
      { title: "Causes, elucidated", text: "The Why panel contrasts two periods and isolates the part of the business that drove the change." },
      { title: "Candid forecasts", text: "Every projection discloses its range, and how far it strayed on past periods." },
    ],
    more: { href: "/product/analytics", label: "Explore data analytics" },
    visual: <AskVisual />,
    field: "rows",
  },
  {
    id: "data-engineering",
    title: "Data engineering of exacting rigour",
    lead: "Compose a pipeline on a canvas. Only rows that withstand your checks reach the table your organisation relies upon.",
    points: [
      { title: "Refined in stages", text: "Deduplicate, filter, join and aggregate, progressing from Bronze to Gold." },
      { title: "Defects, intercepted", text: "Should a check halt the run, dashboards retain the last sound data." },
      { title: "Drafted by AI, ratified by you", text: "Describe the table you require. Nothing is saved until you approve the pipeline.", feature: "ai-pipelines" },
    ],
    more: { href: "/product/data-engineering", label: "Explore data engineering" },
    visual: <EngineeringVisual />,
    field: "lanes",
  },
  {
    id: "machine-learning",
    title: "Machine learning, held to account",
    feature: "machine-learning",
    lead: "Nominate a column to predict. Vyuham trains several models and appraises each on rows it has never encountered.",
    points: [
      { title: "Measured against a guess", text: "Accuracy is stated in plain words, beside what mere guessing would achieve." },
      { title: "Influences, revealed", text: "See which columns weighed most heavily upon the prediction." },
      { title: "Predictions with provenance", text: "Preserve the results as a dataset, its lineage traced to the source." },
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
        From raw records to defensible conclusions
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
    text: "Every question becomes a plan. Vyuham verifies each column, filter and date in it before the query proceeds.",
  },
  {
    figure: <ServiceFigure kind="engineering" label="Three stacked layers drawn in dots: bronze, silver and gold." />,
    title: "Data engineering",
    text: "After the initial sync, a refresh can convey only new and amended rows, sparing your database needless exertion.",
  },
  {
    figure: <ServiceFigure kind="learning" label="A small network of nodes with a signal crossing it, drawn in orange dots." />,
    title: "Machine learning",
    feature: "machine-learning" as const,
    text: "No model is commended on familiar evidence. Each must prove itself on rows withheld from its training.",
  },
];

export function PrinciplesSection() {
  return (
    <section aria-labelledby="principles-title" className="d-band d-band--warm">
      <div className="d-in">
        <h2 id="principles-title" className="d-h2">
          Three disciplines, one standard of proof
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
  { title: "The evidence, enumerated", text: "Each answer declares how many rows it consulted, and lets you inspect them." },
  { title: "The reasoning, laid bare", text: "Read orders, added up revenue, grouped by channel: every step, in sequence." },
  { title: "The arithmetic, reconciled", text: "Vyuham sums the bars and tells you whether they equal the total." },
  { title: "The interpretation, disclosed", text: "“Total revenue, by channel, from orders.” If that misreads you, rephrase and ask again." },
];

export function RowsSection() {
  return (
    <section aria-labelledby="rows-title" className="d-band d-band--cool">
      <div className="d-evidence">
        <div className="d-in d-evidence__head">
          <h2 id="rows-title" className="d-h2">
            One conclusion, and the evidence beneath it
          </h2>
          <p className="d-lead">Each dot represents an order in the sample workspace. “Revenue by channel” consulted all 5,475 of them.</p>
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
          Every change, called to account
        </h2>
        <p className="d-lead">Select a month. Vyuham sets it against the one before and names the part of the business that moved the figure.</p>
      </div>
      <WhyExplorer />
      <div className="w-foot">
        <p>Drawn from the sample workspace: twelve months, 5,475 orders. On your own dashboards, choose “Why?” above a chart.</p>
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
          Recent writing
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
          Entrust it with one table. <br />
          <span className="d-hot">Pose a formidable question.</span>
        </h2>
        <Actions place="closing" more={{ href: "/pricing", label: "Compare plans" }} />
        <p className="d-small">Free during the beta. No card needed.</p>
      </div>
    </section>
  );
}
