import type { Metadata } from "next";
import Link from "next/link";

import { FaqSection, type Faq } from "@/components/marketing/faq-section";
import { JsonLd, breadcrumbs, faqPage, webPage } from "@/components/marketing/json-ld";
import { PlatformSection } from "@/components/marketing/platform-section";
import { Reveal } from "@/components/marketing/reveal";
import { FooterCta, SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { TrackedLink } from "@/components/marketing/tracked-link";
import { StatusBadge } from "@/components/ui/status-badge";
import { FEATURES, type FeatureId } from "@/content/features";
import { AI_ML, CATEGORY, DEFINITION, SUMMARY, TAGLINE } from "@/content/platform";
import { openGraph } from "@/lib/site";

const PATH = "/platform";
const TITLE = "AI operating platform for enterprise data";
const DESCRIPTION =
  "How Vyuham works as one platform for data engineering and analytics, on your own data, with what is available now and what is planned.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PATH },
  openGraph: openGraph(PATH, TITLE, DESCRIPTION),
};

/** The philosophy, with what each line means in the product today. */
const PRINCIPLES: [string, string][] = [
  ["Bring your own data", "Connect PostgreSQL, MySQL, MariaDB, SQL Server or Amazon Redshift (in testing) read-only, or upload files and Google Sheets. Vyuham never writes to your sources."],
  ["Bring your own infrastructure", "Use Vyuham in our cloud, connected to the databases you already run. A release for your own server is coming soon, and so are pipelines that run on your own Spark or Trino."],
  ["Use the tools you prefer", "Airflow, Airbyte or cron can trigger refreshes through a hook, alerts can post to any webhook, and results export to Excel, CSV and PDF."],
  ["Keep control of your data", "Roles, column access and masking apply to every query, dashboard, export and share link. Every action and query is logged, and each workspace is isolated from the others."],
  ["Run it all from Vyuham", "One workspace for building tables, asking questions, automating jobs and checking what ran, so the people and the data stay in one place."],
];

/** What plugs in today, and what is still to come. Only real integrations. */
const TOOLS_NOW = [
  "PostgreSQL, MySQL, MariaDB, SQL Server and Amazon Redshift (in testing), read-only",
  "CSV, Excel, JSON and Parquet files, and Google Sheets shared by link",
  "Airflow, Airbyte and cron, through refresh hooks",
  "Email and webhooks for alerts and digests",
];
const TOOLS_LATER: FeatureId[] = ["self-hosting", "own-compute", "kafka", "iceberg", "own-mlflow", "llm-choice"];

/** What happens to data between the source and the screen: docs/architecture.md, in plain words. */
const ARCHITECTURE: [string, string][] = [
  ["Connect", "Read-only connections and uploads bring data in. After the first copy, a sync fetches only the rows that changed."],
  ["Store", "Each dataset is kept as typed columns in Parquet, an open format, inside its own workspace. When a dataset is rewritten, the earlier version stays."],
  ["Govern", "Access rules and masking are applied inside the query engine, before a result leaves it. Postgres row-level security keeps each workspace apart."],
  ["Compute", "Every query runs in its own DuckDB session. If that engine fails, DataFusion takes over, and the log records which one answered."],
  ["Deliver", "Dashboards, Ask, SQL, exports, alerts and share links all read through the same rules, so everyone works from the same figure."],
];

const FAQ: Faq = [
  { q: "What is Vyuham?", a: DEFINITION },
  { q: "What is a unified data platform?", a: "One system that loads data, cleans and checks it, stores it and lets people query it, under one set of access rules. The alternative is a separate tool for each of those jobs." },
  { q: "Who should use Vyuham?", a: "Companies where one or two people prepare data for everyone else, and the data sits in spreadsheets and a few databases. It isn't built for streaming, very large tables or Spark jobs." },
  { q: "How is it different from separate data tools?", a: "Syncs, pipelines, checks, schedules and dashboards share one workspace and one set of access rules, so there is less to connect and look after. Separate tools go further in each job and handle far more data." },
  { q: "Does Vyuham have an AI Studio?", a: "No. AI help with SQL and pipelines is coming soon, and agents are planned. A studio for building AI applications isn't part of Vyuham." },
];

