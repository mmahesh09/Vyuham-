import assert from "node:assert/strict";
import test from "node:test";

import { BUILT_STATUSES, emptyCells, filterGrid, gridEntries, mergeStatuses } from "./grid.ts";

const all = gridEntries(BUILT_STATUSES);
const none = { query: "", category: "", status: "" };

test("without the API the built statuses show, working ones first", () => {
  assert.deepEqual(mergeStatuses(null), BUILT_STATUSES);
  assert.deepEqual(all.slice(0, 3).map((e) => e.integration_id), ["postgresql", "mysql", "sql-server"]);
  assert.equal(all.length, 43);
});

test("the API's status wins, and one this site doesn't know claims nothing", () => {
  const s = mergeStatuses({ mysql: "testing", kafka: "brilliant", gone: "integrated" });
  assert.equal(s.mysql, "testing");
  assert.equal(s.kafka, "unverified");
  assert.equal(s.postgresql, "integrated");
  assert.equal("gone" in s, false);
  assert.equal(gridEntries(s).filter((e) => e.status === "integrated").length, 2);
  assert.equal(gridEntries({})[0].status, "unverified");
});

test("search and filters work together", () => {
  assert.deepEqual(filterGrid(all, { ...none, query: " AZURE " }).map((e) => e.name), ["Azure Data Lake", "Azure Blob Storage"]);
  assert.deepEqual(filterGrid(all, { query: "", category: "warehouse", status: "testing" }).map((e) => e.name), ["Amazon Redshift", "BigQuery"]);
  assert.equal(filterGrid(all, { ...none, query: "zzz" }).length, 0);
});

test("the last row is filled", () => {
  assert.deepEqual([emptyCells(43, 6), emptyCells(43, 4), emptyCells(43, 2), emptyCells(12, 6)], [5, 1, 1, 0]);
});
