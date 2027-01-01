import assert from "node:assert/strict";
import { test } from "node:test";

import { CONSENT_DAYS, CONSENT_VERSION, parseConsent } from "./consent.ts";

const now = Date.parse("2027-01-02T00:00:00Z");
const stored = (over: object = {}) =>
  JSON.stringify({ version: CONSENT_VERSION, at: "2027-01-01T00:00:00.000Z", analytics: true, functional: false, ...over });

test("a saved choice is read back with its time", () => {
  assert.deepEqual(parseConsent(stored(), now), { version: CONSENT_VERSION, at: "2027-01-01T00:00:00.000Z", analytics: true, functional: false });
});

test("no choice, damaged values and an older version all mean: ask", () => {
  for (const raw of [null, "", "{", "1", "[]", stored({ version: 0 }), stored({ at: "soon" }), stored({ at: 5 })]) assert.equal(parseConsent(raw, now), null);
});

test("only a real true allows a category", () => {
  const c = parseConsent(stored({ analytics: "true", functional: 1 }), now);
  assert.equal(c?.analytics, false);
  assert.equal(c?.functional, false);
});

test("the choice runs out", () => {
  const at = (days: number) => new Date(now - days * 86_400_000).toISOString();
  assert.ok(parseConsent(stored({ at: at(CONSENT_DAYS - 1) }), now));
  assert.equal(parseConsent(stored({ at: at(CONSENT_DAYS) }), now), null);
});
