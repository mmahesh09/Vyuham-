// Run with: npm run test:unit
// The checks on /try must pass for real answers and fail for a plan the sample can't support.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { check, DIMENSIONS, EVERYTHING, GROUPS, MEASURES, read, reading, run, unpack, type Group, type Measure, type Plan } from "./engine.ts";

const shop = unpack(JSON.parse(readFileSync(new URL("../../../public/demo/orders.json", import.meta.url), "utf8")));
const failed = (plan: Plan) => check(shop, plan, run(shop, plan)).filter((c) => !c.ok).map((c) => c.name);
const base: Plan = { measure: "revenue", group: "month", filters: {}, ...EVERYTHING, top: 0, lowest: false };

test("every measure, split and filter the demo offers passes its checks", () => {
  for (const measure of Object.keys(MEASURES) as Measure[])
    for (const group of Object.keys(GROUPS) as Group[]) {
      assert.deepEqual(failed({ ...base, measure, group }), []);
      for (const dim of DIMENSIONS) for (const value of shop.values[dim]) assert.deepEqual(failed({ ...base, measure, group, filters: { [dim]: value } }), []);
    }
});

test("the example questions pass, and say how they were read", () => {
  const top = read(shop, "Top 3 products in October")!;
  assert.deepEqual(failed(top), []);
  assert.equal(reading(top), "Revenue by product, every order, October 2026, top 3");
});

test("a value or a date the sample doesn't hold fails", () => {
  assert.deepEqual(failed({ ...base, filters: { region: "Atlantis" } }), ["Filter values exist"]);
  assert.deepEqual(failed({ ...base, to: 900 }), ["Dates are covered"]);
});

test("losing rows between the query and the chart fails", () => {
  const answer = run(shop, base);
  const lossy = { ...answer, parts: answer.parts.slice(1) };
  assert.deepEqual(check(shop, base, lossy).filter((c) => !c.ok).map((c) => c.name), ["Every order is counted once"]);
});
