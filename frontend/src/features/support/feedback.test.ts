import assert from "node:assert/strict";
import { test } from "node:test";

import { feedbackSubject } from "./feedback.ts";

test("the subject names the kind and stays short", () => {
  assert.equal(feedbackSubject("usability", " Hard to\n find  exports "), "Usability feedback: Hard to find exports");
  const long = feedbackSubject("bug", "x".repeat(5000));
  assert.ok(long.length <= 200 && long.endsWith("…"));
});
