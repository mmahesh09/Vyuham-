import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { withRecentDates } from "./sample.ts";

const csv = readFileSync(new URL("../../../public/demo/sample-sales.csv", import.meta.url), "utf8");
const dates = (s: string) => s.trim().split(/\r?\n/).slice(1).map((l) => l.split(",")[0]);

test("the newest order lands on today and the gaps between orders stay the same", () => {
  const moved = withRecentDates(csv, "2027-03-01");
  assert.equal(dates(moved).toSorted().at(-1), "2027-03-01");
  const gap = (d: string[]) => Date.parse(d[1]) - Date.parse(d[0]);
  assert.equal(gap(dates(moved)), gap(dates(csv)));
  assert.equal(moved.split("\n").length, csv.split("\n").length);
  assert.ok(moved.startsWith("Date,Region,Product,Units,Amount,Channel"));
});
