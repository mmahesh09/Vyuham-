import { CONNECTORS } from "@/components/marketing/integrations";
import type { FeatureStatus } from "@/content/features";
import { byStatus } from "@/features/connectors/status";
import type { IntegrationStatuses } from "@/features/integrations/grid";

export type IntegrationCategory = "database" | "warehouse" | "storage" | "engine" | "ai" | "developer";
export type IntegrationEntry = {
  id: string;
  name: string;
  category: IntegrationCategory;
  status: FeatureStatus;
  description: string;
  /** People can use it today. */
  works: boolean;
  /** The guide for it on this site. */
  docs?: { href: string; label: string };
};

/** In page order. `empty` is what a category says while nothing in it works yet. */
export const DIRECTORY_CATEGORIES: { id: IntegrationCategory; label: string; text: string; anchor?: string; empty?: string }[] = [
  { id: "database", label: "Databases", text: "Read-only. Pick the tables, and Vyuham syncs the rows that changed." },
  { id: "warehouse", label: "Data Warehouses", text: "The same read-only sync, from the warehouse you already load." },
  { id: "storage", label: "Cloud Storage", text: "Paste a link, and Vyuham reads the file from there." },
  { id: "engine", label: "Data Engineering Tools", text: "Your jobs stay where they run. They tell Vyuham when new data is ready." },
  {
    id: "ai",
    label: "AI Model Providers",
    anchor: "ai-providers",
    text: "The models behind AI help with SQL and pipelines.",
    empty: "No AI model is connected today, and nothing you load is sent to one. Plain-English questions are read by fixed rules on our own servers.",
  },
  { id: "developer", label: "Developer Tools", anchor: "developer-tools", text: "One call in, one call out, from any language that speaks HTTP." },
];

const HOOK = { href: "/docs/api-reference", label: "Read the API reference" };

/**
 * What works besides the database connectors, each checked against the code: links and Sheets (backend/app/url_ingest.py),
 * refresh hooks (routers/hooks.py) and alert webhooks (notify.py).
 */
const WORKING: Omit<IntegrationEntry, "works">[] = [
  { id: "google-sheets", name: "Google Sheets", category: "storage", status: "available", description: "A sheet shared as “Anyone with the link”, refreshed every hour or every day.", docs: { href: "/docs/connect-data", label: "Read the guide" } },
  { id: "file-link", name: "Public file links", category: "storage", status: "available", description: "A CSV, Excel, JSON or Parquet file at an address anyone can open.", docs: { href: "/docs/connect-data", label: "Read the guide" } },
  { id: "airflow", name: "Apache Airflow", category: "engine", status: "available", description: "End a DAG with one call, and Vyuham refreshes the datasets you chose.", docs: { href: "/docs/connect-data#example-airflow", label: "See the example DAG" } },
  { id: "airbyte", name: "Airbyte", category: "engine", status: "available", description: "Point its “sync succeeded” webhook at a refresh hook.", docs: HOOK },
  { id: "cron", name: "Cron", category: "engine", status: "available", description: "One curl command after your own script finishes.", docs: HOOK },
  { id: "refresh-hooks", name: "Refresh hooks", category: "developer", status: "available", description: "A secret URL that refreshes the datasets behind it when you call it.", docs: HOOK },
  { id: "alert-webhooks", name: "Alert webhooks", category: "developer", status: "available", description: "Alerts posted as JSON to your own URL, or to a Slack or Teams incoming webhook.", docs: { href: "/docs/webhooks", label: "Read the webhook guide" } },
];

/** On the way but not on the live site. Amazon S3 and Kafka have a plugin in the Hub, which isn't open yet. */
const COMING: Omit<IntegrationEntry, "works">[] = [
  { id: "aws-s3", name: "Amazon S3", category: "storage", status: "coming_soon", description: "Files from your own S3 buckets." },
  { id: "kafka", name: "Apache Kafka", category: "engine", status: "coming_soon", description: "Messages from the topics you choose." },
  { id: "claude", name: "Claude, by Anthropic", category: "ai", status: "coming_soon", description: "Switched off on the live site while we test it. Will write and explain SQL, and draft pipelines you approve.", docs: { href: "/docs/ai-data-flow", label: "See what it will read" } },
];

/** The connector catalog without its "on request" entries: those aren't built and have no date, so only the store in the app takes requests for them. */
const connectors = byStatus(CONNECTORS).flatMap(({ id, name, category, status, description }): Omit<IntegrationEntry, "works">[] =>
  status === "on_request"
    ? []
    : [{ id, name, category: category as IntegrationCategory, status, description, docs: status === "coming_soon" ? undefined : { href: `/integrations/${id}`, label: "See how it connects" } }],
);

const DIRECTORY: Omit<IntegrationEntry, "works">[] = [...connectors, ...WORKING, ...COMING];

/** The directory with the same statuses as the homepage's grid. What isn't on the grid keeps the one written here. */
export const directory = (statuses: IntegrationStatuses): IntegrationEntry[] =>
  DIRECTORY.map((e) => {
    const shown = statuses[e.id === "claude" ? "anthropic" : e.id];
    const works = (e.status === "available" || e.status === "beta") && shown !== "not_integrated";
    if (!shown) return { ...e, works };
    return { ...e, works, status: shown === "integrated" ? "available" : shown === "not_integrated" ? "not_integrated" : "testing" };
  });
