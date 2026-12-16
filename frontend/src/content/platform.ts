/**
 * The platform story in one place: the tagline and the six areas, with what works today and what is planned.
 * The nav, footer, /platform, the homepage, the product pages and llms.txt all read from here, so the names
 * and claims can't drift. Rule: `now` lists only what ships; anything planned goes in `roadmap`
 * (docs/plans/platform-roadmap-2026-12.md), never in `now`.
 */

export const CATEGORY = "The unified enterprise data and AI operating platform";
export const TAGLINE = "One platform. Your data. Your infrastructure. Your intelligence.";
export const SUMMARY =
  "Vyuham brings data engineering, analytics, AI, automation and operations into one workspace. Connect your own databases, run it in our cloud or on your own server, and keep control of your data.";

export type AreaSlug = "data-engineering" | "analytics" | "ai-ml" | "automation" | "operations" | "governance";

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
  {
    slug: "ai-ml",
    name: "AI & Machine Learning",
    href: "/product/ai-ml",
    short: "Ask, AI SQL and pipeline drafts",
    summary: "AI that answers, writes SQL and drafts pipelines, checked and logged. ML is on the roadmap.",
    now: [
      "Ask: Claude plans the answer, Vyuham checks it",
      "AI SQL: write, explain, fix and optimize queries",
      "AI Data Engineer: pipeline drafts a person approves",
      "Unusual-change detection on tables",
      "An activity log of every AI request",
    ],
    roadmap: [
      "ML experiments and a model registry on your own MLflow",
      "Retrieval over your documents (RAG)",
      "Agents with approval steps",
      "Evaluation of AI answers",
      "A gateway for the models you choose",
    ],
  },
  {
    slug: "automation",
    name: "Workflow Automation",
    href: "/product/automation",
    short: "Schedules, triggers and alerts",
    summary: "Schedules, triggers, alerts, digests and hooks that keep data moving.",
    now: [
      "Pipeline schedules, cron and run-after triggers",
      "Alerts in the app, by email or to a webhook",
      "Scheduled dashboard digests and reports",
      "Scheduled SQL queries",
      "Refresh hooks for Airflow, Airbyte or cron",
    ],
    roadmap: ["A visual builder for workflows across modules"],
  },
  {
    slug: "operations",
    name: "Infrastructure & Operations",
    href: "/product/operations",
    short: "Self-hosting, runs and monitoring",
    summary: "Self-hosting, run history, logs, workload reports and OpenTelemetry monitoring.",
    now: [
      "Run the whole platform on your own server with Docker Compose",
      "Optional traces, metrics and logs in Grafana through OpenTelemetry",
      "Pipeline run history with per-step logs and metrics",
      "Sync status and checkpoints for every table",
      "Workload reports for compute, rows, storage and AI use",
      "A public status page",
    ],
    roadmap: ["Monitoring and workload management for the other compute you run, such as Spark, Trino and ML workers"],
  },
  {
    slug: "governance",
    name: "Governance & Security",
    href: "/product/governance",
    short: "Roles, masking and audit",
    summary: "Roles, column access and masking, audit, and isolated workspaces.",
    now: [
      "Four roles, from owner to viewer",
      "Column masking that holds in answers, exports and AI requests",
      "Dataset- and column-level access per role",
      "A sensitive-data scan that suggests masking",
      "An audit log of actions and queries",
      "Workspaces isolated from each other",
    ],
    roadmap: ["Row-level filters per person or group", "Policies for AI use"],
  },
];

export const area = (slug: AreaSlug) => AREAS.find((a) => a.slug === slug)!;
