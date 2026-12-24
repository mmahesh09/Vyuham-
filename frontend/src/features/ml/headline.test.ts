import assert from "node:assert/strict";
import { test } from "node:test";

import { headline, percent } from "./headline.ts";

const result = (metrics: Record<string, number>, baseline: Record<string, number>, beat_baseline: boolean) => ({ metrics, baseline, beat_baseline }) as never;

test("percentages never round to a false 0 or 100", () => {
  assert.equal(percent(0.996), "over 99%");
  assert.equal(percent(1), "100%");
  assert.equal(percent(0.004), "under 1%");
  assert.equal(percent(0.845), "85%");
});

test("a category model is compared with guessing", () => {
  const h = headline({ target: "churned", task: "classification", result: result({ accuracy: 0.84, balanced_accuracy: 0.8 }, { accuracy: 0.71, balanced_accuracy: 0.5 }, true) });
  assert.equal(h.title, "This model can predict churned");
  assert.match(h.detail, /Right 84%.*71%/);
});

test("a lopsided column uses the score that decided it", () => {
  const h = headline({ target: "churned", task: "classification", result: result({ accuracy: 0.9, balanced_accuracy: 0.75 }, { accuracy: 0.95, balanced_accuracy: 0.5 }, true) });
  assert.match(h.detail, /finds 75%.*50%/);
});

test("a model that loses to guessing says so", () => {
  const h = headline({ target: "spend", task: "regression", result: result({ mae: 21, rmse: 25, r2: -0.1 }, { mae: 20.5, rmse: 24, r2: 0 }, false) });
  assert.equal(h.title, "This model didn't beat guessing");
  assert.match(h.detail, /Off by 21.*20\.5/);
});
