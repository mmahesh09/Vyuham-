import type { Metadata } from "next";

import { ProductPage, type ProductPageContent } from "@/components/marketing/product-page";
import { area } from "@/content/platform";

const PATH = "/product/automation";
const TITLE = "Data orchestration and workflow automation: schedules, triggers and alerts";
const DESCRIPTION =
  "Workflow Automation in Vyuham: run pipelines on schedules, cron or after another pipeline, send alerts in the app, by email or to a webhook, schedule digests, reports and SQL queries, and let Airflow or Airbyte trigger refreshes.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PATH },
  openGraph: { type: "website", url: PATH, title: TITLE, description: DESCRIPTION },
};

/* Every statement here matches the product: pipeline schedules, routers/alerts.py, routers/reports.py, routers/hooks.py. */
const CONTENT: ProductPageContent = {
  path: PATH,
  name: "Workflow Automation, for teams that run data on a clock",
  breadcrumb: "Workflow Automation",
  headline: "Keep data moving without watching it",
  lead: "Pipelines run on a schedule or after each other, alerts go where your team already looks, and reports arrive on time. Tools you already use can start a refresh with one call.",
  shot: {
    src: "/product/dashboard.webp",
    width: 2400,
    height: 1500,
    alt: "A Sales dashboard in Vyuham: revenue, orders, average order and customers, with revenue over time and revenue by product.",
    caption: "A dashboard that can go out as a scheduled digest or PDF report.",
  },
  figure: {
    heading: "One chain, from sync to inbox",
    text: "A sync brings new rows in, a pipeline starts when it finishes and writes a Gold table, a quality gate stops it if something looks wrong, and the dashboard that reads the table goes out as a digest. Each step can tell someone when it fails.",
  },
  featuresTitle: "What works today",
  features: [
    ["Pipeline schedules", "Run a pipeline by hand, every hour, day or week, every few minutes or hours, or on a cron expression in the timezone you choose."],
    ["Run-after triggers", "Start a pipeline when another one finishes, so a chain of jobs runs in order without fixed times."],
    ["Alerts", "“Tell me when revenue over the last 7 days drops below 50,000.” Alerts reach people in the app, by email or through a webhook."],
    ["Dashboard digests", "Send a dashboard's summary daily, weekly or monthly, at the hour and in the timezone you set."],
    ["Scheduled reports", "Dashboard PDFs and Excel or CSV exports go out on a schedule."],
    ["Scheduled SQL", "Save a query in the SQL Workbench and run it daily, weekly or monthly."],
    ["Refresh hooks", "Airflow, Airbyte or cron can call one secret URL to refresh your datasets when their own jobs finish."],
  ],
  limits: [
    "Triggers are schedules, run-after links and refresh hooks. Changes in a source database don't start a run by themselves.",
    "Workflows are set up per module: pipelines, alerts and reports each have their own schedule.",
  ],
  roadmap: area("automation").roadmap,
  faq: [
    {
      q: "Can I keep using Airflow?",
      a: "Yes. Airflow, Airbyte or cron can call a refresh hook to refresh your Vyuham datasets, so Vyuham fits into the orchestration you already have.",
    },
    {
      q: "Will I know when a pipeline fails?",
      a: "Yes. You can be notified when a run fails, or when it succeeds, and a failed quality gate stops the run before the Gold table is written.",
    },
    {
      q: "Where can alerts go?",
      a: "To the app's notifications, to email addresses you list, and to a webhook URL.",
    },
  ],
  close: "Schedule your first pipeline today.",
};

export default function AutomationPage() {
  return <ProductPage c={CONTENT} description={DESCRIPTION} />;
}
