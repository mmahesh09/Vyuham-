import {
  ArrowRight,
  Bell,
  Calculator,
  FileText,
  Gauge,
  GitMerge,
  LayoutTemplate,
  Link2,
  Plus,
  RefreshCw,
  Sparkles,
  SquareDashedMousePointer,
  Webhook,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { LINKEDIN_URL, RSS_ALTERNATE, SITE_URL } from "@/lib/site";
import { Chapter, Shot, Split, type Shipped } from "@/components/marketing/product-story";
import { FeatureIndex, type IndexItem } from "@/components/marketing/feature-index";
import { Hero } from "@/components/marketing/hero";
import { DATABASE_LOGOS } from "@/components/marketing/integration-grid";
import { ProblemDiagram } from "@/components/marketing/problem-diagram";
import { MaskedTable } from "@/components/marketing/product-cards";
import { SiteFooter } from "@/components/marketing/site-footer";
import { container, h2, lede, pill, quiet } from "@/components/marketing/tokens";
import { TrackedLink } from "@/components/marketing/tracked-link";
import { PricingSection } from "@/components/ui/pricing-section";
import { PLAN_CONFIG } from "@/features/billing/plans";
import { PAID_NOTE, PRICE_FOOTNOTE, PRICING_PLANS } from "@/features/billing/pricing-plans";

const SITE_NAME = "Vyuham";
/** The plans shown on the homepage; /pricing shows all of them. */
const FEATURED_PLANS = ["free", "starter", "pro"];
const DESCRIPTION =
  "Vyuham is an analytics and data engineering platform. Ask your data in plain English, build pipelines in SQL and mask sensitive columns. Free in beta.";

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
  { title: "Connect and sync", text: "PostgreSQL and MySQL, read-only. Incremental syncs bring across only the rows that changed." },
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
    plan: "Free · 1 user · 1 workspace",
    text: "Upload a file, ask your first questions and build a dashboard. The person who asks can also build.",
  },
  {
    stage: "02",
    title: "A data team forms",
    plan: "Pro · 5 users · 3 workspaces",
    text: "Analysts and engineers share one copy of the data. Roles decide who builds and who reads, and pipelines keep the tables fresh.",
  },
  {
    stage: "03",
    title: "Every department",
    plan: "Business · 15 users · 10 workspaces, or Enterprise",
    text: "A workspace per team, the same masking rules everywhere, an audit log, and measured workload and cost.",
  },
];

const DETAILS: { title: string; items: IndexItem[] }[] = [
  {
    title: "For engineering teams",
    items: [
      { icon: RefreshCw, title: "Incremental sync", text: "Append or upsert only the rows that changed, with a checkpoint per table." },
      { icon: Gauge, title: "SQL performance advisor", text: "Points out slow patterns, runs the rewrite next to yours and shows both times." },
      { icon: GitMerge, title: "Join hints", text: "Spots columns that match across tables and shows how many values overlap." },
      { icon: Sparkles, title: "AI Data Engineer", text: "Drafts a pipeline from your real tables. Nothing runs until a person approves it." },
      { icon: Webhook, title: "Refresh hooks", text: "Airflow, Airbyte or cron call one secret URL to refresh your datasets." },
      { icon: Calculator, title: "Workload and cost", text: "Measured compute, rows, storage and AI use, priced at your own rates." },
    ],
  },
  {
    title: "For analytics teams",
    items: [
      { icon: LayoutTemplate, title: "Templates", text: "Sales, startup metrics and expenses. Map your columns once and get the whole dashboard." },
      { icon: Plus, title: "Metrics", text: "Agreed definitions your whole workspace can rely on." },
      { icon: SquareDashedMousePointer, title: "Dashboard Lab", text: "Lay out any dashboard on a free-form canvas. Make charts big or small." },
      { icon: Bell, title: "Alerts", text: "“Tell me when revenue over the last 7 days drops below 50,000.”" },
      { icon: FileText, title: "Scheduled reports", text: "Dashboard PDFs and Excel or CSV exports, sent to people on a schedule." },
      { icon: Link2, title: "Share links", text: "Send a read-only dashboard. Masked columns stay masked." },
    ],
  },
];

