import assert from "node:assert/strict";
import { test } from "node:test";

import type { FormField, FormSchema } from "./api.ts";
import { missing, startDraft, toValues } from "./form-values.ts";

const field = (over: Partial<FormField>): FormField => ({ type: "string", title: "t", description: null, default: null, enum: null, minimum: null, maximum: null, multiline: false, ...over });
const schema: FormSchema = {
  properties: { host: field({}), port: field({ type: "integer", default: 5432 }), tls: field({ type: "boolean" }), ca: field({ multiline: true }) },
  required: ["host", "port"],
};

test("defaults fill the form, and saved answers win over them", () => {
  assert.deepEqual(startDraft(schema), { host: "", port: "5432", tls: false, ca: "" });
  assert.equal(startDraft(schema, { port: 6543 }).port, "6543");
});
test("numbers are sent as numbers, and empty answers are left out", () => {
  assert.deepEqual(toValues(schema, { host: " db ", port: "5432", tls: true, ca: "" }), { host: "db", port: 5432, tls: true });
});
test("something that isn't a number goes to the server as typed, so it can say so", () => {
  assert.equal(toValues(schema, { port: "54x" }).port, "54x");
});
test("a pasted certificate keeps its line breaks", () => assert.equal(toValues(schema, { ca: "a\nb\n" }).ca, "a\nb\n"));
test("required answers are asked for, unless the secret is already saved", () => {
  assert.deepEqual(Object.keys(missing(schema, startDraft(schema))), ["host"]);
  assert.deepEqual(missing(schema, startDraft(schema), ["host"]), {});
});
