import assert from "node:assert/strict";
import { test } from "node:test";

import type { Kernel, KernelEvents, Reply } from "./kernel.ts";
import type { Cell, NotebookFile } from "./notebook-model.ts";
import { createSession } from "./session.ts";

const code = (id: string, source = id): Cell => ({ id, cell_type: "code", source, metadata: {}, outputs: [], execution_count: null });
const tick = () => new Promise((r) => setTimeout(r, 5));
const ok: Reply = { status: "ok", execution_count: 1, ms: 5, line: null };

/** A session on a fake Python that answers when the test says so. */
function open(cells = [code("a"), code("b"), code("c")], options: { canEdit?: boolean; interrupts?: boolean; save?: () => Promise<{ revision: number }> } = {}) {
  const ran: string[] = [];
  const saves: { revision: number; content: NotebookFile; keep_version: boolean }[] = [];
  let events!: KernelEvents;
  let finish: ((r: Reply) => void) | null = null;
  let fail: ((e: Error) => void) | null = null;
  let kernels = 0;
  let interrupted = 0;
  const s = createSession({
    doc: { cells, metadata: { theirs: 1 }, revision: 1 },
    canEdit: options.canEdit ?? true,
    start: (e) => {
      kernels++;
      events = e;
      return {
        ready: Promise.resolve("3.14.2"),
        canInterrupt: () => options.interrupts ?? true,
        execute: (id: string) => (ran.push(id), new Promise((resolve, reject) => ((finish = resolve), (fail = reject)))),
        interrupt: () => void interrupted++,
        dispose: () => fail?.(new Error("Python was stopped.")),
      } as unknown as Kernel;
    },
    loadDataset: async () => new ArrayBuffer(0),
    save: async (body) => (saves.push(body), options.save ? options.save() : { revision: body.revision + 1 }),
    isConflict: (e) => (e as Error).message === "conflict",
    timeout: () => 0,
  });
  return { s, get: s.store.getState, ran, saves, events: () => events, finish: async (r: Reply = ok) => (finish?.(r), await tick()), kernels: () => kernels, interrupts: () => interrupted };
}

test("cells run one at a time, in order, on one Python", async () => {
  const n = open();
  n.s.runAll();
  await tick();
  assert.deepEqual(n.ran, ["a"]);
  assert.equal(n.get().run.b.status, "queued");
  n.events().onOutput("a", { msg_type: "stream", content: { name: "stdout", text: "hi" } });
  await n.finish();
  assert.deepEqual(n.ran, ["a", "b"]);
  assert.equal(n.get().run.a.status, "done");
  assert.equal(n.get().cells[0].outputs?.length, 1);
  await n.finish();
  await n.finish();
  assert.deepEqual(n.ran, ["a", "b", "c"]);
  assert.equal(n.get().kernel.status, "idle");
  assert.equal(n.kernels(), 1);
  n.s.dispose();
});

test("an error leaves the cells after it unrun", async () => {
  const n = open();
  n.s.runAll();
  await tick();
  await n.finish({ ...ok, status: "error", line: 2 });
  assert.deepEqual(n.ran, ["a"]);
  assert.deepEqual(Object.keys(n.get().run), ["a"]);
  assert.equal(n.get().run.a.line, 2);
  n.s.run(["b"]); // and running again works
  await tick();
  assert.deepEqual(n.ran, ["a", "b"]);
  n.s.dispose();
});

test("stopping drops the queue and asks Python to stop; without that ability it says so", async () => {
  const n = open();
  n.s.runAll();
  await tick();
  assert.equal(n.s.interrupt(), true);
  assert.equal(n.interrupts(), 1);
  assert.equal(n.get().kernel.status, "stopping");
  await n.finish({ ...ok, status: "aborted" });
  assert.deepEqual(n.ran, ["a"]);
  assert.equal(n.get().run.a.status, "stopped");
  n.s.dispose();

  const safari = open(undefined, { interrupts: false });
  safari.s.runAll();
  await tick();
  assert.equal(safari.s.interrupt(), false);
  safari.s.dispose();
});