/** Engines and hosts Vyuham connects to, in one quiet row. Logos are claims: see the note under it. */
function WorksWith() {
  return (
    <div className="flex flex-col items-center gap-6 text-center">
      <p className="text-[13px] text-faint">Works with</p>
      <ul
        className="flex flex-wrap justify-center gap-x-[clamp(28px,5vw,64px)] gap-y-8"
        aria-label="Databases and hosts Vyuham connects to"
      >
        {DATABASE_LOGOS.map((l) => (
          <li key={l.name} className="flex w-24 flex-col items-center gap-2.5 text-faint">
            <svg viewBox="0 0 24 24" className="size-9 opacity-70" aria-hidden>
              <path d={l.path} fill="currentColor" />
            </svg>
            <span className="text-[13px]">{l.name}</span>
          </li>
        ))}
      </ul>
      <p className="text-[12.5px] text-faint">
        PostgreSQL and MySQL wherever they’re hosted; MariaDB through the MySQL option. Hosts are examples, not partners.
      </p>
    </div>
  );
}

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
        <Link href="/pricing" className="underline underline-offset-4">
          See pricing
        </Link>
        . No credit card is needed to sign up.
      </>
    ),
  },
  {
    q: "Which databases can I connect?",
    text: "PostgreSQL and MySQL, including MariaDB through the MySQL option. Hosted databases work when they accept connections from the internet. Pick the tables you want and refresh them every hour or every day.",
    a: (
      <>
        PostgreSQL and MySQL, including MariaDB through the MySQL option. Hosted databases work when they
        accept connections from the internet. Pick the tables you want and refresh them every hour or every day.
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
      <main className="overflow-x-clip">
        <Hero />

        <section id="databases" aria-label="Works with" className="scroll-mt-16 py-[clamp(56px,7vw,88px)]">
          <div className={container}>
            <WorksWith />
          </div>
        </section>

        {/* The problem the product exists for, before any feature. */}
        <section id="why" aria-labelledby="why-title" className="scroll-mt-16 border-t border-line py-[clamp(88px,12vw,160px)]">
          <div className={`${container} flex flex-col gap-[clamp(40px,6vw,72px)]`}>
            <div className="flex flex-wrap items-end justify-between gap-x-12 gap-y-6" data-animate>
              <h2 id="why-title" className={`${h2} max-w-[18ch] text-[clamp(36px,5vw,60px)]`}>
                A number passes through four tools <span className={quiet}>before anyone reads it.</span>
              </h2>
              <p className={`${lede} max-w-[42ch]`}>
                Each step keeps its own copy and its own access rules. Vyuham puts the asking and the building in one
                workspace, so a question and the pipeline that answers it read the same tables.
              </p>
            </div>
            <ProblemDiagram />
          </div>
        </section>

        <Chapter
          id="engineering"
          number="1.0"
          label="Kaveri · for engineering teams"
          title="Build the tables"
          quietTitle="everyone trusts."
          intro="Connect a database or upload a file, clean it on a canvas, and write Gold tables on a schedule."
          points={ENGINEERING}
          shipped={KAVERI_SHIPPED}
        >
          <Shot
            src="/product/pipeline.webp"
            width={2400}
            height={1454}
            alt="A pipeline on the Vyuham canvas: read orders, remove duplicates, keep paid orders, a quality gate, daily revenue, then write a Gold table."
          />
          <Split
            id="workbench"
            title="SQL that stays fresh"
            text="Write the query in the SQL Workbench, then save it as a dynamic table. Vyuham finds what it depends on and refreshes upstream tables first."
          >
            <Shot
              src="/product/sql.webp"
              width={2400}
              height={1532}
              alt="The SQL Workbench: a query for revenue by region and month, its results, and suggested joins between tables with their match rate."
              sizes="(min-width: 1024px) 760px, 100vw"
            />
          </Split>
        </Chapter>

        <Chapter
          id="analytics"
          number="2.0"
          label="Vyuham · for analytics teams"
          title="Ask in plain English."
          quietTitle="Share the answer."
          intro="Type a question and get a one-line answer and the chart, worked out by a real query on your data."
          points={ANALYTICS}
          shipped={VYUHAM_SHIPPED}
        >
          <Shot
            src="/product/ask.webp"
            width={2400}
            height={1239}
            alt="Ask in Vyuham: the question “revenue by channel” answered with “Direct leads with 41% of total revenue” and a bar chart by channel."
          />
        </Chapter>

        <Chapter
          id="governance"
          number="3.0"
          label="Governance · where both teams meet"
          title="One set of rules"
          quietTitle="for both teams."
          intro="Find columns with emails or phone numbers and mask them per role. The rule holds in queries, exports, dashboards, share links and AI requests."
          points={SHARED}
          shipped={PLATFORM_SHIPPED}
        >
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
            <figure className="flex flex-col gap-3">
              <Shot
                src="/product/governance.webp"
                width={2400}
                height={692}
                alt="Governance in Vyuham: the email and phone columns of the orders table, found by the scanner and labelled Confidential, shown partially to viewers and shared links."
                sizes="(min-width: 1024px) 700px, 100vw"
              />
              <figcaption className="text-[13px] text-faint">What the owner sets</figcaption>
            </figure>
            <figure className="flex flex-col gap-3">
              <div className="shot p-4">
                <MaskedTable />
              </div>
              <figcaption className="text-[13px] text-faint">What an analyst sees</figcaption>
            </figure>
          </div>
        </Chapter>

        <section id="grow" aria-labelledby="grow-title" className="scroll-mt-16 border-t border-line py-[clamp(88px,12vw,160px)]">
          <div className={container}>
            <div className="mb-[clamp(40px,6vw,72px)] flex flex-wrap items-end justify-between gap-x-12 gap-y-6" data-animate>
              <h2 id="grow-title" className={`${h2} max-w-[22ch] text-[clamp(36px,4.5vw,56px)]`}>
                Grows with your organisation, <span className={quiet}>from one spreadsheet to every team.</span>
              </h2>
              <p className={`${lede} max-w-[40ch]`}>
                Start alone on Free. Add people, workspaces and rules as the team grows, and keep everything you have built.
              </p>
            </div>
            <ol className="grid gap-px overflow-hidden rounded-xl border border-line bg-line md:grid-cols-3" data-animate>
              {GROWTH.map((g, i) => (
                <li key={g.stage} className="relative flex flex-col gap-4 bg-bg p-[clamp(24px,3vw,36px)]">
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-[13px] text-primary">{g.stage}</span>
                    <span className="h-px flex-1 bg-line-strong" aria-hidden />
                    {i < GROWTH.length - 1 && <ArrowRight className="size-4 text-faint max-md:rotate-90" aria-hidden />}
                  </div>
                  <h3 className="font-display text-[22px] font-semibold leading-tight tracking-[-0.025em] text-text">{g.title}</h3>
                  <p className="text-[15px] leading-[1.6] text-muted">{g.text}</p>
                  <p className="mt-auto pt-2 font-mono text-[12px] text-faint">{g.plan}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="details" aria-labelledby="details-title" className="scroll-mt-16 border-t border-line py-[clamp(88px,12vw,160px)]">
          <div className={container}>
            <h2 id="details-title" className={`${h2} mb-[clamp(40px,6vw,72px)] max-w-[18ch] text-[clamp(36px,5vw,60px)]`} data-animate>
              Built for the details <span className={quiet}>both teams notice.</span>
            </h2>
            <FeatureIndex columns={DETAILS} />
          </div>
        </section>

        <section id="pricing" className="scroll-mt-16 border-t border-line">
          <PricingSection
            as="h2"
            align="start"
            eyebrow={<p className="eyebrow">Pricing</p>}
            title="Free during the beta."
            subtitle="Every plan includes analytics and pipelines. Start on Free with no card, and keep what you build when paid plans open."
            plans={PRICING_PLANS.filter((p) => FEATURED_PLANS.includes(p.id))}
            maxHighlights={6}
            annualDiscountPercent={PLAN_CONFIG.annual_discount_percent}
            paidNote={PAID_NOTE}
            after={
              <div className="flex flex-wrap items-center justify-between gap-4 border-y border-line py-5">
                <p className="text-[15px] text-text">
                  Business and Enterprise <span className="text-muted">for larger teams</span>
                </p>
                <TrackedLink
                  place="pricing:compare"
                  href="/pricing"
                  className="inline-flex items-center gap-2 text-[14px] font-medium text-text transition-colors hover:text-primary"
                >
                  Compare every plan
                  <ArrowRight className="size-4" aria-hidden />
                </TrackedLink>
              </div>
            }
            footnote={PRICE_FOOTNOTE}
          />
        </section>

        <section id="faq" aria-labelledby="faq-title" className="scroll-mt-16 border-t border-line py-[clamp(88px,12vw,160px)]">
          <div className={`${container} grid gap-10 lg:grid-cols-[4fr_7fr]`}>
            <h2 id="faq-title" className={h2}>
              Questions
            </h2>
            <div className="border-t border-line">
              {FAQ.map(({ q, a }) => (
                <details key={q} className="faq-item group border-b border-line">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-6 py-5 text-[16px] font-medium text-text [&::-webkit-details-marker]:hidden">
                    {q}
                    <Plus className="size-4 shrink-0 text-faint transition-transform duration-200 group-open:rotate-45" aria-hidden />
                  </summary>
                  <p className="max-w-[60ch] pb-6 text-[15.5px] leading-relaxed text-muted">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* The close: the idea behind the name (vyūha, a formation), and one action. */}
        <section id="final-cta" aria-labelledby="final-title" className="border-t border-line py-[clamp(104px,14vw,192px)]">
          <div className={`${container} flex flex-col items-start gap-8`} data-animate>
            <h2 id="final-title" className={`${h2} max-w-[16ch] text-[clamp(40px,6vw,72px)]`}>
              Your data, lined up <span className={quiet}>around the answer that matters.</span>
            </h2>
            <div className="flex flex-wrap gap-3 max-[420px]:w-full max-[420px]:flex-col">
              <TrackedLink place="closing" href="/signup" className={`btn-primary ${pill}`}>
                Start for free
                <ArrowRight className="size-4" aria-hidden />
              </TrackedLink>
              <TrackedLink place="closing" href="/try" className={`btn-ghost ${pill}`}>
                Try the sample data
              </TrackedLink>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter showCta={false} />
    </>
  );
}
