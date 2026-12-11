/** What one stat in the band says, and the optional small visual that backs it. */
export type StatVisual =
  | { kind: "trend"; values: number[] }
  | { kind: "uptime"; days: number[] }
  | { kind: "distribution"; bins: number[]; max: number; marker: number }
  | { kind: "map"; points: [number, number][] };

export type Stat = {
  label: string;
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  notation?: "standard" | "compact";
  /** One line under the number. */
  detail?: string;
  /** Replaces the detail line on hover or focus. */
  context?: string;
  visual?: StatVisual;
};

/**
 * Vyuham's numbers as the product ships today, counted from the product itself (connectors, the sensitive-data
 * scanner, workspace roles, plans). Usage numbers such as customers or rows processed belong here only once measured.
 */
export const stats: Stat[] = [
  {
    label: "Databases you can connect",
    value: 5,
    detail: "PostgreSQL, MySQL, MariaDB, SQL Server, Redshift",
    context: "Read-only, refreshed hourly or daily. CSV, Excel, JSON and Parquet uploads too",
  },
  {
    label: "Kinds of sensitive data found for you",
    value: 6,
    detail: "Emails, phones, names, addresses, financial details, IDs",
    context: "Masked by role in queries, exports, dashboards and share links",
  },
  {
    label: "Roles in every workspace",
    value: 4,
    detail: "Owner, admin, data engineer and viewer",
    context: "Every export and policy change goes into the audit log",
  },
  {
    label: "Paid plans from, a month",
    value: 999,
    prefix: "₹",
    detail: "Free during the beta, no card needed",
    context: "Each plan sets users, storage, AI credits and pipeline runs",
  },
];
