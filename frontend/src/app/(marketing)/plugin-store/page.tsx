import type { Metadata } from "next";

import { JsonLd, breadcrumbs } from "@/components/marketing/json-ld";
import { FooterCta, SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { openGraph } from "@/lib/site";

import "./plugin-store.css";

const TITLE = "Plugin Store: Python packages and extensions";
const DESCRIPTION =
  "Python libraries for data analytics, data engineering, machine learning and AI agents, pinned and checked before they install. Coming soon to Vyuham.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/plugin-store" },
  openGraph: openGraph("/plugin-store", TITLE, DESCRIPTION),
};

/** Places to start, by their names on PyPI. The store searches all of PyPI, so this list needn't be complete. */
const LIBRARIES: { id: string; name: string; text: string; packages: [name: string, text: string][] }[] = [
  {
    id: "data-analytics",
    name: "Data analytics",
    text: "Shape a table, test an idea and draw the result.",
    packages: [
      ["pandas", "Tables in memory, with joins, groups and dates"],
      ["polars", "Fast tables on every core"],
      ["duckdb", "SQL on files and dataframes"],
      ["statsmodels", "Regression, tests and time series"],
      ["plotly", "Interactive charts"],
    ],
  },
  {
    id: "data-engineering",
    name: "Data engineering",
    text: "Move data, check it and keep its tables in order.",
    packages: [
      ["dbt-core", "SQL models with tests and lineage"],
      ["sqlalchemy", "Databases from Python"],
      ["pyarrow", "Parquet and columnar data"],
      ["pyiceberg", "Apache Iceberg tables"],
      ["pandera", "Checks on what a table may contain"],
    ],
  },
  {
    id: "machine-learning",
    name: "Machine learning",
    text: "Train a model, explain it and keep a record of each run.",
    packages: [
      ["scikit-learn", "Classic models and how to score them"],
      ["xgboost", "Boosted trees for tables"],
      ["lightgbm", "Boosted trees, tuned for large data"],
      ["shap", "Which columns moved a prediction"],
      ["mlflow", "Runs, metrics and model versions"],
    ],
  },
  {
    id: "ai-agents",
    name: "AI agents",
    text: "Give a model tools, steps and typed answers.",
    packages: [
      ["anthropic", "Claude from Python"],
      ["langgraph", "Agents as a graph of steps"],
      ["pydantic-ai", "Agents with typed answers"],
      ["llama-index", "Questions over your documents"],
      ["mcp", "Tools for a model, over one protocol"],
    ],
  },
];

/** What backend/app/hub/python checks before it installs anything. */
const CHECKS: [string, string][] = [
  ["Exact versions", "Each environment pins one version of every package, so the same code gives the same result next month."],
  ["Conflicts", "Packages that disagree about a version are named before anything is installed."],
  ["Known vulnerabilities", "Published security problems are shown for the version you picked, and a workspace can block them."],
  ["Licenses", "The license is shown for each package. A workspace can refuse the ones its policy rules out."],
  ["The last build", "The working environment stays in use until the new one is ready, and you can go back to it."],
];

/** What backend/app/hub/lifecycle.py does with a plugin. */
const EXTENSIONS: [string, string][] = [
  ["Install with approval", "An extension lists the permissions it wants. An admin approves them before it is installed."],
  ["Upgrade", "Move to a new version when you choose. If the upgrade fails, the version you had comes back."],
  ["Turn off or remove", "Switch an extension off without losing its settings, or remove it with the secrets it stored."],
  ["The first four", "Apache Airflow, Apache Kafka, Amazon S3 and Google BigQuery."],
];

export default function PluginStorePage() {
  return (
    <div className="flex min-h-screen flex-col">
      <JsonLd data={{ "@context": "https://schema.org", "@graph": [breadcrumbs([["Home", "/"], ["Plugin Store", "/plugin-store"]])] }} />
      <SiteHeader />
      <main className="flex-1">
        <section aria-labelledby="ps-title" className="s-hero">
          <div className="s-container">
            <div className="s-stack-lg s-measure">
              <StatusBadge feature="plugin-store" />
              <h1 id="ps-title" className="s-h1 s-h1--s">
                The Python you already use, next to your data.
              </h1>
              <p className="s-lead">
                Pick packages from PyPI, pin their versions and add extensions to your workspace. The Plugin Store is coming
                soon to the hosted service, and this page shows what it will hold.
              </p>
            </div>
          </div>
        </section>

        <section id="packages" aria-labelledby="packages-title" className="s-pad-bottom">
          <div className="s-container">
            <h2 id="packages-title" className="visually-hidden">
              Python packages
            </h2>
            {LIBRARIES.map(({ id, name, text, packages }) => (
              <section key={id} id={id} aria-labelledby={`${id}-title`} className="ps-shelf">
                <div>
                  <h3 id={`${id}-title`}>{name}</h3>
                  <p>{text}</p>
                </div>
                <ul>
                  {packages.map(([pkg, what]) => (
                    <li key={pkg}>
                      <a href={`https://pypi.org/project/${pkg}/`} target="_blank" rel="noopener noreferrer">
                        <b>{pkg}</b>
                        <span>{what}</span>
                        <span className="visually-hidden">(opens PyPI in a new tab)</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            <p className="s-small mt-[var(--space-xl)]">
              These are places to start. You will be able to search every package on PyPI. Their makers are not partners of
              Vyuham.
            </p>
          </div>
        </section>

        {[
          { id: "versions", title: "Checked before it installs", rows: CHECKS },
          { id: "extensions", title: "Extensions you stay in charge of", rows: EXTENSIONS },
        ].map(({ id, title, rows }) => (
          <section key={id} id={id} aria-labelledby={`${id}-title`} className="s-section s-rule">
            <div className="s-container s-grid">
              <h2 id={`${id}-title`} className="s-h2 col-span-12 lg:col-span-5">
                {title}
              </h2>
              <ul className="s-rows col-span-12 lg:col-start-7 lg:col-span-6">
                {rows.map(([name, text]) => (
                  <li key={name}>
                    <p className="s-rows__t">{name}</p>
                    <p className="s-rows__d">{text}</p>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        ))}
      </main>
      <SiteFooter close={<FooterCta place="plugin-store" title="Start with your data. Add packages when the store opens." />} />
    </div>
  );
}
