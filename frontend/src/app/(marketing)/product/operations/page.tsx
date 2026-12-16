import type { Metadata } from "next";

import { ProductPage, type ProductPageContent } from "@/components/marketing/product-page";
import { area } from "@/content/platform";

const PATH = "/product/operations";
const TITLE = "Infrastructure monitoring and data operations: self-hosting, runs and logs";
const DESCRIPTION =
  "Infrastructure & Operations in Vyuham: run the platform on your own server with Docker Compose, send its traces, metrics and logs to Grafana through OpenTelemetry, and see every pipeline run, sync and workload report.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PATH },
  openGraph: { type: "website", url: PATH, title: TITLE, description: DESCRIPTION },
};

/* Every statement here matches the product: docker-compose.prod.yml, app/telemetry.py, pipeline and sync runs, routers/usage.py and the status page. */
const CONTENT: ProductPageContent = {
  path: PATH,
  name: "Infrastructure & Operations, for the people on call",
  breadcrumb: "Infrastructure & Operations",
  headline: "Run it where you want. Know what it did.",
  lead: "Use Vyuham in our cloud or on your own server. Every pipeline run, sync and quality check leaves a record you can open, and a self-hosted install can send its traces, metrics and logs to Grafana.",
  shot: {
    src: "/product/pipeline.webp",
    width: 2400,
    height: 1454,
    alt: "A pipeline on the Vyuham canvas: read orders, remove duplicates, keep paid orders, a quality gate, daily revenue, then write a Gold table.",
    caption: "Each step of a run keeps its own log.",
  },
  figure: {
    heading: "From a red run to the step that broke",
    text: "Open a failed run and each step shows its own log and metrics, so you can see which step failed and why. Cancel a run that is stuck, run a backfill, or restore an earlier version of the pipeline.",
  },
  featuresTitle: "What works today",
  features: [
    ["Self-hosting", "Run the app, its Postgres database, the background jobs and every uploaded file on your own server with Docker Compose. Connections can reach databases on your private network, and AI, product analytics and outgoing email stay off until an administrator turns them on."],
    ["OpenTelemetry monitoring", "A self-hosted install can send traces, metrics and logs through an OpenTelemetry Collector to Tempo, Prometheus and Loki, viewed in Grafana. It is optional and off until you set it up."],
    ["Run history", "Every pipeline run with its status, timing and per-step logs and metrics. Cancel a run, or run a backfill."],
    ["Sync status", "The last sync and the checkpoint kept for every table, so you can see what came across and when."],
    ["Signals on Home", "Failing checks, late data and unusual changes are listed together on the workspace's Home page."],
    ["Workload reports", "Compute, rows, storage and AI use, priced at the rates you enter."],
    ["Status page", "A public page that shows whether Vyuham's own services are up."],
  ],
  limits: [
    "Monitoring covers Vyuham itself. Other compute you run, such as Spark clusters or ML workers, isn't monitored yet.",
    "Workload and cost reports use the rates you enter. They aren't connected to a cloud bill.",
  ],
  roadmap: area("operations").roadmap,
  faq: [
    {
      q: "Can I run Vyuham on my own server?",
      a: "Yes. The whole platform runs with Docker Compose on a machine you control, and your data stays on it unless an administrator turns on AI. An optional Grafana stack monitors it through OpenTelemetry.",
    },
    {
      q: "Does Vyuham monitor the rest of my infrastructure?",
      a: "Not yet. It monitors itself and reports on the syncs, pipelines and queries it runs. Monitoring other compute, such as Spark or ML workers, is on the roadmap.",
    },
    {
      q: "How do I find out why a run failed?",
      a: "Open the run. Each step has its own log, and a failed quality gate names the check that failed.",
    },
  ],
  close: "Run a pipeline and watch every step.",
};

export default function OperationsPage() {
  return <ProductPage c={CONTENT} description={DESCRIPTION} />;
}
