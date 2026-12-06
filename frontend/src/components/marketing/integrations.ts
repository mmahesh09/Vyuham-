/**
 * The databases Vyuham connects to, for the /integrations pages. Every statement here comes from the
 * connectors in backend/app/connectors: keep them in step when a connector changes.
 */
export type Integration = {
  slug: string;
  name: string;
  /** Other products reached through the same connector. */
  alsoCovers?: string;
  port: number;
  /** The <title>: what someone searching would type. */
  metaTitle: string;
  description: string;
  headline: string;
  lead: string;
  /** How the connection behaves, as title and text rows. */
  facts: [string, string][];
  /** What to have ready before connecting. */
  setup: string[];
  /** Honest differences and limits. */
  notes: string[];
  faq: { q: string; a: string }[];
};

/** The beta's cap on one read, from backend/app/connectors/extract.py. */
export const BETA_ROW_LIMIT = "1,000,000";

/** True of every connector, so said once on each page. */
export const SHARED_FACTS: [string, string][] = [
  [
    "Pick the tables, then sync on a schedule",
    "Choose the tables you want and refresh them every hour or every day. Each one becomes a dataset in your workspace.",
  ],
  [
    "Only the rows that changed",
    "Incremental syncs append new rows or upsert changed ones, using a date or ID column, with a checkpoint kept for every table. A full refresh handles tables without one.",
  ],
  [
    "Then use it everywhere",
    "Synced tables feed plain-English questions, dashboards, the SQL Workbench, dynamic tables and pipelines, under the same masking rules.",
  ],
];

