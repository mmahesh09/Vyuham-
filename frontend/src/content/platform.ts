/**
 * The platform story in one place: the tagline and the two areas, with what works today and what is planned.
 * The nav, footer, /platform, the homepage, the product pages and llms.txt all read from here, so the names
 * and claims can't drift. Rule: `now` lists only what ships; anything planned goes in `roadmap`
 * (docs/plans/platform-roadmap-2026-12.md), never in `now`.
 */

export const CATEGORY = "The unified enterprise data and AI operating platform";
export const TAGLINE = "One platform. Your data. Your infrastructure. Your intelligence.";
export const SUMMARY =
  "Vyuham brings data engineering and analytics into one workspace. Connect your own databases, run it in our cloud or on your own server, and keep control of your data.";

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
  roadmap: string[];
};

export const AREAS: Area[] = [
  {
    slug: "data-engineering",
    name: "Data Engineering",
    href: "/product/data-engineering",
    short: "Pipelines and SQL",
    summary: "Connections, incremental sync, Bronze to Gold pipelines, quality gates and SQL.",
    now: [
      "Read-only connections to PostgreSQL, MySQL, MariaDB, SQL Server and Amazon Redshift",
      "Files, Google Sheets and URLs",
      "Incremental sync with append or upsert",
      "Pipelines on a canvas, with merge into Gold tables",
      "Quality gates that stop bad rows",
      "SQL Workbench, dynamic tables, versions and lineage",
    ],
    roadmap: ["Iceberg lakehouse tables", "A Kafka source", "Pipelines that run on your own Spark or Trino"],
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
    roadmap: ["Notebooks"],
  },
];

export const area = (slug: AreaSlug) => AREAS.find((a) => a.slug === slug)!;
