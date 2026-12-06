import {
  Bell,
  BookOpen,
  Gauge,
  LayoutDashboard,
  LayoutTemplate,
  Link2,
  MessageSquareText,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Webhook,
  Workflow,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { LINKEDIN_URL, RSS_ALTERNATE, SITE_URL } from "@/lib/site";
import { FactRows, Facts, Shot, ShippedIndex, type Shipped } from "@/components/marketing/product-story";
import { Hero } from "@/components/marketing/hero";
import { HostingGlobe } from "@/components/marketing/hosting-globe";
import { IsoFigure } from "@/components/marketing/iso/iso-figure";
import { Reveal } from "@/components/marketing/reveal";
import { MaskedTable } from "@/components/marketing/product-cards";
import { FooterCta, SiteFooter } from "@/components/marketing/site-footer";
import { TrackedLink } from "@/components/marketing/tracked-link";
import { DarkGrid, type GridFeature } from "@/components/ui/dark-grid";
import { LogoCloud } from "@/components/ui/logo-cloud-2";
import { PricingSection } from "@/components/ui/pricing-section";
import { PLAN_CONFIG } from "@/features/billing/plans";
import { PAID_NOTE, PRICE_FOOTNOTE, PRICING_PLANS } from "@/features/billing/pricing-plans";

const SITE_NAME = "Vyuham";
/** The plans shown on the homepage; /pricing shows all of them. */
const FEATURED_PLANS = ["free", "starter", "pro"];
const DESCRIPTION =
  "Vyuham is an analytics and data engineering platform. Connect PostgreSQL, MySQL, SQL Server or Redshift, build pipelines, ask in plain English and mask sensitive columns. Free in beta.";

export const metadata: Metadata = {
  title: "Analytics and Data Engineering Platform",
  description: DESCRIPTION,
  alternates: { canonical: "/", types: RSS_ALTERNATE },
  openGraph: {
    type: "website",
    url: "/",
    siteName: SITE_NAME,
    title: "Vyuham: analytics and data engineering on one copy of your data",
    description: DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: "Vyuham: analytics and data engineering on one copy of your data",
    description: DESCRIPTION,
  },
};

/** What the product does, for the structured data. The page tells the same story in chapters. */
const FEATURES = [
  "Pipelines",
  "SQL Workbench and dynamic tables",
  "Ask questions in plain English",
  "Dashboards",
  "Data quality checks",
  "Access rules and masking",
];

const ENGINEERING = [
  { title: "Connect and sync", text: "PostgreSQL, MySQL, SQL Server and Amazon Redshift, read-only. Incremental syncs bring across only the rows that changed." },
  { title: "Pipelines, Bronze to Gold", text: "Read, join, clean and check on a canvas, then write a managed table on a schedule." },
  { title: "Quality gates", text: "Not-null, unique, range and pattern rules. A failed check stops bad rows before a dashboard sees them." },
];

const ANALYTICS = [
  { title: "Answers that show their working", text: "Every number in the sentence comes from a real query, and you can open how it was worked out." },
  { title: "Dashboards that explain", text: "Every chart opens with a sentence saying what changed. One date filter moves them all." },
  { title: "Alerts and reports", text: "Get told when a number moves, and send the dashboard to people on a schedule." },
];

const SHARED = [
  { title: "A scanner for sensitive data", text: "Flags emails, phone numbers, names, addresses, financial details and government IDs." },
  { title: "Roles per workspace", text: "Owner, admin, analyst and viewer. Owners always see full values." },
  { title: "An audit log", text: "Exports and changes to policies and access are recorded." },
];

/* Recent releases, from the repository history (merged to main). Newest first within each product. */
const KAVERI_SHIPPED: Shipped[] = [
  { date: "2026-11-30", title: "Pipelines, rebuilt", text: "New step types, versions you can compare and restore, backfills, cancellation and run metrics, on a new canvas." },
  { date: "2026-11-30", title: "Data quality gates", text: "New checks, a quality score per table, drift detection, and gates that stop a pipeline before bad rows land." },
  { date: "2026-11-30", title: "SQL performance advisor", text: "Findings from the query and its plan, a plan tree, private history and saved-query details." },
  { date: "2026-11-30", title: "Incremental sync", text: "A connector framework that brings across only new or changed rows, with a checkpoint per table." },
];

const VYUHAM_SHIPPED: Shipped[] = [
  { date: "2026-12-01", title: "Dashboards that do more", text: "Variables, auto-refresh, themes, annotations, pivot tables, and charts that load in parallel." },
  { date: "2026-11-30", title: "Metrics catalog", text: "Search, tags, favourites, usage, lineage and deprecation, with a guard against duplicate definitions." },
];

const PLATFORM_SHIPPED: Shipped[] = [
  { date: "2026-11-28", title: "Two-factor sign-in and passkeys", text: "Plus a list of signed-in devices and a check against breached passwords." },
  { date: "2026-11-28", title: "Organisations and team workspaces", text: "Several workspaces under one organisation, each with its own members and roles." },
];

/** How a company's use grows, stage by stage. Limits come from backend/app/plans.json. */
const GROWTH = [
  {
    stage: "01",
    title: "One person, one spreadsheet",
    plan: "Free: 1 user, 1 workspace",
    text: "Upload a file, ask your first questions and build a dashboard. The person who asks can also build.",
  },
  {
    stage: "02",
    title: "A data team forms",
    plan: "Pro: 5 users, 3 workspaces",
    text: "Analysts and engineers share one copy of the data. Roles decide who builds and who reads, and pipelines keep the tables fresh.",
  },
  {
    stage: "03",
    title: "Every department",
    plan: "Business: 15 users, 10 workspaces, or Enterprise",
    text: "A workspace per team, the same masking rules everywhere, an audit log, and measured workload and cost.",
  },
];

const KAVERI_FEATURES: GridFeature[] = [
  {
    title: "Incremental sync",
    icon: RefreshCw,
    desc: "Connect PostgreSQL, MySQL, SQL Server or Amazon Redshift read-only and bring across only the rows that changed. Append or upsert, with a checkpoint kept for every table.",
  },
  {
    title: "Pipelines, Bronze to Gold",
    icon: Workflow,
    badge: "New",
    desc: "Read, join, clean and check on a canvas, then write a managed table on a schedule. Compare and restore versions, run backfills and watch run metrics.",
  },
  {
    title: "Quality gates",
    icon: ShieldCheck,
    desc: "Not-null, unique, range and pattern rules, a quality score per table and drift detection. A failed check stops bad rows before a dashboard sees them.",
  },
  {
    title: "SQL performance advisor",
    icon: Gauge,
    desc: "Findings from the query and its plan, with the rewrite run next to yours and both times shown. Join hints spot columns that match across tables.",
  },
  {
    title: "AI Data Engineer",
    icon: Sparkles,
    desc: "Drafts a pipeline from your real tables and checks it first. Nothing runs until a person approves it.",
  },
  {
    title: "Refresh hooks and cost",
    icon: Webhook,
    desc: "Airflow, Airbyte or cron call one secret URL to refresh your datasets. Workload reports price compute, rows, storage and AI use at your own rates.",
  },
];

const VYUHAM_FEATURES: GridFeature[] = [
  {
    title: "Ask in plain English",
    icon: MessageSquareText,
    desc: "Type “revenue by month” and get the chart with a one-line headline. Every number in the sentence comes from a real query you can open.",
  },
  {
    title: "Dashboards that explain",
    icon: LayoutDashboard,
    badge: "New",
    desc: "Every chart opens with a sentence saying what changed, and one date filter moves them all. Variables, auto-refresh, annotations and pivot tables come built in.",
  },
  {
    title: "Templates",
    icon: LayoutTemplate,
    desc: "Sales, startup metrics and expenses. Map your columns once and get the whole dashboard, then lay it out freely in Dashboard Lab.",
  },
  {
    title: "Metrics catalog",
    icon: BookOpen,
    desc: "Agreed definitions your whole workspace can rely on, with search, tags, usage and lineage, and a guard against duplicate definitions.",
  },
  {
    title: "Alerts and reports",
    icon: Bell,
    desc: "“Tell me when revenue over the last 7 days drops below 50,000.” Dashboard PDFs and Excel or CSV exports go out on a schedule.",
  },
  {
    title: "Share links",
    icon: Link2,
    desc: "Send a read-only dashboard to people outside the workspace. Masked columns stay masked, and you can turn a link off at any time.",
  },
];

/** `text` is the plain-text answer used for the FAQPage structured data. */
const FAQ: { q: string; a: React.ReactNode; text: string }[] = [
  {
    q: "Who is Vyuham for?",
    text: "Teams where some people need answers and someone prepares the data, or one person does both. Business users ask questions and read dashboards. Analysts and engineers build pipelines, SQL and dynamic tables on the same data.",
    a: (
      <>
        Teams where some people need answers and someone prepares the data, or one person does both. Business users ask
        questions and read dashboards. Analysts and engineers build pipelines, SQL and dynamic tables on the
        same data.
      </>
    ),
  },
  {
    q: "How much does it cost?",
    text: "It’s free during the beta. When paid plans open there will be a Free plan and paid plans from ₹999 a month. Each plan includes a set number of users, storage, AI credits and pipeline runs. The pricing page lists them all. No credit card is needed to sign up.",
    a: (
      <>
        It’s free during the beta. When paid plans open there will be a Free plan and paid plans from ₹999 a month. Each
        plan includes a set number of users, storage, AI credits and pipeline runs.{" "}
        <Link href="/pricing" className="s-link s-nowrap">
          See pricing
        </Link>
        . No credit card is needed to sign up.
      </>
    ),
  },
  {
    q: "Which databases can I connect?",
    text: "PostgreSQL, MySQL, SQL Server and Amazon Redshift, with MariaDB through the MySQL option. Connections are read-only. Hosted databases work when they accept connections from the internet. Pick the tables you want and refresh them every hour or every day.",
    a: (
      <>
        PostgreSQL, MySQL, SQL Server and Amazon Redshift, with MariaDB through the MySQL option. Connections are
        read-only. Hosted databases work when they accept connections from the internet. Pick the tables you want and
        refresh them every hour or every day.
      </>
    ),
  },
  {
    q: "Does Vyuham use AI?",
    text: "In two places, when AI is switched on: SQL help in the SQL Workbench and the AI Data Engineer for pipelines. The AI sees table and column names, never masked or sensitive values. Its SQL is checked against your tables first, and nothing it writes runs until a person approves it. Plain-English questions on dashboards use rules and a real query, so every number comes from your data.",
    a: (
      <>
        In two places, when AI is switched on: SQL help in the SQL Workbench and the AI Data Engineer for pipelines. The
        AI sees table and column names, never masked or sensitive values, and nothing it writes runs until a
        person approves it. Plain-English questions on dashboards use rules and a real query, so every number
        comes from your data.
      </>
    ),
  },
  {
    q: "How is sensitive data protected?",
    text: "A scanner flags columns with emails, phone numbers, names, addresses, financial details or government IDs. Masking policies and column access then apply inside the query engine, so queries, previews, exports, dashboards, shared links and AI requests all see the masked value. Owners always see full values, and every change is in the audit log.",
    a: (
      <>
        A scanner flags columns with emails, phone numbers, names, addresses, financial details or government IDs.
        Masking and column access then apply inside the query engine, so queries, exports, dashboards,
        shared links and AI requests all see the masked value. Every change is in the audit log.
      </>
    ),
  },
];

/** Structured data: the product and the FAQ, built from the same content as the page. */
const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: SITE_NAME,
      url: SITE_URL,
      logo: `${SITE_URL}/icon.svg`,
      sameAs: [LINKEDIN_URL],
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      name: SITE_NAME,
      url: SITE_URL,
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
    {
      "@type": "SoftwareApplication",
      name: SITE_NAME,
      url: SITE_URL,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      description: DESCRIPTION,
      featureList: FEATURES,
      publisher: { "@id": `${SITE_URL}/#organization` },
      offers: { "@type": "Offer", price: "0", priceCurrency: "INR", description: "Free during the beta" },
    },
    {
      "@type": "FAQPage",
      mainEntity: FAQ.map(({ q, text }) => ({
        "@type": "Question",
        name: q,
        acceptedAnswer: { "@type": "Answer", text },
      })),
    },
  ],
};

