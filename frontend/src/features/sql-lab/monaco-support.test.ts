// Run with: npm run test:unit   (Node's built-in test runner; Node 23 runs TypeScript directly)
import assert from "node:assert/strict";
import { test } from "node:test";

import { completionItems, cssColorToHex, hoverFor, paramRanges, wordAt } from "./monaco-support.ts";
import type { Table } from "./params.ts";

const TABLES: Table[] = [
  {
    table: "orders",
    dataset_id: "d1",
    dataset_name: "Orders 2026",
    row_count: 1200,
    columns: [
      { name: "Order ID", type: "number" },
      { name: "region", type: "category", empty_ratio: 0.25 },
    ],
  },
  { table: "customers", dataset_id: "d2", dataset_name: "Customers", row_count: 40, columns: [{ name: "region", type: "category" }] },
];

test("suggests tables, then columns (quoted when needed), then SQL words", () => {
  const items = completionItems(TABLES);
  const orders = items.find((i) => i.label === "orders")!;
  assert.equal(orders.kind, "table");
  assert.equal(orders.detail, "Orders 2026 · 1,200 rows");
  assert.equal(items.find((i) => i.label === "Order ID")!.insertText, '"Order ID"');
  // A column in two tables is listed once.
  const region = items.filter((i) => i.label === "region");
  assert.equal(region.length, 1);
  assert.equal(region[0].detail, "category · orders, customers");
  assert.ok(items.some((i) => i.label === "GROUP BY" && i.kind === "keyword"));
  assert.ok(orders.sortText < region[0].sortText && region[0].sortText < items.find((i) => i.label === "SELECT")!.sortText);
});

test("hover describes tables and columns, quoted or not", () => {
  assert.deepEqual(hoverFor("orders", TABLES), ["**orders** (table)", "Dataset: Orders 2026 · 1,200 rows · 2 columns"]);
  assert.deepEqual(hoverFor('"Order ID"', TABLES), ["**Order ID** (number)", "In orders"]);
  assert.deepEqual(hoverFor("REGION", TABLES), ["**region** (category)", "In orders, customers", "25% empty"]);
  assert.equal(hoverFor("nothing", TABLES), null);
});

test("finds every {{param}} with 1-based columns", () => {
  assert.deepEqual(paramRanges("SELECT 1\nWHERE a > {{min}} AND b < {{ max }}"), [
    { line: 2, start: 11, end: 18 },
    { line: 2, start: 27, end: 36 },
  ]);
  assert.deepEqual(paramRanges("{{1bad}}"), []);
});

test("picks the quoted name or word under the cursor", () => {
  const line = 'SELECT "Order ID", region FROM orders';
  assert.deepEqual(wordAt(line, 12), { word: '"Order ID"', start: 8, end: 18 });
  assert.deepEqual(wordAt(line, 20), { word: "region", start: 20, end: 26 });
  assert.equal(wordAt("a + b", 3), null);
});

test("turns CSS colours into hex", () => {
  assert.equal(cssColorToHex("#FFB37A", "#000000"), "#ffb37a");
  assert.equal(cssColorToHex(" #abc ", "#000000"), "#aabbcc");
  assert.equal(cssColorToHex("rgb(255, 179, 122)", "#000000"), "#ffb37a");
  assert.equal(cssColorToHex("rgb(1 2 3 / 50%)", "#000000"), "#010203");
  assert.equal(cssColorToHex("oklch(70% 0.1 50)", "#123456"), "#123456");
});
