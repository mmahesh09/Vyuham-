/**
 * The databases Vyuham connects to, in one place. Every page, menu and answer that names them reads this list.
 * databases.test.ts checks it against the integration grid, whose statuses come from the connector code and its tests.
 */
export type DatabaseName = "PostgreSQL" | "MySQL" | "MariaDB" | "SQL Server" | "Amazon Redshift";

type Database = {
  name: DatabaseName;
  /** Its entry in the grid (integrations.json). MariaDB connects through the MySQL connector. */
  integration: string;
  testing?: true;
  /** Every session is opened read-only. SQL Server has no such session: there Vyuham only ever sends a checked SELECT. */
  readOnlySession: boolean;
};

export const DATABASES: Database[] = [
  { name: "PostgreSQL", integration: "postgresql", readOnlySession: true },
  { name: "MySQL", integration: "mysql", readOnlySession: true },
  { name: "MariaDB", integration: "mysql", readOnlySession: true },
  { name: "SQL Server", integration: "sql-server", readOnlySession: false },
  { name: "Amazon Redshift", integration: "redshift", testing: true, readOnlySession: true },
];

/** Open to everyone, and tested. */
export const READY = DATABASES.filter((d) => !d.testing).map((d) => d.name);

function list(names: string[], word: "and" | "or") {
  return `${names.slice(0, -1).join(", ")} ${word} ${names[names.length - 1]}`;
}
const ALL = DATABASES.map((d) => (d.testing ? `${d.name} (in testing)` : d.name));

/** "PostgreSQL, MySQL, MariaDB, SQL Server and Amazon Redshift (in testing)" */
export const DATABASES_AND = list(ALL, "and");
export const DATABASES_OR = list(ALL, "or");
/** "PostgreSQL, MySQL, MariaDB and Redshift" */
export const READ_ONLY_SESSIONS = list(DATABASES.filter((d) => d.readOnlySession).map((d) => d.name.replace("Amazon ", "")), "and");
