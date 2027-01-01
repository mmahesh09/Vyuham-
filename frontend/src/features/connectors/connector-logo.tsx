import { cn } from "@/lib/utils";

/**
 * Connectors with a mark in public/connectors, from Simple Icons (see the LICENSE.txt there). Any other gets its first
 * letter: never draw a logo from memory or load one from another site. Simple Icons took out Amazon, Microsoft, Oracle,
 * Tableau, OpenAI and dbt because their owners don't allow it without permission, so don't add those from an old version.
 */
export const WITH_LOGO = new Set([
  "airbyte", "airflow", "anthropic", "bigquery", "cassandra", "clickhouse", "cockroachdb", "databricks", "doris", "duckdb", "elasticsearch", "flink",
  "google-cloud-storage", "google-drive", "grafana", "hubspot", "huggingface", "kafka", "looker", "metabase", "minio", "mlflow", "mongodb", "mysql",
  "nifi", "ollama", "postgresql", "pytorch", "razorpay", "redis", "shopify", "singlestore", "snowflake", "spark", "stripe", "superset", "tensorflow",
  "teradata", "trino", "zoho-crm",
]);

/** A connector's mark on a plain tile. Decorative: its name is always written beside it. */
export function ConnectorLogo({ id, name, className }: { id: string; name: string; className?: string }) {
  return (
    <span aria-hidden className={cn("flex size-10 shrink-0 items-center justify-center rounded-lg bg-surface-2 font-display text-lg font-medium text-text", className)}>
      {WITH_LOGO.has(id) ? (
        // A small static file: next/image has nothing to resize.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/connectors/${id}.svg`} alt="" width={22} height={22} loading="lazy" decoding="async" className="dark:invert" />
      ) : (
        name[0]
      )}
    </span>
  );
}
