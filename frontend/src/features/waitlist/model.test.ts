import assert from "node:assert/strict";
import { test } from "node:test";

import { emailProblem, problemOf, sourceOf } from "./model.ts";

test("an address needs a name, an @ and a domain", () => {
  assert.equal(emailProblem(" asha@example.com "), null);
  assert.match(emailProblem("  ")!, /Enter your email/);
  for (const bad of ["asha", "asha@example", "a b@example.com", `${"a".repeat(250)}@example.com`]) assert.match(emailProblem(bad)!, /typos/, bad);
});

test("only our own links count as a source", () => {
  assert.equal(sourceOf("?from=footer"), "footer");
  assert.equal(sourceOf("?from=homepage&x=1"), "homepage");
  for (const other of ["", "?from=", "?from=<script>"]) assert.equal(sourceOf(other), "direct");
});

test("a refusal is explained in words", async () => {
  const say = (status: number, body: unknown) => problemOf(new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
  assert.equal(await say(422, { detail: "That email address can't receive mail." }), "That email address can't receive mail.");
  assert.match(await say(422, { detail: [{ msg: "bad" }] }), /Check what you entered/);
  assert.match(await say(429, { detail: "Too Many Requests" }), /Wait an hour/);
  assert.match(await say(500, { detail: "Traceback" }), /on our side/);
  assert.match(await say(502, "<html>"), /on our side/);
});
