import { cn } from "@/lib/utils";

/**
 * Connectors with a logo in public/connectors: the brand's own file in its own colours (sources in the LICENSE.txt
 * there). Any other gets its first letter. Never draw a logo from memory or load one from another site.
 */
export const WITH_LOGO = new Set([
  "airbyte", "airflow", "anthropic", "aws-athena", "aws-s3", "azure-blob-storage", "azure-data-lake", "bigquery", "cassandra", "clickhouse",
  "cockroachdb", "dagster", "databricks", "dbt", "doris", "duckdb", "dynamodb", "elasticsearch", "flink", "google-cloud-storage", "google-drive",
  "grafana", "hubspot", "huggingface", "kafka", "looker", "meltano", "metabase", "minio", "mlflow", "mongodb", "mysql", "nifi", "ollama", "openai",
  "oracle", "postgresql", "power-bi", "pytorch", "razorpay", "redis", "redshift", "salesforce", "shopify", "singlestore", "snowflake", "spark",
  "sql-server", "stripe", "superset", "tableau", "tensorflow", "teradata", "trino", "zoho-crm",
]);

/** Logos too dark for the dark theme: shown in white there, as these brands do themselves. */
const WHITE_ON_DARK = new Set(["anthropic", "kafka", "meltano", "mysql", "ollama", "openai", "razorpay"]);

/** The logo itself. Decorative: the name is always written beside it. */
export function LogoImage({ id, src = `/connectors/${id}.svg`, size, className }: { id: string; src?: string; size: number; className?: string }) {
  return (
    // A small static file: next/image has nothing to resize.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={size} height={size} loading="lazy" decoding="async" className={cn("object-contain", WHITE_ON_DARK.has(id) && "dark:brightness-0 dark:invert", className)} />
  );
}

/** A connector's mark on a plain tile. Decorative: its name is always written beside it. */
export function ConnectorLogo({ id, name, className }: { id: string; name: string; className?: string }) {
  return (
    <span aria-hidden className={cn("flex size-10 shrink-0 items-center justify-center rounded-lg bg-surface-2 font-display text-lg font-medium text-text", className)}>
      {WITH_LOGO.has(id) ? <LogoImage id={id} size={24} className="size-6" /> : name[0]}
    </span>
  );
}
