import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { BUILT_STATUSES, filterGrid, gridEntries } from "../features/integrations/grid.ts";
import { DATABASES, DATABASES_AND, READ_ONLY_SESSIONS } from "./databases.ts";

const entries = gridEntries(BUILT_STATUSES);
const find = (query: string) => filterGrid(entries, { query, category: "", status: "" });

test("each database is in the grid under its own name, with the same status", () => {
  for (const d of DATABASES) {
    const entry = find(d.name).find((e) => e.integration_id === d.integration);
    assert.ok(entry, `${d.name} isn't in the grid`);
    assert.equal(entry.status, d.testing ? "testing" : "integrated", d.name);
  }
});

test("the list has every database and warehouse the grid calls integrated", () => {
  const ours = new Set(DATABASES.map((d) => d.integration));
  const missing = entries.filter((e) => ["database", "warehouse"].includes(e.category) && e.status === "integrated" && !ours.has(e.integration_id));
  assert.deepEqual(missing.map((e) => e.name), []);
});

test("the sentences read as written", () => {
  assert.equal(DATABASES_AND, "PostgreSQL, MySQL, MariaDB, SQL Server and Amazon Redshift (in testing)");
  assert.equal(READ_ONLY_SESSIONS, "PostgreSQL, MySQL, MariaDB and Redshift");
});

// The docs are plain text, which the chat and the docs search read too, so they are checked instead of filled in
test("the docs name the same databases", () => {
  const doc = (name: string) => readFileSync(`content/docs/${name}.mdx`, "utf8");
  for (const { name } of DATABASES) for (const page of ["connect-data", "overview"]) assert.ok(doc(page).includes(name), `${page}.mdx doesn't name ${name}`);
  for (const page of ["security", "connect-data", "architecture"]) assert.ok(doc(page).includes(`${READ_ONLY_SESSIONS} are read inside read-only transactions`), `${page}.mdx names other databases as read-only sessions`);
});
