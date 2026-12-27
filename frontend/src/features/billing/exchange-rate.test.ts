import assert from "node:assert/strict";
import { test } from "node:test";

import { parseRate } from "./exchange-rate.ts";

test("reads a published rate", () => {
  assert.deepEqual(parseRate({ amount: 1, base: "USD", date: "2026-12-24", rates: { INR: 92.89 } }), { inr: 92.89, date: "2026-12-24" });
});

test("refuses anything that isn't a usable dollar-to-rupee rate", () => {
  for (const bad of [
    null,
    {},
    { base: "EUR", date: "2026-12-24", rates: { INR: 100 } },
    { base: "USD", date: "2026-12-24", rates: {} },
    { base: "USD", date: "2026-12-24", rates: { INR: 0 } },
    { base: "USD", date: "2026-12-24", rates: { INR: "92.89" } },
    { base: "USD", date: "yesterday", rates: { INR: 92.89 } },
  ]) assert.equal(parseRate(bad), null);
});
