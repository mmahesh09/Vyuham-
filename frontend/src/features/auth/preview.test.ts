import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

import { read, run, showDate, unpack } from "../demo/engine.ts";
import { PREVIEW } from "./preview.ts";

test("the preview on the auth screens matches the sample orders", () => {
  const shop = unpack(JSON.parse(fs.readFileSync(new URL("../../../public/demo/orders.json", import.meta.url), "utf8")));
  const plan = read(shop, PREVIEW.question);
  assert.ok(plan);
  const answer = run(shop, plan);
  assert.equal(answer.headline, PREVIEW.answer);
  assert.equal(answer.total, PREVIEW.total);
  assert.deepEqual(answer.parts.map(({ label, value }) => ({ label, value })), PREVIEW.bars);
  assert.deepEqual(answer.sql.split("\n"), PREVIEW.sql);
  const [top] = answer.parts;
  assert.equal(top.orders.length, PREVIEW.orders);
  assert.deepEqual(
    top.orders.slice(0, PREVIEW.rows.length).map((o) => ({ id: o.id, date: showDate(shop, o.day), product: o.product, revenue: o.revenue })),
    PREVIEW.rows,
  );
});
