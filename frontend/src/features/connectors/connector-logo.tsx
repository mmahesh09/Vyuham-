import { cn } from "@/lib/utils";

/**
 * Connectors with a mark in public/connectors, from Simple Icons (see the LICENSE.txt there). Any other gets its first
 * letter: never draw a logo from memory or load one from another site.
 */
export const WITH_LOGO = new Set([
  "bigquery", "cassandra", "clickhouse", "cockroachdb", "databricks", "google-cloud-storage", "google-drive", "hubspot", "mongodb", "mysql",
  "postgresql", "razorpay", "shopify", "singlestore", "snowflake", "spark", "stripe", "teradata", "trino", "zoho-crm",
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
