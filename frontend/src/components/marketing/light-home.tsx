import { ArrowRight } from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import SlideTextButton from "@/components/kokonutui/slide-text-button";
import { HeroSky } from "@/components/marketing/hero-sky";
import { DATABASE_LOGOS } from "@/components/marketing/integration-grid";
import { FeatureRail } from "@/components/marketing/feature-rail";
import { AskVisual, EngineeringVisual, LearningVisual, MaskedVisual, ReaderVisual, ServerVisual } from "@/components/marketing/home-visuals";
import { RowField } from "@/components/marketing/row-field";
import { ServiceFigure } from "@/components/marketing/service-figure";
import { StageField, type Field } from "@/components/marketing/stage-field";
import LogoCloud from "@/components/ui/logo-cloud-3";
import { OrbitingCircles } from "@/components/ui/orbiting-circles";
import { formatDate, type PostMeta } from "@/lib/blog";

import "./light-home.css";

/*
 * The homepage's sections, in order. The composition follows modal.com (the owner's reference, 2026-12-26); the colours,
 * type, words and pictures are Vyuham's. Every number is the sample workspace's own (its screens are in public/product).
 */

export function Actions({ place, more }: { place: string; more: { href: string; label: string } }) {
  return (
    <div className="d-act">
      <SlideTextButton place={place} href="/signup" text="Start for free" animateIn={false} className="d-btn d-btn--ink tracking-normal md:min-w-0" />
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
          Interrogate your data. <br />
          <span className="d-hot">Scrutinise every&nbsp;answer.</span>
        </h1>
        <p className="d-lead">
          <span translate="no">Vyuham</span> unites data analytics, data engineering and machine learning in one workspace. It reads your databases
          without altering them, and substantiates each answer with the rows it consulted.
        </p>
        <Actions place="hero" more={{ href: "/try", label: "Try sample data" }} />
      </div>
      <LogoCloud />
    </section>
  );
}

/* ---------- The three services beside a rail that follows the scroll ---------- */

const SERVICES: { id: string; title: string; status?: string; lead: string; points: { title: string; text: string }[]; more: { href: string; label: string }; visual: React.ReactNode; field: Field }[] = [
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
      { title: "Drafted by AI, ratified by you", text: "Describe the table you require. Nothing is saved until you approve the pipeline." },
    ],
    more: { href: "/product/data-engineering", label: "Explore data engineering" },
    visual: <EngineeringVisual />,
    field: "lanes",
  },
  {
    id: "machine-learning",
    title: "Machine learning, held to account",
    status: "Rolling out",
    lead: "Nominate a column to predict. Vyuham trains several models and appraises each on rows it has never encountered.",
    points: [
      { title: "Measured against a guess", text: "Accuracy is stated in plain words, beside what mere guessing would achieve." },
      { title: "Influences, revealed", text: "See which columns weighed most heavily upon the prediction." },
      { title: "Predictions with provenance", text: "Preserve the results as a dataset, its lineage traced to the source." },
    ],
    more: { href: "/pricing", label: "See which plans include it" },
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
          {SERVICES.map(({ id, title, status, lead, points, more, visual, field }) => (
            <article key={id} id={id} aria-labelledby={`${id}-title`} className="d-feature">
              <div className="d-feature__text">
                {status && <p className="d-status">{status}</p>}
                <h3 id={`${id}-title`}>{title}</h3>
                <p className="d-lead">{brand(lead)}</p>
                <ul className="d-points">
                  {points.map((p) => (
                    <li key={p.title}>
                      <h4>{p.title}</h4>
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
    text: "For every question the AI submits a plan. Vyuham verifies each column, filter and date in it before the query proceeds.",
  },
  {
    figure: <ServiceFigure kind="engineering" label="Three stacked layers drawn in dots: bronze, silver and gold." />,
    title: "Data engineering",
    text: "After the initial sync, a refresh can convey only new and amended rows, sparing your database needless exertion.",
  },
  {
    figure: <ServiceFigure kind="learning" label="A small network of nodes with a signal crossing it, drawn in orange dots." />,
    title: "Machine learning",
    status: "Rolling out",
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
          {PRINCIPLES.map(({ figure, title, status, text }, i) => (
            <li key={title}>
              <span className="d-rules__n" aria-hidden>
                {i + 1}
              </span>
              {figure}
              <h3>
                {title} {status && <span className="d-status">{status}</span>}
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

/* ---------- Three cards: the drawing in its frame, the words under it ---------- */

const CARDS = [
  {
    visual: <MaskedVisual />,
    title: "Discretion, enforced once",
    text: "Mask a column and it stays concealed from that role in every query, dashboard, export and share link. Masked values never reach the AI.",
  },
  {
    visual: <ReaderVisual />,
    title: "Access confined to reading",
    text: "Every session is read-only. Should your login possess the power to alter data, Vyuham alerts you and supplies the SQL for one that cannot.",
  },
  {
    visual: <ServerVisual />,
    title: "Our cloud, or your own premises",
    text: "Operate the entire platform yourself with Docker Compose. AI and outgoing email remain dormant until an administrator enables them.",
  },
];

export function ControlSection() {
  return (
    <section id="security" aria-labelledby="security-title" className="d-sec d-control">
      <div className="d-head">
        <h2 id="security-title" className="d-h2">
          Sovereignty over your data, by design
        </h2>
        <p className="d-lead">Two-factor sign-in and sign-in history accompany every plan. Workspace roles and an audit log distinguish the larger ones.</p>
      </div>
      <ul className="d-cards">
        {CARDS.map(({ visual, title, text }) => (
          <li key={title}>
            {visual}
            <div>
              <h3>{title}</h3>
              <p>{brand(text)}</p>
            </div>
          </li>
        ))}
      </ul>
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
