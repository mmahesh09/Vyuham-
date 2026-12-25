import {
  Check,
  Clock,
  Database,
  Eye,
  FileSpreadsheet,
  ShieldCheck,
  Table2,
} from "lucide-react";
import Image from "next/image";

import SmoothTab from "@/components/kokonutui/smooth-tab";
import { CheckedArt, MaskedArt, ReadOnlyArt } from "@/components/marketing/flat-art";
import { DATABASE_LOGOS } from "@/components/marketing/integration-grid";
import { AiDraft, RevenueCard } from "@/components/marketing/live-cards";
import { MarketPiece } from "@/components/marketing/market-piece";
import { cropSizes, cropStyle, type Crop } from "@/components/marketing/shot-crop";
import { ClosingLight, HeroLight } from "@/components/marketing/hero-light";
import { Seen } from "@/components/marketing/seen";
import { TrackedLink } from "@/components/marketing/tracked-link";
import { OrbitingCircles } from "@/components/ui/orbiting-circles";

import "./light-home.css";

/*
 * The homepage, dark first with an off-white light theme: orbit rings, real product pieces, flat 2D drawings.
 * Every number is the sample workspace's own (live-cards.tsx, apple-story.tsx, dashboard.webp): change one, change all.
 */

function Head({ id, title, children }: { id: string; title: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="d-head">
      <h2 id={id} className="d-h2">
        {title}
      </h2>
      {children && <p className="d-lead">{children}</p>}
    </div>
  );
}

function Actions({ place, more }: { place: string; more: { href: string; label: string } }) {
  return (
    <div className="d-act">
      <TrackedLink place={place} href="/signup" className="d-btn d-btn--ink">
        Start for free
      </TrackedLink>
      <TrackedLink place={place} href={more.href} className="d-btn">
        {more.label}
      </TrackedLink>
    </div>
  );
}

const SAMPLE = { href: "/try", label: "Try sample data" };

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
      <HeroLight />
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
        <p className="d-proof">
          <span>
            <Eye aria-hidden /> Read-only on your databases
          </span>
          <span>
            <Check aria-hidden /> Free in beta, databases included, no card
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
        <Actions place="hero" more={SAMPLE} />
      </div>
    </section>
  );
}

/* ---------- The product itself ---------- */

/** The same screen in both of the app's themes. CSS shows the one that matches the page; the hidden one is lazy, so it isn't fetched. */
function Shot({ src, alt, ...props }: { src: string; width: number; height: number; sizes: string; alt: string }) {
  return (
    <>
      <Image {...props} alt={alt} src={`/product/${src}.webp`} className="d-shot__dark" />
      <Image {...props} alt={alt} src={`/product/${src}-light.webp`} className="d-shot__light" />
    </>
  );
}

/** One chart from the dashboard, for phones: revenue over time. */
const DASHBOARD_CROP = { x: 410, y: 663, w: 680, h: 658 };

/** `crop` is what phones show; a screen without one is left out there, because it has no part that reads at that size. */
const SCREENS: { src: string; alt: string; crop?: Crop }[] = [
  { src: "ai-sql", crop: { x: 470, y: 78, w: 720, h: 350 }, alt: "The SQL workbench in Vyuham: a query for revenue by region and month, with its results below." },
  { src: "ai-why", alt: "The Why panel in Vyuham: total amount rose 25% in November, and paid orders account for 95% of the change." },
];

export function ProductSection() {
  return (
    <section aria-labelledby="product-title" className="d-sec">
      <Head id="product-title" title="See what moved, and what moved it">
        The Sales dashboard<span className="d-wide">, the SQL workbench and the Why panel</span>
        <span className="d-phone"> and the SQL workbench</span>, on the sample workspace.
      </Head>
      <div className="d-shot">
        <div className="s-crop" style={cropStyle(DASHBOARD_CROP, 2400)}>
          <Shot
            src="dashboard"
            width={2400}
            height={1500}
            sizes={`${cropSizes(DASHBOARD_CROP, 2400)}, (min-width: 1180px) 1120px, 95vw`}
            alt="The Sales dashboard in Vyuham: revenue, orders, average order and customers, revenue over time, revenue by product, and a filters panel for date range, region and product."
          />
        </div>
        {SCREENS.map(({ src, alt, crop }) => (
          <figure key={src} className={crop ? "s-crop" : "d-wide"} style={crop && cropStyle(crop, 1808)}>
            <Shot
              src={src}
              width={1808}
              height={1130}
              sizes={`${crop ? cropSizes(crop, 1808) : "(max-width: 640px) 1px"}, (min-width: 1180px) 560px, 48vw`}
              alt={alt}
            />
          </figure>
        ))}
      </div>
    </section>
  );
}

/* ---------- Three reasons ---------- */

const REASONS = [
  { art: <ReadOnlyArt />, title: "Your database stays as it is", text: "Connections are read-only. Rows come out for analysis, and Vyuham never writes back." },
  { art: <CheckedArt />, title: "Every answer is checked first", text: "The AI plans, then Vyuham checks each column, filter and date against your tables before the query runs." },
  { art: <MaskedArt />, title: "Mask a column once", text: "It stays masked for that role in every query, dashboard, export and share link." },
];