export default function PlatformPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            breadcrumbs([
              ["Home", "/"],
              ["Platform", PATH],
            ]),
            webPage(PATH, TITLE, DESCRIPTION),
            faqPage(FAQ),
          ],
        }}
      />
      <SiteHeader />
      <main className="flex-1">
        <Reveal />
        <section aria-labelledby="p-title" className="s-hero">
          <div className="s-container s-stack-xl">
            <p className="s-caption">{CATEGORY}</p>
            <h1 id="p-title" className="s-h1 s-h1--s">
              {TAGLINE}
            </h1>
            <div className="s-grid">
              <p className="s-lead col-span-12 lg:col-span-6">{SUMMARY}</p>
              <div className="col-span-12 lg:col-start-8 lg:col-span-5 s-stack-md">
                <div className="s-actions">
                  <TrackedLink place="platform" href="/signup" className="s-btn s-btn--primary">
                    Get started free
                  </TrackedLink>
                  <TrackedLink place="platform" href="/try" className="s-btn s-btn--ghost">
                    Try the sample data
                  </TrackedLink>
                </div>
                <p className="s-terms">Free during the beta. No card needed.</p>
              </div>
            </div>
          </div>
        </section>

        <section aria-labelledby="principles-title" className="s-section s-rule">
          <div className="s-container">
            <h2 id="principles-title" className="s-h2 s-gap-head">
              How Vyuham thinks about your stack
            </h2>
            <dl className="s-rows">
              {PRINCIPLES.map(([title, text]) => (
                <div key={title}>
                  <dt>{title}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <PlatformSection />

        <section id="ai-ml" aria-labelledby="ai-title" className="s-section s-rule s-anchor">
          <div className="s-container s-grid">
            <div className="col-span-12 lg:col-span-4 s-stack-md">
              <h2 id="ai-title" className="s-h2">
                AI and machine learning
              </h2>
              <p className="s-body">
                None of this is switched on yet. Plain-English questions already work, because fixed rules read them on our own servers.{" "}
                <Link href="/try" className="s-link">
                  Try one on sample data
                </Link>
              </p>
            </div>
            <ul className="s-later col-span-12 lg:col-start-6 lg:col-span-7">
              {AI_ML.map(({ feature, text, page }) => (
                <li key={feature}>
                  <h3>
                    {page ? (
                      <Link href={page.href} className="s-link">
                        {FEATURES[feature].name}
                      </Link>
                    ) : (
                      FEATURES[feature].name
                    )}
                  </h3>
                  <StatusBadge feature={feature} />
                  <p>{text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="architecture" aria-labelledby="architecture-title" className="s-section s-rule s-anchor">
          <div className="s-container">
            <h2 id="architecture-title" className="s-h2 s-gap-head">
              From your database to a chart
            </h2>
            <dl className="s-rows">
              {ARCHITECTURE.map(([title, text]) => (
                <div key={title}>
                  <dt>{title}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
            <p className="s-body mt-[var(--space-xl)]">
              <Link href="/docs/architecture" className="s-link">
                Read the architecture guide
              </Link>
            </p>
          </div>
        </section>

        <section aria-labelledby="tools-title" className="s-section s-rule">
          <div className="s-container s-grid">
            <div className="col-span-12 lg:col-span-5 s-stack-md">
              <h2 id="tools-title" className="s-h2">
                How your tools fit in
              </h2>
              <p className="s-body">
                Vyuham connects to what you already run instead of replacing it. This is the full list today, and{" "}
                <Link href="/integrations" className="s-link">
                  each database has its own page
                </Link>
                .
              </p>
            </div>
            <div className="col-span-12 lg:col-start-7 lg:col-span-6 s-stack-xl">
              <ul className="s-list s-list--plain" aria-label="Works with today">
                {TOOLS_NOW.map((t) => (
                  <li key={t}>
                    <p className="s-body">{t}</p>
                  </li>
                ))}
              </ul>
              <div className="s-stack-md">
                <h3 className="s-h3">Not available yet</h3>
                <ul className="s-later">
                  {TOOLS_LATER.map((id) => (
                    <li key={id}>
                      <p>{FEATURES[id].name}</p>
                      <StatusBadge feature={id} />
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>

        <FaqSection faq={FAQ} title="Questions about the platform" />
      </main>
      <SiteFooter close={<FooterCta place="platform" title="Connect a database and see the whole platform on your own data." />} />
    </div>
  );
}
