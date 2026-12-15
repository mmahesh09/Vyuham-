import type { Metadata } from "next";
import Link from "next/link";

import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";

export const metadata: Metadata = {
  title: "About: who builds it and why",
  description:
    "Vyuham is an AI data intelligence platform: plain-English answers, forecasts and a Why panel on top of pipelines, SQL, dynamic tables and governance, all on the same data. Learn who it is for and what the name means.",
  alternates: { canonical: "/about" },
};

const DIFFERENCES = [
  ["Asking and building share one copy of the data", "A pipeline writes a Gold table, and the dashboard reads it. Nobody copies data between tools."],
  ["You can start with a question", "Type “Revenue by month” and you have your first chart, with a one-line headline above it."],
  ["Data work you can see", "Pipelines are steps on a canvas with a log for each one, and dynamic tables keep a history of every refresh."],
  ["The AI shows its work and waits", "Ask answers name the datasets they came from, and every column, filter and date is checked before the query runs. The AI drafts SQL and pipelines from your real tables, and nothing it writes runs until a person approves it."],
  ["Access rules hold everywhere", "Masking and column access are applied in the query engine, so they cover queries, exports, shared links and AI requests."],
  ["Your database stays yours", "PostgreSQL, MySQL, SQL Server and Redshift are read, never written to. What Vyuham builds lives in your workspace."],
  ["One price per company", "Paid plans will be flat, so the people who ask and the people who build never add to the bill."],
];

const LIMITS = [
  "Ask answers questions a chart can show: totals, rankings, trends and breakdowns. Use the SQL Workbench for the rest.",
  "Pipeline steps run SQL. The AI also writes a pandas version of each step, which you can export but Vyuham doesn't run.",
  "Incremental refresh appends rows newer than a date or ID column. It suits tables that only grow; a full refresh handles the rest.",
  "Workload and cost reports measure Vyuham's own work and use rates you enter. They aren't connected to a cloud bill.",
  "Google Sheets import needs a sheet shared by link and refreshes hourly or daily. There are no notebooks yet.",
];

export default function AboutPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex-1">
        <section aria-labelledby="about-title" className="s-hero">
          <div className="s-container s-stack-xl">
            <h1 id="about-title" className="s-h1 s-h1--s">
              The people who ask and the people who build, on the same data.
            </h1>
            <div className="s-grid">
              <p className="s-lead col-span-12 lg:col-span-6">
                In most companies the numbers pass through a spreadsheet, a script, a pipeline tool and a BI tool before
                anyone reads them.
              </p>
              <p className="s-body col-span-12 lg:col-start-8 lg:col-span-5">
                Each step keeps its own copy and its own access rules. Vyuham puts the asking, the AI and the building in
                one workspace, so a question, the answer the AI checks and the pipeline behind it all read the same tables.
              </p>
            </div>
          </div>
        </section>

        <section aria-labelledby="for-title" className="s-section--s s-rule">
          <div className="s-container s-head s-head--flush">
            <h2 id="for-title" className="s-h2">
              Who it&apos;s for
            </h2>
            <p className="s-lead">
              Growing companies where some people need answers and someone prepares the data. Founders, owners and managers
              ask questions and read dashboards. Analysts and data engineers build pipelines, SQL and dynamic tables. In a
              small team, that can be the same person on the same afternoon.
            </p>
          </div>
        </section>

        <section aria-labelledby="diff-title" className="s-section s-rule">
          <div className="s-container">
            <h2 id="diff-title" className="s-h2 s-gap-head">
              How we&apos;re different
            </h2>
            <dl className="s-rows">
              {DIFFERENCES.map(([title, text]) => (
                <div key={title}>
                  <dt>{title}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section aria-labelledby="limits-title" className="s-section s-rule">
          <div className="s-container s-grid">
            <h2 id="limits-title" className="s-h2 col-span-12 lg:col-span-4">
              What it doesn&apos;t do yet
            </h2>
            <div className="col-span-12 lg:col-start-6 lg:col-span-7 s-stack-xl">
              <ul className="s-rows">
                {LIMITS.map((l) => (
                  <li key={l}>
                    <p className="s-rows__d s-rows__d--full">
                      {l}
                    </p>
                  </li>
                ))}
              </ul>
              <p className="s-body">
                If you need custom data models across many systems or a large orchestration platform, tools like Power BI and
                Airflow go deeper. Vyuham connects to them where it can: a refresh hook lets Airflow, Airbyte or cron trigger
                its refreshes.
              </p>
            </div>
          </div>
        </section>

        <section aria-labelledby="name-title" className="s-section s-rule">
          <div className="s-container s-stack-xl">
            <h2 id="name-title" className="s-h3 s-quiet">
              The name
            </h2>
            <p className="s-statement">
              Vyuham comes from the Sanskrit vyūha, a formation or arrangement.
            </p>
            <div className="s-grid">
              <p className="s-lead col-span-12 lg:col-span-6">
                For us it means scattered data lined up around the one answer that matters. The logo is the same idea, three
                pieces forming around an open centre.
              </p>
              <p className="s-body col-span-12 lg:col-start-8 lg:col-span-5">
                <Link href="/blog/what-is-vyuham" className="s-link">
                  Read the full guide to Vyuham
                </Link>
                , or{" "}
                <Link href="/signup" className="s-link">
                  create a free account
                </Link>
                . It&apos;s free during the beta, and you won&apos;t need a card.
              </p>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
