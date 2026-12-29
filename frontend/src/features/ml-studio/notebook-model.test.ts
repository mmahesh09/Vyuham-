import assert from "node:assert/strict";
import { test } from "node:test";

import { changeType, clearOutputs, duplicate, fileName, move, newCell, remove, toFile, toScript, type Cell } from "./notebook-model.ts";
import { applyMessage, bestForm, foldReturns, plain, readTable, TABLE } from "./outputs.ts";

const cell = (id: string, extra: Partial<Cell> = {}): Cell => ({ ...newCell("code", id), id, ...extra });
const ids = (cells: Cell[]) => cells.map((c) => c.id).join("");
const none = { outputs: [], clearNext: false };

test("moving, copying and removing cells", () => {
  const cells = [cell("a"), cell("b"), cell("c")];
  assert.equal(ids(move(cells, "a", 2)), "bca");
  assert.equal(ids(move(cells, "c", -5)), "cab");
  assert.equal(move(cells, "a", 0), cells);
  const d = duplicate([cell("a", { execution_count: 4, outputs: [{ output_type: "stream", name: "stdout", text: "x" }] })], "a")!;
  assert.equal(d.cells[1].source, "a");
  assert.deepEqual(d.cells[1].outputs, []);
  assert.notEqual(d.cells[1].id, "a");
  assert.equal(remove([cell("a")], "a").length, 1);
  assert.equal(clearOutputs(cells)[0], cells[0]);
});

test("a Markdown cell has no outputs, in the page or in the file", () => {
  const [m] = changeType([cell("a", { execution_count: 1 })], "a", "markdown");
  assert.deepEqual(Object.keys(m).sort(), ["cell_type", "id", "metadata", "source"]);
});

test("the file has Python's details, keeps other metadata and leaves display ids out", () => {
  const f = toFile([cell("a", { outputs: [{ output_type: "display_data", data: {}, metadata: {}, transient: { display_id: "x" } }] })], { title: "T" });
  assert.equal(f.metadata.title, "T");
  assert.ok(f.metadata.kernelspec);
  assert.deepEqual(f.cells[0].outputs, [{ output_type: "display_data", data: {}, metadata: {} }]);
});

test("the script marks cells and comments what isn't Python", () => {
  const s = toScript([cell("a", { source: "%pip install seaborn\nx = 1" }), { id: "m", cell_type: "markdown", source: "# Hi\n\nthere", metadata: {} }]);
  assert.equal(s, "# %%\n# %pip install seaborn\nx = 1\n\n# %% [markdown]\n# # Hi\n#\n# there\n");
  assert.equal(fileName('a/b: "c"', "py"), "a b c.py");
});

test("printed text joins up, and each stream stays apart", () => {
  let s = applyMessage(none, { msg_type: "stream", content: { name: "stdout", text: "a" } });
  s = applyMessage(s, { msg_type: "stream", content: { name: "stdout", text: "b\n" } });
  s = applyMessage(s, { msg_type: "stream", content: { name: "stderr", text: "!" } });
  assert.deepEqual(s.outputs.map((o) => o.output_type === "stream" && o.text), ["ab\n", "!"]);
});

test("a progress bar redraws its line, and colour codes go", () => {
  assert.equal(foldReturns("10%\r50%\r100%\ndone\r\n"), "100%\ndone\n");
  let s = applyMessage(none, { msg_type: "stream", content: { text: "10%\r" } });
  s = applyMessage(s, { msg_type: "stream", content: { text: "90%" } });
  assert.equal(s.outputs[0].output_type === "stream" && s.outputs[0].text, "90%");
  assert.equal(plain("\u001b[0;31mNameError\u001b[0m"), "NameError");
});

test("clearing, waiting to clear, and updating a display", () => {
  const show = (data: object, id?: string) => ({ msg_type: "display_data", content: { data, transient: { display_id: id } } });
  let s = applyMessage(none, show({ "text/plain": "1" }, "d"));
  s = applyMessage(s, { msg_type: "update_display_data", content: { data: { "text/plain": "2" }, transient: { display_id: "d" } } });
  assert.deepEqual(s.outputs.map((o) => "data" in o && o.data), [{ "text/plain": "2" }]);
  s = applyMessage(s, { msg_type: "clear_output", content: { wait: true } });
  assert.equal(s.outputs.length, 1);
  s = applyMessage(s, show({ "text/plain": "3" }));
  assert.equal(s.outputs.length, 1);
  assert.equal(applyMessage(s, { msg_type: "clear_output", content: {} }).outputs.length, 0);
});

test("messages with the wrong shape change nothing", () => {
  for (const m of [{ msg_type: "stream", content: { text: 5 } }, { msg_type: "display_data", content: { data: "x" } }, { msg_type: "nope", content: {} }]) assert.equal(applyMessage(none, m), none);
});

test("a table shows as a table only when it is one", () => {
  const table = { schema: { fields: [{ name: "a" }] }, data: [{ a: 1 }, { a: { deep: 1 } }], shape: [900, 3] };
  assert.deepEqual(readTable(table), { columns: ["a"], rows: [{ a: 1 }, { a: '{"deep":1}' }], total: 900, totalColumns: 3 });
  assert.equal(bestForm({ [TABLE]: table, "text/html": "<table>" }), TABLE);
  assert.equal(bestForm({ [TABLE]: { data: 1 }, "text/html": "<table>" }), "text/html");
  assert.equal(bestForm({ "application/x-unknown": 1 }), null);
});
