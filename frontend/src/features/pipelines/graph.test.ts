// Run with: npm run test:unit   (Node's built-in test runner; Node 23 runs TypeScript directly)
import assert from "node:assert/strict";
import { test } from "node:test";

import type { PGraph, PNode, StepType } from "@/features/platform/api";

import { autoLayout, canConnect, duplicate, inputProblems, search, uniqueName } from "./graph.ts";

const node = (id: string, type: StepType, name?: string, label = id): PNode => ({
  id, position: { x: 0, y: 0 }, data: { label, detail: "", kind: "agent", config: { type, ...(name ? { name } : {}) } },
});

const g = (): PGraph => ({
  nodes: [node("t", "schedule"), node("a", "source", "orders"), node("b", "source", "customers"), node("j", "join", "joined"), node("f", "filter", "paid"), node("w", "destination")],
  edges: [{ id: "1", source: "t", target: "a" }, { id: "2", source: "a", target: "j" }, { id: "3", source: "j", target: "f" }],
});

test("connections follow each step's inputs and outputs", () => {
  assert.deepEqual(canConnect(g(), { source: "b", target: "j" }), { ok: true }); // a join's second input
  const full = { ...g(), edges: [...g().edges, { id: "4", source: "b", target: "j" }] };
  assert.equal(canConnect(full, { source: "f", target: "j" }).ok, false); // a third input
  assert.match((canConnect(g(), { source: "f", target: "a" }) as { reason: string }).reason, /takes no input/);
  assert.match((canConnect(g(), { source: "w", target: "f" }) as { reason: string }).reason, /writes a table/);
  assert.match((canConnect(g(), { source: "f", target: "j" }) as { reason: string }).reason, /loop/); // j -> f -> j
  assert.equal(canConnect(g(), { source: "a", target: "j" }).ok, false); // already connected
  assert.equal(canConnect(g(), { source: "t", target: "b" }).ok, true); // schedule links aren't data inputs
});

test("missing inputs are reported per step", () => {
  const p = inputProblems(g());
  assert.match(p.j, /2 inputs/);
  assert.match(p.w, /Connect an input/);
  assert.equal(p.f, undefined);
});

test("auto-layout places steps after their inputs", () => {
  const laid = autoLayout(g());
  const x = Object.fromEntries(laid.nodes.map((n) => [n.id, n.position.x]));
  assert.ok(x.t < x.a && x.a < x.j && x.j < x.f);
});

test("copy and paste gives new ids and names, keeps internal links", () => {
  const copy = duplicate(g(), ["j", "f"]);
  assert.equal(copy.nodes.length, 2);
  assert.ok(copy.nodes.every((n) => !["j", "f"].includes(n.id)));
  assert.deepEqual(copy.nodes.map((n) => n.data.config?.name), ["joined_2", "paid_2"]);
  assert.equal(copy.edges.length, 1); // j -> f, not a -> j (a wasn't copied)
  assert.equal(copy.edges[0].source, copy.nodes[0].id);
  assert.equal(uniqueName("orders", g().nodes), "orders_2");
});

test("search matches labels, names and step types", () => {
  assert.deepEqual(search(g(), "join").map((n) => n.id), ["j"]);
  assert.deepEqual(search(g(), "paid").map((n) => n.id), ["f"]);
  assert.deepEqual(search(g(), "read data").map((n) => n.id).sort(), ["a", "b"]);
  assert.deepEqual(search(g(), "  "), []);
});
