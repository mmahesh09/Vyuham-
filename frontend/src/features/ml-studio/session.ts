/**
 * One open notebook: its cells, the Python running them, the queue of cells to run, and saving. A plain store with no React, so
 * the rules (what an error does to the queue, who wins a conflict) are tested on their own in session.test.ts.
 */
import { createStore, type StoreApi } from "zustand/vanilla";

import type { Completion, Kernel, KernelEvents, Reply, SessionFile } from "./kernel";
import { changeType, clearOutputs, duplicate, insertAt, move, newCell, patch, remove, toFile, type Cell, type CellType, type NotebookFile } from "./notebook-model.ts";
import { applyMessage } from "./outputs.ts";

export type RunState = { status: "queued" | "running" | "done" | "failed" | "stopped"; ms?: number; /** 1-based line an error came from. */ line?: number | null; startedAt?: number };
export type KernelState = {
  status: "off" | "starting" | "idle" | "busy" | "stopping" | "dead";
  detail: string;
  python: string;
  memory: number;
  files: SessionFile[];
};
export type SaveState = { status: "saved" | "unsaved" | "saving" | "failed" | "conflict"; message?: string; at?: number };

export type State = {
  cells: Cell[];
  run: Record<string, RunState>;
  selected: string;
  /** The cell being typed in; a selected cell that isn't edited takes the single-key shortcuts. */
  editing: string | null;
  kernel: KernelState;
  save: SaveState;
  revision: number;
  deleted: { cell: Cell; index: number }[];
};
export type Deps = {
  doc: { cells: Cell[]; metadata: Record<string, unknown>; revision: number };
  canEdit: boolean;
  start: (events: KernelEvents) => Kernel;
  loadDataset: KernelEvents["loadDataset"];
  save: (body: { revision: number; content: NotebookFile; keep_version: boolean }) => Promise<{ revision: number }>;
  /** Whether a failed save means someone else saved first. */
  isConflict: (e: unknown) => boolean;
  /** Minutes a cell may run; 0 for no limit. */
  timeout: () => number;
  now?: () => number;
};

const OFF: KernelState = { status: "off", detail: "", python: "", memory: 0, files: [] };
const SAVE_AFTER = 2_000;
const IDLE_AFTER = 30 * 60_000;
const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

export type Session = ReturnType<typeof createSession>;