export function ReasonsSection() {
  return (
    <section aria-labelledby="reasons-title" className="d-sec">
      <Head id="reasons-title" title="AI you can check, on data you control" />
      <ul className="d-bento">
        {REASONS.map(({ art, title, text }) => (
          <li key={title}>
            <Seen>{art}</Seen>
            <h3 className="d-h4">{title}</h3>
            <p>{text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ---------- The workspace: two working pieces ---------- */

export function WorkspaceSection() {
  return (
    <section id="numbers" aria-labelledby="work-title" className="d-sec">
      <Head id="work-title" title="Try both halves right here">
        These two cards work, on sample data. Drag across the chart, or approve the draft.
      </Head>
      <div className="d-work">
        <div>
          <div className="d-piece">
            <RevenueCard className="d-revenue" />
          </div>
          <h3 className="d-h4">Find the day revenue moved</h3>
          <p>Drag across the days or pick a channel. The total, the change and the split follow.</p>
        </div>
        <div>
          <div className="d-piece">
            <AiDraft />
          </div>
          <h3 className="d-h4">Describe the table you need</h3>
          <p>One sentence becomes five steps you can read. The AI test-runs them, then waits for you.</p>
        </div>
      </div>
    </section>
  );
}

/* ---------- Tabs ---------- */

const CHANNELS = [
  { name: "Direct", size: 100 },
  { name: "Email", size: 57 },
  { name: "Ads", size: 51 },
  { name: "Referral", size: 33 },
];

function AskPiece() {
  return (
    <div className="d-stack">
      <p className="d-ask">Revenue by channel</p>
      <div className="d-card d-answer">
        <p className="d-h4">Direct leads with 41% of total revenue</p>
        <ul>
          {CHANNELS.map((c) => (
            <li key={c.name}>
              <span>{c.name}</span>
              <i style={{ width: `${c.size * 0.72}%` }} />
            </li>
          ))}
        </ul>
        <small>3.2M of 7.8M comes from Direct</small>
      </div>
    </div>
  );
}

const STEPS = [
  { icon: Database, name: "Read orders", rows: "8 rows" },
  { icon: Table2, name: "Remove duplicates", rows: "7 rows" },
  { icon: ShieldCheck, name: "Quality gate", rows: "5 rows" },
  { icon: Check, name: "Daily revenue", rows: "3 totals" },
];

function PipelinePiece() {
  return (
    <ol className="d-stack d-steps">
      {STEPS.map(({ icon: Icon, name, rows }) => (
        <li key={name} className="d-card">
          <span className="d-chip">
            <Icon aria-hidden />
          </span>
          <b>{name}</b>
          <small>{rows}</small>
        </li>
      ))}
    </ol>
  );
}

function ConnectPiece() {
  return (
    <Seen>
      <ul className="d-card d-rows d-connect">
        <li>
          <DbLogo name="PostgreSQL" />
          <b>PostgreSQL</b>
          <small>Read-only</small>
        </li>
        <li>
          <Clock aria-hidden />
          <b>orders</b>
          <small>Syncs every hour</small>
          <i aria-hidden />
        </li>
        <li>
          <Clock aria-hidden />
          <b>customers</b>
          <small>Syncs every day</small>
          <i aria-hidden />
        </li>
        <li>
          <FileSpreadsheet aria-hidden />
          <b>targets.xlsx</b>
          <small>Uploaded</small>
          <i aria-hidden />
        </li>
      </ul>
    </Seen>
  );
}

const TABS = [
  { id: "connect", title: "Connect", head: "Start with the data you have", text: "Connect a database or drop in CSV, Excel, JSON or Parquet. Sync by the hour or by the day, and only the rows that changed come across.", piece: <ConnectPiece /> },
  { id: "ask", title: "Ask", head: "Ask it like you’d ask a colleague", text: "Type “revenue by channel” and get a chart with the headline written for you. Open it to see the rows it used and how it was worked out.", piece: <AskPiece /> },
  { id: "pipelines", title: "Pipelines", head: "Stop bad rows before the report", text: "Remove duplicates, filter rows and hold the failures at a quality gate. What passes goes into your Gold table.", piece: <PipelinePiece /> },
  { id: "forecast", title: "Forecast", head: "See where the line is heading", text: "Add a forecast and its 95% range to a line chart in one click. This chart runs the same method on real NSE prices.", piece: <MarketPiece /> },
];

export function TabsSection() {
  return (
    <section id="how" aria-labelledby="how-title" className="d-sec">
      <Head id="how-title" title="From your tables to an answer">
        The people who build the tables and the people who use them work in the same place.
      </Head>
      <SmoothTab
        className="d-tabs"
        label="What you can do in Vyuham"
        activeColor="d-tabs__on"
        activeTextColor="d-tabs__on-text"
        items={TABS.map((t) => ({
          id: t.id,
          title: t.title,
          content: (
            <div className="d-tab">
              <div>
                <h3 className="d-h3">{t.head}</h3>
                <p>{t.text}</p>
              </div>
              <div className="d-tab__art">{t.piece}</div>
            </div>
          ),
        }))}
      />
    </section>
  );
}

/* ---------- The close ---------- */

export function ClosingSection() {
  return (
    <section id="pricing" aria-labelledby="pricing-title" className="d-sec d-close">
      <div className="d-close__in">
        <ClosingLight />
        <div>
          <h2 id="pricing-title" className="d-h1">
            Connect one table. Ask it something.
          </h2>
          <p className="d-lead">Free during the beta. No card needed.</p>
          <Actions place="closing" more={{ href: "/pricing", label: "Compare plans" }} />
        </div>
      </div>
    </section>
  );
}
