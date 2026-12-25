import { Check, Eye } from "lucide-react";

import SlideTextButton from "@/components/kokonutui/slide-text-button";
import { Announcement } from "@/components/marketing/announcement";
import { HeroSky } from "@/components/marketing/hero-sky";
import { DATABASE_LOGOS } from "@/components/marketing/integration-grid";
import { Shot } from "@/components/marketing/shot";
import { OrbitingCircles } from "@/components/ui/orbiting-circles";

import "./light-home.css";

/*
 * The homepage's sections, in order. Each has one idea: a short heading, a sentence or two, one visual.
 * Every number is the sample workspace's own (its screens are in public/product).
 */

function Head({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <div className="d-head">
      <h2 id={id} className="d-h2">
        {title}
      </h2>
      <p className="d-lead">{children}</p>
    </div>
  );
}

export function Actions({ place, more }: { place: string; more: { href: string; label: string } }) {
  return (
    <div className="d-act">
      <SlideTextButton place={place} href="/signup" text="Start for free" animateIn={false} className="d-btn d-btn--ink tracking-normal md:min-w-0" />
      <SlideTextButton place={place} href={more.href} text={more.label} animateIn={false} className="d-btn tracking-normal md:min-w-0" />
    </div>
  );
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

export function LightHero({ news }: { news: { text: string; href: string } | null }) {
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
        {news && <Announcement {...news} />}
        <p className="d-proof">
          <span>
            <Eye aria-hidden /> Read-only on your databases
          </span>
          <span>
            <Check aria-hidden /> Free in beta, no card
          </span>
        </p>
        <h1 id="hero-title" className="d-h1">
          Ask your database. <br />
          See how it got the&nbsp;answer.
        </h1>
        <p className="d-lead">
          Vyuham connects read-only to the databases you run, helps you clean the tables, and answers questions in plain
          English with the rows it used.
        </p>
        <Actions place="hero" more={{ href: "/try", label: "Try sample data" }} />
      </div>
    </section>
  );
}

export function ProductSection() {
  return (
    <section aria-labelledby="product-title" className="d-sec">
      <Head id="product-title" title="See what moved, and where it’s heading">
        Each chart on your dashboard says in plain words what changed. Turn on a forecast to see its range, and how far off it was before.
      </Head>
      <div className="d-screen">
        <Shot
          src="step-forecast"
          width={1888}
          height={1180}
          sizes="(min-width: 1180px) min(80vw, 1440px), (min-width: 641px) 95vw, 146vw"
          alt="A dashboard in Vyuham: “Total revenue up 25% in Nov 2026” above a revenue chart with a six-month forecast and its 95% range. The note says it was off by 7% on average on past periods."
        />
      </div>
    </section>
  );
}

const BENEFITS = [
  { title: "Ask without writing SQL", text: "Type a question in plain English. You get a chart, a one-line answer and the rows behind it." },
  { title: "See why a number changed", text: "The Why panel compares two periods and shows which part of the business drove the difference." },
  { title: "Clean a table once", text: "Remove duplicates and stop bad rows in a pipeline. Everyone then works from the same table." },
];

export function BenefitsSection() {
  return (
    <section aria-labelledby="benefits-title" className="d-sec d-split">
      <div>
        <h2 id="benefits-title" className="d-h2">
          Answers you can check
        </h2>
        <Points items={BENEFITS} />
      </div>
      <figure className="d-screen">
        <Shot
          src="check-worked"
          width={1888}
          height={1180}
          sizes="(min-width: 961px) 50vw, 146vw"
          alt="An answer in Vyuham with its working open: read the data in orders, added up revenue, grouped by channel. The 4 values add up to the total across all 5,475 rows."
        />
      </figure>
    </section>
  );
}

const SECURITY = [
  { title: "It can only read", text: "Vyuham asks for a database user that can only read. Nothing is written back." },
  { title: "Mask a column once", text: "Emails and phone numbers stay hidden from that role in every query, dashboard, export and share link." },
  { title: "The AI sees what you allow", text: "It gets the columns you can access. Values from masked columns are never sent." },
];

export function SecuritySection() {
  return (
    <section id="security" aria-labelledby="security-title" className="d-sec d-split d-split--flip">
      <div>
        <h2 id="security-title" className="d-h2">
          Your database stays as it is
        </h2>
        <Points items={SECURITY} />
      </div>
      <figure className="d-screen">
        <Shot
          src="check-masked"
          width={1888}
          height={1180}
          sizes="(min-width: 961px) 50vw, 146vw"
          alt="Rows previewed as a viewer in Vyuham: email addresses are shortened to their first letter and phone numbers are blank."
        />
      </figure>
    </section>
  );
}

function Points({ items }: { items: { title: string; text: string }[] }) {
  return (
    <ul className="d-points">
      {items.map(({ title, text }) => (
        <li key={title}>
          <h3>{title}</h3>
          <p>{text}</p>
        </li>
      ))}
    </ul>
  );
}
