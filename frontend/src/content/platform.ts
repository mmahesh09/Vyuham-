import type { FeatureId } from "@/content/features";

/**
 * The platform story in one place: the tagline and the two areas, with what works today and what is planned.
 * The nav, footer, /platform, the homepage, the product pages and llms.txt all read from here, so the names
 * and claims can't drift. Rule: `now` lists only what ships; anything planned goes in `roadmap`
 * (docs/plans/platform-roadmap-2026-12.md), never in `now`.
 */

export const CATEGORY = "The unified enterprise data and AI operating platform";
export const TAGLINE = "One platform. Your data. Your infrastructure. Your intelligence.";
/** What Vyuham is, in one sentence. Search results, structured data and llms.txt all use this one. */
export const DEFINITION =
  "Vyuham is a unified enterprise data and AI platform: data engineering and analytics in one workspace, on data from your own databases.";
export const SUMMARY =
  "Vyuham brings data engineering and analytics into one workspace. Connect your own databases read-only, run it in our cloud, and keep control of your data.";

export type AreaSlug = "data-engineering" | "analytics";

export type Area = {
  slug: AreaSlug;
  name: string;
  href: string;
  /** A few words, for the footer. */
  short: string;
  /** One line for menus and cards. */
  summary: string;
  now: string[];
  /** Not available yet. Each one's name and status come from src/content/features.ts. */
  roadmap: FeatureId[];
};

export const AREAS: Area[] = [
  {
    slug: "data-engineering",
    name: "Data Engineering",
    href: "/product/data-engineering",
    short: "Pipelines and SQL",
    summary: "Connections, incremental sync, Bronze to Gold pipelines, quality gates and SQL.",
    now: [
      "Read-only connections to PostgreSQL, MySQL, MariaDB, SQL Server and Amazon Redshift (in testing)",
      "Files, Google Sheets and URLs",
      "Incremental sync with append or upsert",
      "Pipelines on a canvas, with merge into Gold tables",
      "Quality gates that stop bad rows",
      "SQL Workbench, dynamic tables, versions and lineage",
    ],
    roadmap: ["ai-pipelines", "own-compute", "kafka", "iceberg"],
  },
  {
    slug: "analytics",
    name: "Analytics & BI",
    href: "/product/analytics",
    short: "Questions and dashboards",
    summary: "Plain-English questions, dashboards that explain themselves, metrics and reports.",
    now: [
      "Ask in plain English, checked against your tables",
      "Dashboards with forecasts and a Why panel",
      "A metrics catalog with versions and approval",
      "Templates and Dashboard Lab",
      "Read-only share links",
      "Scheduled PDF, Excel and CSV reports",
    ],
    roadmap: ["ai-help", "notebooks"],
  },
];

/** AI and machine learning: nothing here is on the live site yet (/platform#ai-ml). `page` explains one in full. */
export const AI_ML: { feature: FeatureId; text: string; page?: { name: string; href: string } }[] = [
  { feature: "ai-help", text: "Claude writes, explains and fixes SQL, and reads questions that fixed rules can't. Every column it names is checked against your tables." },
  { feature: "ai-pipelines", text: "Describe the table you need and get a pipeline built from your real tables. Nothing runs until a person approves it." },
  { feature: "machine-learning", text: "Pick a column to predict. Vyuham trains several models and scores each one on rows it never saw.", page: { name: "ML Studio", href: "/product/ml-studio" } },
  { feature: "notebooks", text: "Python on your datasets, in the browser, next to the pipelines that built them." },
  { feature: "own-mlflow", text: "Keep runs and model versions in the MLflow you already have." },
  { feature: "document-search", text: "Ask about contracts, notes and PDFs as well as tables." },
  { feature: "agents", text: "Longer analyses, worked through step by step.", page: { name: "Agent Studio", href: "/product/agent-studio" } },
];

export const area = (slug: AreaSlug) => AREAS.find((a) => a.slug === slug)!;
