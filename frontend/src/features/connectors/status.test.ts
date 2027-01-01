import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

import { byStatus, isConnectable, matches, STATUS_LABEL, type ConnectorStatus } from "./status.ts";

const CATALOG = JSON.parse(readFileSync("src/config/connectors.generated.json", "utf8")) as {
  categories: { id: string }[];
  connectors: { id: string; name: string; description: string; category: string; status: ConnectorStatus }[];
};

test("only available and beta can be connected", () => {
  assert.deepEqual((Object.keys(STATUS_LABEL) as ConnectorStatus[]).filter(isConnectable), ["available", "beta"]);
});

test("sorted by status, keeping the catalog's order inside each", () => {
  const list = [
    { id: "a", status: "on_request" },
    { id: "b", status: "available" },
    { id: "c", status: "coming_soon" },
    { id: "d", status: "beta" },
    { id: "e", status: "available" },
  ] as const;
  assert.deepEqual(byStatus(list).map((c) => c.id), ["b", "e", "d", "c", "a"]);
  assert.equal(list[0].id, "a"); // the list passed in is left alone
});

test("search looks at names and descriptions, whatever the case", () => {
  assert.deepEqual(CATALOG.connectors.filter((c) => matches(c, " mariadb ")).map((c) => c.id), ["mysql"]);
  assert.equal(CATALOG.connectors.filter((c) => matches(c, "")).length, CATALOG.connectors.length);
});

test("every connector has a known status and category", () => {
  const categories = new Set(CATALOG.categories.map((c) => c.id));
  for (const c of CATALOG.connectors) assert.ok(c.status in STATUS_LABEL && categories.has(c.category), c.id);
});

test("every logo is a real file for a tool in the catalog or on the integration grid", () => {
  const source = readFileSync("src/features/connectors/connector-logo.tsx", "utf8");
  const listed = [...source.split("new Set([")[1].split("])")[0].matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort();
  const files = readdirSync("public/connectors").filter((f) => f.endsWith(".svg")).map((f) => f.slice(0, -4)).sort();
  assert.deepEqual(listed, files);
  const grid = JSON.parse(readFileSync("src/config/integrations.generated.json", "utf8")) as { integrations: { integration_id: string; logo: string | null }[] };
  const ids = new Set([...CATALOG.connectors.map((c) => c.id), ...grid.integrations.filter((i) => i.logo).map((i) => i.integration_id)]);
  assert.deepEqual(listed.filter((id) => !ids.has(id)), []);
});
