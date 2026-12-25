import type { Metadata } from "next";

import { ProductPage, type ProductPageContent } from "@/components/marketing/product-page";

const PATH = "/product/data-engineering";
const TITLE = "Data engineering platform: sync, Bronze to Gold pipelines and quality gates";
const DESCRIPTION =
  "Data Engineering in Vyuham: sync your databases incrementally, build Bronze to Gold pipelines on a canvas, stop bad rows with quality gates, and keep SQL tables fresh on a schedule.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PATH },
  openGraph: { type: "website", url: PATH, title: TITLE, description: DESCRIPTION },
};

/* Every statement here matches the product: the pipeline editor, the connectors and the About page's limits. */
const CONTENT: ProductPageContent = {
  path: PATH,
  name: "Data Engineering, for engineering teams",
  breadcrumb: "Data Engineering",
  headline: "Build the tables everyone trusts, step by step.",
  lead: "Sync your databases, clean and check the data on a canvas, and write Gold tables on a schedule that analysts read the moment they land.",
  shot: {
    src: "/product/pipeline.webp",
    width: 2400,
    height: 1454,
    phoneCrop: { x: 1016, y: 680, w: 822, h: 440 },
    alt: "A pipeline on the Vyuham canvas: read orders, remove duplicates, keep paid orders, a quality gate, daily revenue, then write a Gold table.",
    caption: "Read orders, remove duplicates, keep paid orders, check quality, then write a Gold table.",
  },
  figure: {
    heading: "Bronze to Gold, with a gate in between",
    text: "Bronze is the data as it arrived. Silver is the same rows cleaned: duplicates out, types fixed. Gold is the table people read. Between Silver and Gold a quality gate runs your checks, and if one fails the run stops before a dashboard sees a bad row.",
  },
  featuresTitle: "What engineers get",
  features: [
    ["Incremental sync", "Connect PostgreSQL, MySQL, MariaDB, SQL Server or Amazon Redshift read-only and bring across only the rows that changed. Append or upsert, with a checkpoint kept for every table. PostgreSQL can use CA and client certificates, and each connection has a schema catalog to browse before you copy anything."],
    ["Files and sheets", "Upload CSV, Excel, JSON or Parquet, including a zipped folder of partitioned Parquet, or import a Google Sheet shared by link and refresh it hourly or daily."],
    ["Pipelines on a canvas", "Read, join, union, filter, aggregate, sort, rename, cast, add calculated columns, remove duplicates, branch and validate, as steps you can see, each with its own log. Compare versions and restore an old one, run backfills, cancel a run and watch its metrics. A destination can append, replace or merge new rows into a Gold table by key."],
    ["Schedules that fit", "Run a pipeline when you start it, every hour, day or week, every few minutes or hours, on a cron expression in the timezone you choose, or when another pipeline finishes. Get told when a run fails, or when it succeeds."],
    ["Quality gates", "Not-null, unique, range and pattern rules, a quality score per table and drift detection. The Unusual change rule learns a table's normal row count, or a daily count, total or average, and fails when the latest value falls outside its usual range. A failed check stops bad rows before they land."],
    ["Versions and lineage", "Every time a dataset is rewritten, the old copy is kept as a version you can preview and restore, and a restore can be undone. The lineage graph shows where each dataset comes from and which dashboards read it."],
    ["SQL Workbench and dynamic tables", "Write a query, then save it as a dynamic table. Vyuham finds what it depends on and refreshes the upstream tables first, keeping a history of every refresh."],
    ["SQL performance advisor", "Findings from the query and its plan, with the rewrite run next to yours and both times shown. Join hints spot columns that match across tables."],
    ["AI Data Engineer", "It drafts a pipeline from your real tables and checks it against them first. Nothing runs until a person approves it."],
    ["Refresh hooks and workload", "Airflow, Airbyte or cron can call one secret URL to refresh your datasets. Workload reports price compute, rows, storage and AI use at the rates you enter."],
  ],
  limits: [
    "Pipeline steps run SQL. The AI also writes a pandas version of each step, which you can export but Vyuham doesn't run.",
    "Incremental refresh uses a date or ID column, so it suits tables that only grow. A full refresh handles the rest.",
    "Change data capture from a database's log isn't supported yet.",
    "Workload and cost reports measure Vyuham's own work at rates you enter. They aren't connected to a cloud bill.",
    "Google Sheets import needs a sheet shared by link.",
  ],
  roadmap: [
    "Apache Iceberg tables, with your own catalog",
    "Pipelines that run on your own Spark or Trino",
    "Kafka as a streaming source",
    "Notebooks",
  ],
  faq: [
    {
      q: "What do Bronze, Silver and Gold mean?",
      a: "They are layers of the same data. Bronze is raw, as it arrived. Silver is cleaned and typed. Gold is modelled for the people who read it, such as daily revenue by channel. Vyuham pipelines are built around writing Gold tables.",
    },
    {
      q: "Does the AI run pipelines on its own?",
      a: "No. The AI Data Engineer drafts a pipeline and checks it against your tables, but nothing it writes runs until a person approves it.",
    },
    {
      q: "Can I keep using Airflow or Airbyte?",
      a: "Yes. They can call a refresh hook, a secret URL, to refresh your Vyuham datasets when their own jobs finish.",
    },
    {
      q: "What happens when a quality check fails?",
      a: "The gate stops the run before the Gold table is written, so dashboards keep reading the last good data. You can be notified when a run fails.",
    },
    {
      q: "Does Vyuham write to my source database?",
      a: "No. Connections are read-only. Pipeline outputs and dynamic tables are stored in your Vyuham workspace.",
    },
  ],
  close: "Write your first Gold table today.",
};

export default function DataEngineeringPage() {
  return <ProductPage c={CONTENT} description={DESCRIPTION} />;
}
