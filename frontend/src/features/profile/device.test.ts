// Run with: npm run test:unit   (Node's built-in test runner; Node 23 runs TypeScript directly)
import assert from "node:assert/strict";
import { test } from "node:test";

import { describeDevice } from "./device.ts";

test("names browser and OS from common user agents", () => {
  const chromeWin = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
  assert.deepEqual(describeDevice(chromeWin), { label: "Chrome on Windows", mobile: false });
  const edge = chromeWin + " Edg/131.0.0.0";
  assert.equal(describeDevice(edge).label, "Edge on Windows");
  const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
  assert.deepEqual(describeDevice(iphone), { label: "Safari on iOS", mobile: true });
  const firefoxMac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14.5; rv:132.0) Gecko/20100101 Firefox/132.0";
  assert.equal(describeDevice(firefoxMac).label, "Firefox on macOS");
});

test("falls back when the user agent is missing or unknown", () => {
  assert.deepEqual(describeDevice(null), { label: "Unknown device", mobile: false });
  assert.equal(describeDevice("curl/8.5.0").label, "Browser");
});