test("restarting ends the running cell and starts a new Python; run all runs from the top", async () => {
  const n = open();
  n.s.run(["b"]);
  await tick();
  void n.s.restart(true);
  await tick();
  await tick();
  assert.equal(n.kernels(), 2);
  assert.deepEqual(n.ran, ["b", "a"]);
  assert.equal(n.get().run.a.status, "running");
  n.s.dispose();
});

test("the same cell isn't queued twice, and Markdown never runs", async () => {
  const n = open([code("a"), { id: "m", cell_type: "markdown", source: "# Hi", metadata: {} }]);
  n.s.run(["a"]);
  n.s.run(["a", "m"]);
  await tick();
  await n.finish();
  assert.deepEqual(n.ran, ["a"]);
  n.s.dispose();
});

test("saving sends the revision it started from and keeps the file's own metadata", async () => {
  const n = open();
  n.s.setSource("a", "1 + 1");
  assert.equal(n.get().save.status, "unsaved");
  await n.s.save();
  assert.equal(n.saves[0].revision, 1);
  assert.equal(n.saves[0].content.metadata.theirs, 1);
  assert.equal(n.saves[0].content.cells[0].source, "1 + 1");
  assert.equal(n.get().revision, 2);
  assert.equal(n.get().save.status, "saved");
  await n.s.save(); // nothing changed
  assert.equal(n.saves.length, 1);
  n.s.dispose();
});

test("typing while a save runs is saved next, from the new revision", async () => {
  const n = open();
  n.s.setSource("a", "one");
  const first = n.s.save();
  n.s.setSource("a", "two");
  await first;
  assert.equal(n.get().save.status, "unsaved");
  await n.s.save();
  assert.deepEqual(n.saves.map((x) => [x.revision, x.content.cells[0].source]), [[1, "one"], [2, "two"]]);
  n.s.dispose();
});

test("a conflict waits for the person; their choice to overwrite saves from the newer revision", async () => {
  let refuse = true;
  const n = open(undefined, { save: async () => { if (refuse) throw new Error("conflict"); return { revision: 8 }; } });
  n.s.setSource("a", "mine");
  await n.s.save();
  assert.equal(n.get().save.status, "conflict");
  n.s.setSource("a", "mine again");
  await n.s.save();
  assert.equal(n.saves.length, 1);
  refuse = false;
  await n.s.overwrite(7);
  assert.equal(n.saves[1].revision, 7);
  assert.equal(n.saves[1].content.cells[0].source, "mine again");
  assert.equal(n.get().save.status, "saved");
  n.s.dispose();
});

test("a failed save keeps the changes and can be retried", async () => {
  let down = true;
  const n = open(undefined, { save: async () => { if (down) throw new Error("offline"); return { revision: 2 }; } });
  n.s.setSource("a", "x");
  await n.s.save();
  assert.deepEqual([n.get().save.status, n.get().save.message], ["failed", "offline"]);
  down = false;
  await n.s.save();
  assert.equal(n.get().save.status, "saved");
  n.s.dispose();
});

test("a deleted cell comes back where it was", () => {
  const n = open();
  n.s.remove("b");
  assert.deepEqual(n.get().cells.map((c) => c.id), ["a", "c"]);
  assert.equal(n.get().selected, "c");
  n.s.undoRemove();
  assert.deepEqual(n.get().cells.map((c) => c.id), ["a", "b", "c"]);
  n.s.dispose();
});

test("someone who may only read changes and runs nothing", async () => {
  const n = open(undefined, { canEdit: false });
  n.s.setSource("a", "x");
  n.s.remove("a");
  n.s.runAll();
  await tick();
  assert.equal(n.get().cells[0].source, "a");
  assert.equal(n.kernels(), 0);
  n.s.dispose();
});