export const INTEGRATIONS: Integration[] = [
  {
    slug: "postgresql",
    name: "PostgreSQL",
    port: 5432,
    metaTitle: "PostgreSQL analytics: dashboards and pipelines from your Postgres database",
    description:
      "Connect PostgreSQL to Vyuham read-only. Sync only the rows that changed, ask questions in plain English, build dashboards and SQL pipelines. Works with Supabase, Neon and any hosted Postgres.",
    headline: "Analytics on your PostgreSQL database, without touching it.",
    lead: "Vyuham reads PostgreSQL in read-only transactions, syncs the tables you pick, and turns them into dashboards, answers and pipelines.",
    facts: [
      ["Read-only by design", "Every transaction starts with SET TRANSACTION READ ONLY, so Vyuham can't change a row even with a user that could."],
      ["Every schema you can see", "Browse tables and views across the schemas your user can read. System schemas such as pg_catalog stay hidden."],
      ["Encrypted connections", "Choose require, verify-full (which also checks the server's certificate) or, for a private network, disable."],
      ["Connection poolers", "It works through PgBouncer in transaction mode, which is how many hosted Postgres services hand out connections."],
    ],
    setup: [
      "The host name and port (5432 unless you changed it)",
      "The database name",
      "A user with SELECT on the tables you want, ideally one made for Vyuham",
      "The database reachable from the internet, or through your provider's public endpoint",
    ],
    notes: [
      "Change data capture from the write-ahead log isn't supported yet; syncs use a date or ID column instead.",
      "Vyuham reads tables and views. It doesn't run functions or stored procedures.",
    ],
    faq: [
      {
        q: "Does Vyuham work with Supabase and Neon?",
        a: "Yes. Both are PostgreSQL, so you connect them with the PostgreSQL option using the connection details from their dashboard.",
      },
      {
        q: "Can Vyuham write to my PostgreSQL database?",
        a: "No. Every transaction is opened read-only, and what Vyuham builds, such as pipeline outputs and dynamic tables, lives in your Vyuham workspace.",
      },
      {
        q: "How often does it sync?",
        a: "Every hour or every day, per table. Incremental syncs bring across only new or changed rows.",
      },
    ],
  },
  {
    slug: "mysql",
    name: "MySQL",
    alsoCovers: "MariaDB",
    port: 3306,
    metaTitle: "MySQL and MariaDB analytics: dashboards and pipelines, read-only",
    description:
      "Connect MySQL or MariaDB to Vyuham read-only. Sync only the changed rows, ask questions in plain English, build dashboards and SQL pipelines on the same data.",
    headline: "Dashboards and answers from MySQL and MariaDB.",
    lead: "One connection reads one MySQL or MariaDB database in read-only sessions, and Vyuham keeps the tables you pick up to date.",
    facts: [
      ["Read-only sessions", "The session and every transaction are set to READ ONLY before a query runs, so nothing in your database changes."],
      ["MariaDB included", "MariaDB connects through the MySQL option. There is nothing extra to install."],
      ["TLS that can't be skipped", "With SSL on, Vyuham refuses to log in if the server doesn't offer an encrypted connection, instead of quietly carrying on without it."],
      ["One database per connection", "A connection reads the database you name. Add another connection for each further database."],
    ],
    setup: [
      "The host name and port (3306 unless you changed it)",
      "The database name",
      "A user with SELECT on the tables you want",
      "The server reachable from the internet",
    ],
    notes: [
      "Change data capture from the binary log isn't supported yet; syncs use a date or ID column instead.",
      "System databases such as mysql, sys and performance_schema are hidden.",
    ],
    faq: [
      {
        q: "Does Vyuham support MariaDB?",
        a: "Yes, through the MySQL option. Use your MariaDB host, port, database and user.",
      },
      {
        q: "Can I connect several MySQL databases?",
        a: "Yes. Each connection reads one database, so add one connection per database. Their tables can then be joined in pipelines and the SQL Workbench.",
      },
      {
        q: "Will it slow down my production database?",
        a: "Syncs read only the tables you pick, and incremental syncs read only rows newer than the last checkpoint. You can also point Vyuham at a read replica instead.",
      },
    ],
  },
  {
    slug: "sql-server",
    name: "SQL Server",
    alsoCovers: "Azure SQL Database",
    port: 1433,
    metaTitle: "SQL Server and Azure SQL analytics: dashboards and pipelines",
    description:
      "Connect Microsoft SQL Server or Azure SQL Database to Vyuham. Sync the tables you choose, ask questions in plain English, and build dashboards and SQL pipelines.",
    headline: "Analytics for SQL Server and Azure SQL Database.",
    lead: "Vyuham reads SQL Server over its native protocol, syncs the tables you pick, and puts them in front of the people who ask and the people who build.",
    facts: [
      ["Checked, rolled-back reads", "Each query is a single SELECT that Vyuham checks first, and every transaction is rolled back when it ends."],
      ["Schemas, like dbo", "Browse tables and views across the schemas your login can read. System schemas stay hidden."],
      ["Azure SQL Database", "Azure SQL connects with the same option: its server name, database and a SQL login."],
      ["Encryption on request", "Choose require to encrypt the connection, or disable on a private network."],
    ],
    setup: [
      "The server name and port (1433 unless you changed it)",
      "The database name",
      "A SQL login with read rights only (db_datareader is enough)",
      "The server reachable from the internet, with its firewall allowing the connection",
    ],
    notes: [
      "SQL Server has no read-only transaction, so give Vyuham a login that can only read. The checks above are a second line, not the first.",
      "The driver can require encryption but can't verify the server's certificate, so verify-full isn't offered for SQL Server.",
    ],
    faq: [
      {
        q: "Does Vyuham support Azure SQL Database?",
        a: "Yes. Connect it with the SQL Server option using the server name Azure shows, your database and a SQL login.",
      },
      {
        q: "What permissions does the login need?",
        a: "Read rights on the tables you want, such as the db_datareader role. Don't give it write rights: SQL Server can't open a read-only transaction, so the login is the real safeguard.",
      },
      {
        q: "Can Vyuham run my stored procedures?",
        a: "No. It runs single, checked SELECT statements on tables and views.",
      },
    ],
  },
  {
    slug: "redshift",
    name: "Amazon Redshift",
    port: 5439,
    metaTitle: "Amazon Redshift analytics: plain-English answers and dashboards",
    description:
      "Connect Amazon Redshift to Vyuham read-only. Sync the tables you choose, ask questions in plain English, build dashboards and SQL pipelines on top.",
    headline: "Put plain-English answers on top of Redshift.",
    lead: "Vyuham reads your Redshift cluster in read-only transactions and brings the tables you pick into a workspace both teams use.",
    facts: [
      ["Read-only transactions", "Every transaction opens with BEGIN READ ONLY, so the cluster's data can't be changed through Vyuham."],
      ["Schemas and views", "Browse tables and views across the schemas your user can read, read from information_schema."],
      ["Works on single-node clusters", "Results aren't streamed through a server-side cursor, which single-node clusters limit, so small clusters work as well as large ones."],
      ["Encrypted connections", "Choose require, verify-full or, on a private network, disable."],
    ],
    setup: [
      "The cluster endpoint and port (5439 unless you changed it)",
      "The database name",
      "A user with SELECT on the schemas and tables you want",
      "The cluster publicly accessible, with its security group allowing the connection",
    ],
    notes: [
      "Results come across in one read rather than streamed, so very wide tables are best synced incrementally.",
    ],
    faq: [
      {
        q: "Why use Vyuham on top of Redshift?",
        a: "So the people who ask questions get answers and dashboards without writing SQL, while engineers keep building pipelines and SQL on the same tables.",
      },
      {
        q: "Can Vyuham write to Redshift?",
        a: "No. Every transaction opens read-only. Pipeline outputs and dynamic tables live in your Vyuham workspace.",
      },
      {
        q: "Which port does Redshift use?",
        a: "5439 by default. Use the endpoint and port shown on your cluster's page in the AWS console.",
      },
    ],
  },
];

export const integrationBySlug = (slug: string) => INTEGRATIONS.find((i) => i.slug === slug);
