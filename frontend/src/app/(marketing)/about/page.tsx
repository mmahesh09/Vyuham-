import type { Metadata } from "next";
import Link from "next/link";

import { FormationField } from "@/components/marketing/formation-field";
import { AskVisual, MaskedVisual, ReaderVisual, ServerVisual } from "@/components/marketing/home-visuals";
import { Actions } from "@/components/marketing/light-home";
import { JsonLd, breadcrumbs, webPage } from "@/components/marketing/json-ld";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteNav } from "@/components/marketing/site-nav";
import { StageField } from "@/components/marketing/stage-field";
import { openGraph } from "@/lib/site";

import "./about.css";

const TITLE = "About: who builds it and why";
const DESCRIPTION =
  "Why Vyuham exists, who it is for, how it differs from a chain of separate data tools, what it can't do yet and what the name means.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/about" },
  openGraph: openGraph("/about", TITLE, DESCRIPTION),
};

const ROLES = [
  { who: "Managers", text: "Ask questions and read dashboards." },
  { who: "Analysts and data engineers", text: "Build pipelines, SQL and dynamic tables." },
  { who: "Admins", text: "Decide who sees what, and where the platform runs." },
];

const DIFFERENCES = [
  { title: "One platform instead of five tools", text: "Sync, pipelines, SQL, dashboards, AI, schedules and access rules live in one workspace. A pipeline writes a Gold table, and the dashboard and the AI read that same table." },
  { title: "You can start with a question", text: "Type “Revenue by month” and you have your first chart, with a one-line headline above it." },
  { title: "The AI shows its work and waits", text: "Ask answers name the datasets they came from, and every column, filter and date is checked before the query runs. The AI drafts SQL and pipelines from your real tables, and nothing it writes runs until a person approves it." },
  { title: "Data work you can see", text: "Pipelines are steps on a canvas with a log for each one, and dynamic tables keep a history of every refresh." },
  { title: "One price per company", text: "Paid plans will be flat, so the people who ask and the people who build never add to the bill." },
];

/** The three differences about control, each with the piece of the product that proves it. */
const CONTROL = [
  { visual: <MaskedVisual />, title: "Access rules hold everywhere", text: "Masking and column access are applied in the query engine, so they cover queries, exports, shared links and AI requests." },
  { visual: <ReaderVisual />, title: "Your database stays yours", text: "PostgreSQL, MySQL, SQL Server and Redshift (beta) are read, never written to. What Vyuham builds lives in your workspace." },
  { visual: <ServerVisual />, title: "Your own server, coming soon", text: "Vyuham runs in our cloud, connected to the databases you already have. A release for your own server is coming soon." },
];

const LIMITS = [
  { what: "Ask", text: "Answers questions a chart can show: totals, rankings, trends and breakdowns. Use the SQL Workbench for the rest." },
  { what: "Pipeline steps", text: "Run SQL. The AI also writes a pandas version of each step, which you can export but Vyuham doesn’t run." },
  { what: "Incremental refresh", text: "Appends rows newer than a date or ID column. It suits tables that only grow; a full refresh handles the rest." },
  { what: "Cost reports", text: "Measure Vyuham’s own work and use rates you enter. They aren’t connected to a cloud bill." },
  { what: "Google Sheets", text: "Import needs a sheet shared by link, and refreshes hourly or daily." },
  { what: "Notebooks", text: "There are none yet." },
];

export default function AboutPage() {
  return (
    <div className="d-home a-page">
      <JsonLd data={{ "@context": "https://schema.org", "@graph": [webPage("/about", "About Vyuham", DESCRIPTION, "AboutPage"), breadcrumbs([["Home", "/"], ["About", "/about"]])] }} />
      <a href="#content" className="d-skip">
        Skip to content
      </a>
      <SiteNav />
      <main id="content">
        <section aria-labelledby="about-title" className="d-in a-hero">
          <div>
            <h1 id="about-title" className="d-h1">
              One platform for your data, on your terms
            </h1>
            <p className="d-lead">
              In most companies data passes through a sync tool, a pipeline tool, a BI tool, an AI tool and a monitoring tool
              before anyone trusts a number. Each keeps its own copy and its own access rules.
            </p>
            <p className="d-lead">
              Vyuham brings data engineering and analytics into one workspace, on databases you already run, so one set of
              tables and one set of rules serve everyone.
            </p>
            <Actions place="about" more={{ href: "/platform", label: "See the platform" }} />
          </div>
          <FormationField />
        </section>

        <section aria-labelledby="for-title" className="d-band d-band--warm">
          <div className="d-in">
            <div className="d-head">
              <h2 id="for-title" className="d-h2">
                Who it&apos;s for
              </h2>
              <p className="d-lead">
                Companies that want their data, analytics and AI in one place and under their own control.
              </p>
            </div>
            <ul className="a-roles">
              {ROLES.map(({ who, text }) => (
                <li key={who}>
                  <h3>{who}</h3>
                  <p>{text}</p>
                </li>
              ))}
            </ul>
            <p className="d-small">In a small team, that can be the same person on the same afternoon.</p>
          </div>
        </section>

        <section aria-labelledby="diff-title" className="d-sec a-diff">
          <h2 id="diff-title" className="d-h2">
            How we&apos;re different
          </h2>
          <div className="a-diff__main">
            <ul className="a-list">
              {DIFFERENCES.map(({ title, text }) => (
                <li key={title}>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </li>
              ))}
            </ul>
            <div className="d-stage a-diff__stage">
              <StageField kind="rows" />
              <AskVisual />
            </div>
          </div>
          <ul className="d-cards">
            {CONTROL.map(({ visual, title, text }) => (
              <li key={title}>
                {visual}
                <div>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="limits-title" className="d-day">
          <div className="d-in a-limits">
            <div className="a-limits__side">
              <h2 id="limits-title" className="d-h2">
                What it doesn&apos;t do yet
              </h2>
              <p className="d-lead">
                Planned work, such as machine learning on your own MLflow and monitoring for the rest of your compute, is
                listed on{" "}
                <Link href="/platform" className="s-link">
                  the platform page
                </Link>
                , marked as planned.
              </p>
            </div>
            <div>
              <dl className="a-terms">
                {LIMITS.map(({ what, text }) => (
                  <div key={what}>
                    <dt>{what}</dt>
                    <dd>{text}</dd>
                  </div>
                ))}
              </dl>
              <p className="a-limits__note">
                If you need custom data models across many systems or a large orchestration platform, tools like Power BI and
                Airflow go deeper. Vyuham connects to them where it can: a refresh hook lets Airflow, Airbyte or cron trigger
                its refreshes.
              </p>
            </div>
          </div>
        </section>

        <section aria-labelledby="name-title" className="d-band d-band--cool a-name">
          <div className="d-in">
            <p className="a-name__word" aria-hidden>
              <span>vyūha</span> <span lang="sa">व्यूह</span>
            </p>
            <div className="d-head">
              <h2 id="name-title" className="d-h2">
                Vyuham comes from the Sanskrit <i lang="sa-Latn">vyūha</i>, a formation or arrangement
              </h2>
              <div>
                <p className="d-lead">
                  For us it means scattered data lined up around the one answer that matters. The logo is the same idea,
                  three pieces forming around an open centre.
                </p>
                <p className="a-name__more">
                  <Link href="/blog/what-is-vyuham" className="s-link">
                    Read the full guide to Vyuham
                  </Link>
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
