import {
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
import { FactRows, Facts, Shot, ShippedIndex, type Shipped } from "@/components/marketing/product-story";
import { FeatureIndex, type IndexItem } from "@/components/marketing/feature-index";
import { Hero } from "@/components/marketing/hero";
import { ProblemDiagram } from "@/components/marketing/problem-diagram";
import { MaskedTable } from "@/components/marketing/product-cards";
import { FooterCta, SiteFooter } from "@/components/marketing/site-footer";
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
      <main>
        <Hero />

        {/* The problem the product exists for, before any feature. */}
        <section id="why" aria-labelledby="why-title" className="s-section--l s-anchor">
          <div className="s-container s-split">
            <div className="s-split__text s-stack-lg">
              <h2 id="why-title" className="s-h2">
                A number passes through four tools
              </h2>
              <p className="s-lead">Before anyone reads it, each step keeps its own copy and its own access rules.</p>
              <p className="s-body">
                Vyuham puts the asking and the building in one workspace, so a question and the pipeline that answers it
                read the same tables.
              </p>
            </div>
            <div className="s-split__media">
              <ProblemDiagram />
            </div>
          </div>
        </section>

        <section id="engineering" aria-labelledby="engineering-title" className="s-section s-rule s-anchor">
          <div className="s-container">
            <div className="s-head">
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

        <section id="governance" aria-labelledby="governance-title" className="s-section s-rule s-anchor">
          <div className="s-container">
            <div className="s-head">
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
            <div className="s-mt-2xl">
              <FactRows points={SHARED} />
            </div>
          </div>
        </section>

        <section id="grow" aria-labelledby="grow-title" className="s-section s-rule s-anchor">
          <div className="s-container">
            <div className="s-head">
              <h2 id="grow-title" className="s-h2">
                Grows with your organisation
              </h2>
              <p className="s-lead">
                From one spreadsheet to every team. Start alone on Free, add people, workspaces and rules as the team
                grows, and keep everything you have built.
              </p>
            </div>
            <ol className="s-steps">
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
            <FeatureIndex columns={DETAILS} />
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