export default function LandingPage() {
  return (
    <>
      <script
        type="application/ld+json"
        // Escape "<" so the JSON can never close the script tag.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD).replace(/</g, "\\u003c") }}
      />
      <main>
        <Reveal />
        <Hero />

        <section id="engineering" aria-labelledby="engineering-title" className="s-section s-rule s-anchor">
          <div className="s-container">
            <div className="s-head" data-animate>
              <h2 id="engineering-title" className="s-h2">
                Build the tables everyone trusts.
              </h2>
              <p className="s-lead">
                <b>Kaveri, for engineering teams.</b> Connect a database or upload a file, clean it on a canvas, and write
                Gold tables on a schedule.
              </p>
            </div>
            <Shot
              src="/product/pipeline.webp"
              width={2400}
              height={1454}
              alt="A pipeline on the Vyuham canvas: read orders, remove duplicates, keep paid orders, a quality gate, daily revenue, then write a Gold table."
              caption="A pipeline on the canvas: read orders, remove duplicates, keep paid orders, check quality, then write a Gold table."
            />
            <Facts points={ENGINEERING} />

            <div className="s-figs s-mt-3xl" data-animate data-stagger>
              <IsoFigure
                name="pipeline"
                fig="Fig 1"
                title="Bronze to Gold"
                keys={[{ lit: true, label: "The Gold table" }, { label: "Presses and the gate: pipeline steps" }]}
                caption="Rows arrive ragged, get cleaned, wait at a quality gate, and only then are written as Gold."
              />
              <IsoFigure
                name="connections"
                fig="Fig 2"
                title="Four databases, one workspace"
                keys={[{ lit: true, label: "The source syncing now" }, { label: "Conduits run one way: read-only" }]}
                caption="Each database keeps its own read-only connection. Only rows that changed come across."
              />
            </div>

            <div id="workbench" className="s-split s-mt-3xl s-anchor">
              <div className="s-split__text s-stack-md">
                <h3 className="s-h3">SQL that stays fresh</h3>
                <p className="s-body">
                  Write the query in the SQL Workbench, then save it as a dynamic table. Vyuham finds what it depends on
                  and refreshes upstream tables first.
                </p>
              </div>
              <Shot
                className="s-split__media"
                src="/product/sql.webp"
                width={2400}
                height={1532}
                alt="The SQL Workbench: a query for revenue by region and month, its results, and suggested joins between tables with their match rate."
                sizes="(min-width: 1440px) 760px, 100vw"
              />
            </div>

            <div id="hosting" className="s-split s-split--rev s-mt-3xl s-anchor">
              <figure className="s-figure s-split__media">
                <HostingGlobe />
                <figcaption className="s-caption s-center">Orange marks common cloud regions, not customers.</figcaption>
              </figure>
              <div className="s-split__text s-stack-md">
                <h3 className="s-h3">Connect it wherever it’s hosted</h3>
                <p className="s-body">
                  Read-only connections to databases on Supabase, Neon, Google Cloud, DigitalOcean, Render, Railway,
                  Vultr or your own server. Pick a region to turn the globe there.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section id="analytics" aria-labelledby="analytics-title" className="s-section s-rule s-anchor">
          <div className="s-container">
            <div className="s-split s-split--rev">
              <div className="s-split__text s-stack-lg">
                <h2 id="analytics-title" className="s-h2">
                  Ask in plain English. Share the answer.
                </h2>
                <p className="s-body">
                  <b>Vyuham, for analytics teams.</b> Type a question and get a one-line answer and the chart, worked out
                  by a real query on your data.
                </p>
              </div>
              <Shot
                className="s-split__media"
                src="/product/ask.webp"
                width={2400}
                height={1239}
                alt="Ask in Vyuham: the question “revenue by channel” answered with “Direct leads with 41% of total revenue” and a bar chart by channel."
                sizes="(min-width: 1440px) 864px, 100vw"
              />
            </div>
            <Facts points={ANALYTICS} />
          </div>
        </section>

        <section id="one-copy" aria-labelledby="one-copy-title" className="s-section s-rule s-anchor">
          <div className="s-container s-split s-split--wide">
            <div className="s-split__text s-stack-lg" data-animate>
              <h2 id="one-copy-title" className="s-h2">
                Kaveri writes it. Vyuham reads it.
              </h2>
              <p className="s-lead">No export between the two teams.</p>
              <p className="s-body">
                When a pipeline writes a Gold table, the next question asked in Vyuham reads those same rows, under the
                same access rules.
              </p>
            </div>
            <div className="s-split__media" data-animate>
              <IsoFigure
                name="oneCopy"
                fig="Fig 3"
                title="One copy, two teams"
                keys={[{ lit: true, label: "The level both sides read" }, { label: "Pump: Kaveri. Dial: Vyuham" }]}
              />
            </div>
          </div>
        </section>

        <section id="governance" aria-labelledby="governance-title" className="s-section s-rule s-anchor">
          <div className="s-container">
            <div className="s-head" data-animate>
              <h2 id="governance-title" className="s-h2">
                One set of rules for both teams.
              </h2>
              <p className="s-lead">
                <b>Governance, where both teams meet.</b> Find columns with emails or phone numbers and mask them per role.
                The rule holds in queries, exports, dashboards, share links and AI requests.
              </p>
            </div>
            <div className="grid items-start gap-[var(--gap-columns)] lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
              <Shot
                src="/product/governance.webp"
                width={2400}
                height={692}
                alt="Governance in Vyuham: the email and phone columns of the orders table, found by the scanner and labelled Confidential, shown partially to viewers and shared links."
                caption="What the owner sets"
                sizes="(min-width: 1440px) 760px, 100vw"
              />
              <figure className="s-figure">
                <MaskedTable />
                <figcaption className="s-caption">What an analyst sees</figcaption>
              </figure>
            </div>
            <div className="s-split s-mt-3xl">
              <div className="s-split__text" data-animate>
                <FactRows points={SHARED} />
              </div>
              <div className="s-split__media" data-animate>
                <IsoFigure
                  name="masking"
                  fig="Fig 4"
                  title="Masked by role"
                  keys={[{ lit: true, label: "Sensitive values" }, { label: "Shutter: the masking policy" }]}
                  caption="The same rule holds in queries, exports, dashboards, share links and AI requests."
                />
              </div>
            </div>
          </div>
        </section>

        <section id="grow" aria-labelledby="grow-title" className="s-section s-rule s-anchor">
          <div className="s-container">
            <div className="s-head" data-animate>
              <h2 id="grow-title" className="s-h2">
                Grows with your organisation
              </h2>
              <p className="s-lead">
                From one spreadsheet to every team. Start alone on Free, add people, workspaces and rules as the team
                grows, and keep everything you have built.
              </p>
            </div>
            <ol className="s-steps" data-animate data-stagger>
              {GROWTH.map((g) => (
                <li key={g.stage}>
                  <h3 className="s-h3">{g.title}</h3>
                  <p className="s-body">{g.text}</p>
                  <p className="s-plan">{g.plan}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="pricing" aria-label="Pricing" className="s-anchor">
          <PricingSection
            as="h2"
            align="start"
            title="Free during the beta."
            subtitle="Every plan includes analytics and pipelines. Start on Free with no card, and keep what you build when paid plans open."
            plans={PRICING_PLANS.filter((p) => FEATURED_PLANS.includes(p.id))}
            maxHighlights={6}
            annualDiscountPercent={PLAN_CONFIG.annual_discount_percent}
            paidNote={PAID_NOTE}
            after={
              <div className="s-legal s-legal--boxed">
                <p className="text-[16px] text-text">Business and Enterprise for larger teams</p>
                <TrackedLink place="pricing:compare" href="/pricing" className="s-link text-[15px]">
                  Compare every plan
                </TrackedLink>
              </div>
            }
            footnote={PRICE_FOOTNOTE}
          />
        </section>

        <section id="details" aria-labelledby="details-title" className="s-section s-rule s-anchor">
          <div className="s-container">
            <h2 id="details-title" className="s-h2 s-gap-head">
              Built for the details both teams notice.
            </h2>
            <div className="s-stack-xl">
              <DarkGrid label="Kaveri, for engineering teams" title="Pipelines you can see and trust." items={KAVERI_FEATURES} />
              <DarkGrid
                className="s-mt-2xl"
                label="Vyuham, for analytics teams"
                title="Answers that show their working."
                items={VYUHAM_FEATURES}
              />
            </div>
            <div className="s-mt-3xl s-stack-lg">
              <h3 className="s-h3">Recently shipped</h3>
              <ShippedIndex
                groups={[
                  { product: "Kaveri", items: KAVERI_SHIPPED },
                  { product: "Vyuham", items: VYUHAM_SHIPPED },
                  { product: "Platform", items: PLATFORM_SHIPPED },
                ]}
              />
            </div>
          </div>
        </section>

        <section id="partners" aria-labelledby="partners-title" className="s-section s-rule s-anchor">
          <div className="s-container">
            <div className="s-head" data-animate>
              <h2 id="partners-title" className="s-h2">
                Your logo could be here.
              </h2>
              <p className="s-lead">
                Vyuham is in beta. Partner with us and we’ll put your logo on this page.{" "}
                <Link href="/support-center#contact" className="s-link s-nowrap">
                  Talk to us about partnering
                </Link>
              </p>
            </div>
            <LogoCloud className="s-mt-2xl" aria-label="Partner logos: all eight places are open" />
          </div>
        </section>

        <section id="faq" aria-labelledby="faq-title" className="s-section s-rule s-anchor">
          <div className="s-container s-grid">
            <h2 id="faq-title" className="s-h2 col-span-12 lg:col-span-4">
              Questions
            </h2>
            <div className="s-faq col-span-12 lg:col-span-8">
              {FAQ.map(({ q, a }) => (
                <details key={q}>
                  <summary>
                    {q}
                    <Plus aria-hidden />
                  </summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* The close: the idea behind the name (vyuha, a formation), and one action. */}
      <SiteFooter
        close={<FooterCta id="final-cta" place="closing" title="Your data, lined up around the answer that matters." />}
      />
    </>
  );
}