export function createSession(deps: Deps) {
  const now = deps.now ?? Date.now;
  let metadata = deps.doc.metadata;
  const store: StoreApi<State> = createStore<State>(() => ({
    cells: deps.doc.cells,
    run: {},
    selected: deps.doc.cells[0]?.id ?? "",
    editing: null,
    kernel: OFF,
    save: { status: "saved" },
    revision: deps.doc.revision,
    deleted: [],
  }));
  const { getState: get, setState: set } = store;
  const setKernel = (k: Partial<KernelState>) => set((s) => ({ kernel: { ...s.kernel, ...k } }));
  const setRun = (id: string, r: RunState) => set((s) => ({ run: { ...s.run, [id]: r } }));
  const cellOf = (id: string) => get().cells.find((c) => c.id === id);

  // ---------- saving ----------

  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let changes = 0; // goes up with every change, so a save knows whether more came while it ran
  let saving: Promise<void> | null = null;

  function touch() {
    if (!deps.canEdit) return;
    changes++;
    const { status } = get().save;
    if (status === "conflict") return; // waits for the person's choice
    if (status !== "saving") set({ save: { status: "unsaved" } });
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => void save(), SAVE_AFTER);
  }

  async function save(keepVersion = false): Promise<void> {
    clearTimeout(saveTimer);
    if (saving) {
      await saving;
      return get().save.status === "unsaved" || keepVersion ? save(keepVersion) : undefined;
    }
    if (!deps.canEdit || get().save.status === "conflict" || (get().save.status === "saved" && !keepVersion)) return;
    const at = changes;
    set({ save: { status: "saving" } });
    saving = (async () => {
      try {
        const { revision } = await deps.save({ revision: get().revision, content: toFile(get().cells, metadata), keep_version: keepVersion });
        const more = changes !== at;
        set({ revision, save: more ? { status: "unsaved" } : { status: "saved", at: now() } });
        if (more) saveTimer = setTimeout(() => void save(), SAVE_AFTER);
      } catch (e) {
        set({ save: { status: deps.isConflict(e) ? "conflict" : "failed", message: messageOf(e) } });
      } finally {
        saving = null;
      }
    })();
    return saving;
  }

  /** Every change to the cells goes through here. */
  function edit(change: (s: State) => Partial<State> | null) {
    if (!deps.canEdit) return;
    const next = change(get());
    if (!next) return;
    set(next);
    touch();
  }

  // ---------- running ----------

  let kernel: Kernel | null = null;
  let queue: string[] = [];
  let pumping = false;
  let clearNext = false;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;

  const stillIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => stopKernel("Python stopped after 30 minutes without use. Its variables are gone; your code and results are kept."), IDLE_AFTER);
  };

  function dropQueue() {
    const waiting = queue;
    queue = [];
    set((s) => ({ run: Object.fromEntries(Object.entries(s.run).filter(([id, r]) => !(r.status === "queued" && waiting.includes(id)))) }));
  }

  function connect(): Kernel {
    if (kernel) return kernel;
    setKernel({ ...OFF, status: "starting", detail: "Starting" });
    const mine: Kernel = deps.start({
      onOutput: (cell, message) => {
        const c = cellOf(cell);
        if (!c || c.cell_type !== "code") return;
        const next = applyMessage({ outputs: c.outputs ?? [], clearNext }, message);
        clearNext = next.clearNext;
        set((s) => ({ cells: patch(s.cells, cell, { outputs: next.outputs }) }));
      },
      onStatus: (detail) => setKernel({ detail }),
      onFacts: (f) => setKernel(f),
      onDead: (reason) => {
        if (kernel === mine) kernel = null;
        clearTimeout(idleTimer);
        setKernel({ status: "dead", detail: reason });
      },
      loadDataset: deps.loadDataset,
    });
    kernel = mine;
    mine.ready.then(
      (python) => {
        if (kernel !== mine) return;
        setKernel({ python, detail: "", ...(get().kernel.status === "starting" ? { status: "idle" as const } : {}) });
        stillIdle();
      },
      () => {},
    );
    return mine;
  }

  async function pump() {
    if (pumping) return;
    pumping = true;
    try {
      while (queue.length) {
        const k = connect();
        try {
          await k.ready;
        } catch {
          dropQueue(); // onDead has said why
          return;
        }
        // Stopped, or everything still waiting was cancelled, while Python started.
        const id = queue.shift();
        const cell = id && cellOf(id);
        if (!id || !cell || cell.cell_type !== "code") continue;
        clearTimeout(idleTimer);
        clearNext = false;
        set((s) => ({ cells: patch(s.cells, id, { outputs: [], execution_count: null }) }));
        setRun(id, { status: "running", startedAt: now() });
        setKernel({ status: "busy", detail: "" });

        const minutes = deps.timeout();
        let timedOut = false;
        let force: ReturnType<typeof setTimeout> | undefined;
        const limit = minutes
          ? setTimeout(() => {
              timedOut = true;
              if (k.canInterrupt()) k.interrupt();
              force = setTimeout(() => stopKernel(`Python was stopped: the cell ran longer than ${minutes} minutes and didn't respond.`), k.canInterrupt() ? 10_000 : 0);
            }, minutes * 60_000)
          : undefined;

        let reply: Reply;
        try {
          reply = await k.execute(id, cell.source);
        } catch (e) {
          setRun(id, { status: "stopped" });
          const note = { msg_type: "error", content: { ename: "Python stopped", evalue: messageOf(e), traceback: [] } };
          set((s) => ({ cells: s.cells.map((c) => (c.id === id ? { ...c, outputs: applyMessage({ outputs: c.outputs ?? [], clearNext: false }, note).outputs } : c)) }));
          touch();
          dropQueue();
          return;
        } finally {
          clearTimeout(limit);
          clearTimeout(force);
        }
        if (timedOut) {
          const note = { msg_type: "stream", content: { name: "stderr", text: `The cell was stopped after ${minutes} minutes, the limit set in the toolbar.\n` } };
          set((s) => ({ cells: s.cells.map((c) => (c.id === id ? { ...c, outputs: applyMessage({ outputs: c.outputs ?? [], clearNext: false }, note).outputs } : c)) }));
        }
        set((s) => ({ cells: patch(s.cells, id, { execution_count: reply.execution_count }) }));
        setRun(id, { status: reply.status === "ok" ? "done" : reply.status === "aborted" ? "stopped" : "failed", ms: reply.ms, line: reply.line });
        touch();
        // As in Jupyter: after an error or a stop, the cells still waiting don't run.
        if (reply.status !== "ok") dropQueue();
        if (kernel === k) setKernel({ status: "idle", detail: "" });
        stillIdle();
      }
    } finally {
      pumping = false;
    }
  }

  function run(ids: string[]) {
    if (!deps.canEdit) return;
    const add = ids.filter((id) => cellOf(id)?.cell_type === "code" && !queue.includes(id) && get().run[id]?.status !== "running");
    if (!add.length) return;
    queue.push(...add);
    set((s) => ({ run: { ...s.run, ...Object.fromEntries(add.map((id) => [id, { status: "queued" as const }])) } }));
    void pump();
  }

  /** Stop the running cell and drop the ones waiting. Returns false when only a restart can stop it (its variables would go). */
  function interrupt(): boolean {
    dropQueue();
    if (!kernel || get().kernel.status !== "busy") return true;
    if (!kernel.canInterrupt()) return false;
    kernel.interrupt();
    setKernel({ status: "stopping" });
    return true;
  }

  function stopKernel(reason = "") {
    const k = kernel;
    kernel = null;
    clearTimeout(idleTimer);
    dropQueue();
    setKernel({ ...OFF, detail: reason });
    k?.dispose();
  }

  async function restart(thenRunAll = false) {
    stopKernel();
    set({ run: {} });
    connect();
    await Promise.resolve(); // lets a stopped cell's run finish letting go of the queue
    if (thenRunAll) setTimeout(() => run(get().cells.map((c) => c.id)), 0);
  }

  // ---------- cells ----------

  const indexOf = (id: string) => get().cells.findIndex((c) => c.id === id);
  const select = (id: string, editing = false) => set({ selected: id, editing: editing ? id : null });

  function add(index: number, type: CellType = "code", source = "") {
    const cell = newCell(type, source);
    edit((s) => ({ cells: insertAt(s.cells, index, cell), selected: cell.id, editing: cell.id }));
    return cell.id;
  }

  return {
    store,
    select,
    selectBy(step: number) {
      const { cells, selected } = get();
      const next = cells[Math.max(0, Math.min(cells.length - 1, indexOf(selected) + step))];
      if (next) select(next.id);
    },
    setSource: (id: string, source: string) => edit((s) => (cellOf(id)?.source === source ? null : { cells: patch(s.cells, id, { source }) })),
    addAt: add,
    addNear: (id: string, where: "above" | "below", type?: CellType, source?: string) => add(indexOf(id) + (where === "below" ? 1 : 0), type, source),
    changeType: (id: string, type: CellType) =>
      edit((s) => {
        const { [id]: _, ...run } = s.run;
        return { cells: changeType(s.cells, id, type), run };
      }),
    duplicate: (id: string) =>
      edit((s) => {
        const d = duplicate(s.cells, id);
        return d && { cells: d.cells, selected: d.copy, editing: null };
      }),
    move: (id: string, to: number) => edit((s) => ({ cells: move(s.cells, id, to) })),
    moveBy: (id: string, step: number) => edit((s) => ({ cells: move(s.cells, id, indexOf(id) + step) })),
    remove: (id: string) =>
      edit((s) => {
        const index = indexOf(id);
        // A running cell stays until it ends, or its results would have nowhere to go.
        if (index < 0 || s.run[id]?.status === "running") return null;
        queue = queue.filter((q) => q !== id);
        const cells = remove(s.cells, id);
        return { cells, deleted: [...s.deleted.slice(-19), { cell: s.cells[index], index }], selected: cells[Math.min(index, cells.length - 1)].id, editing: null };
      }),
    undoRemove: () =>
      edit((s) => {
        const last = s.deleted.at(-1);
        return last ? { cells: insertAt(s.cells, Math.min(last.index, s.cells.length), last.cell), deleted: s.deleted.slice(0, -1), selected: last.cell.id, editing: null } : null;
      }),
    clearOutputs: () => edit((s) => ({ cells: clearOutputs(s.cells), run: Object.fromEntries(Object.entries(s.run).filter(([, r]) => r.status === "running" || r.status === "queued")) })),

    run,
    runAll: () => run(get().cells.map((c) => c.id)),
    runFrom: (id: string) => run(get().cells.slice(indexOf(id)).map((c) => c.id)),
    runAbove: (id: string) => run(get().cells.slice(0, indexOf(id)).map((c) => c.id)),
    /** Run a cell and go to the next, adding one at the end. */
    runAndAdvance(id: string) {
      run([id]);
      const next = get().cells[indexOf(id) + 1];
      if (next) select(next.id);
      else add(get().cells.length);
    },
    interrupt,
    restart,
    connect: () => void connect(),
    stopKernel,
    complete: async (code: string, position: number): Promise<Completion[]> =>
      kernel && get().kernel.status === "idle" ? kernel.complete(code, position).catch(() => []) : [],
    files: {
      write: (name: string, data: ArrayBuffer) => connect().ready.then(() => kernel!.writeFile(name, data)),
      read: (name: string) => (kernel ? kernel.readFile(name) : Promise.reject(new Error("Python isn't running."))),
      remove: (name: string) => (kernel ? kernel.deleteFile(name) : Promise.reject(new Error("Python isn't running."))),
    },

    save,
    file: () => toFile(get().cells, metadata),
    /** Replace everything with a copy from the server (someone else's save, or a restored version). */
    load(doc: { cells: Cell[]; metadata: Record<string, unknown>; revision: number }) {
      clearTimeout(saveTimer);
      dropQueue();
      metadata = doc.metadata;
      set({ cells: doc.cells, revision: doc.revision, run: {}, deleted: [], selected: doc.cells[0]?.id ?? "", editing: null, save: { status: "saved", at: now() } });
    },
    /** Save over someone else's version, which stays in the version history. */
    overwrite(revision: number) {
      set({ revision, save: { status: "unsaved" } });
      return save(true);
    },
    dispose() {
      if (get().save.status === "unsaved") void save();
      clearTimeout(saveTimer);
      stopKernel();
    },
  };
}
