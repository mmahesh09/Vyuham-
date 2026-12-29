import assert from "node:assert/strict";
import { test } from "node:test";

import type { Plugin } from "./api.ts";
import { countByCategory, letters, select } from "./filter.ts";

const plugin = (slug: string, over: Partial<Plugin> = {}) =>
  ({ slug, name: slug, description: "", category: "databases", more_categories: [], keywords: [], status: "planned", ...over }) as Plugin;
const ALL = [
  plugin("cassandra", { name: "Apache Cassandra", more_categories: ["apache"] }),
  plugin("mysql", { name: "MySQL", status: "production", keywords: ["mariadb"] }),
  plugin("redis", { name: "Redis", description: "Key counts, and it is not MySQL" }),
  plugin("redshift", { name: "Amazon Redshift", status: "beta", category: "warehouses" }),
];
const slugs = (f: Parameters<typeof select>[1]) => select(ALL, f).map((p) => p.slug);

test("what works today comes first, then the closest name", () => {
  assert.deepEqual(slugs({}), ["redshift", "mysql", "cassandra", "redis"]);
  assert.deepEqual(slugs({ q: "mysql" }), ["mysql", "redis"]);
  assert.deepEqual(slugs({ q: "red" }), ["redshift", "redis"]);
});
test("other names for the same database find it", () => assert.deepEqual(slugs({ q: "MariaDB" }), ["mysql"]));
test("a search for nothing we have finds nothing", () => assert.deepEqual(slugs({ q: "mysql xyz" }), []));
test("filters combine", () => {
  assert.deepEqual(slugs({ category: "apache" }), ["cassandra"]);
  assert.deepEqual(slugs({ status: "available", category: "databases" }), ["mysql"]);
  assert.deepEqual(slugs({ status: "beta" }), ["redshift"]);
});
test("empty categories are left out", () => {
  const out = countByCategory([{ id: "databases", label: "Databases" }, { id: "custom", label: "Custom" }], ALL);
  assert.deepEqual(out.map((c) => [c.id, c.plugins.length, c.ready]), [["databases", 3, 1]]);
});
test("letter marks skip the vendor", () => assert.deepEqual(["Amazon S3", "Azure Event Hubs", "dbt Core", "SQL Server and Azure SQL", "Fivetran"].map(letters), ["S3", "EH", "dbt", "MS", "Fi"]));
