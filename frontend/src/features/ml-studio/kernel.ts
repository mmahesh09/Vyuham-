/**
 * Runs a notebook's Python. `Kernel` is all the notebook knows, so the later Docker runtime can take the browser's place.
 *
 * The browser kernel is a hidden frame with no origin (public/ml-runtime/kernel.html) that holds a worker with Pyodide. The
 * two talk only by messages, and every one from the frame may have been written by the notebook's code: it can print to
 * its own cell and ask for a dataset by name, nothing else.
 */
import type { OutputMessage } from "./outputs";

export type SessionFile = { name: string; size: number };
export type Reply = { status: "ok" | "error" | "aborted"; execution_count: number | null; ms: number; line: number | null };
export type Completion = { text: string; start: number; end: number; type: string; signature: string };
export type KernelEvents = {
  onOutput: (cell: string, message: OutputMessage) => void;
  /** What it is doing before the cell runs: "Loading pandas". */
  onStatus: (detail: string) => void;
  onFacts: (facts: { memory: number; files: SessionFile[] }) => void;
  /** It stopped for good: a crash, or it couldn't start. */
  onDead: (reason: string) => void;
  /** The file for a dataset the notebook asked for by name. Throws with the message to show in the cell. */
  loadDataset: (name: string) => Promise<ArrayBuffer>;
};
export interface Kernel {
  /** Resolves with Python's version once it can run code. */
  ready: Promise<string>;
  /** Whether a running cell can be stopped without losing its variables. */
  canInterrupt: () => boolean;
  execute: (cell: string, code: string) => Promise<Reply>;
  interrupt: () => void;
  complete: (code: string, position: number) => Promise<Completion[]>;
  writeFile: (name: string, data: ArrayBuffer) => Promise<void>;
  readFile: (name: string) => Promise<Uint8Array<ArrayBuffer>>;
  deleteFile: (name: string) => Promise<void>;
  dispose: () => void;
}

const OUTPUTS = new Set(["stream", "display_data", "update_display_data", "execute_result", "error", "clear_output"]);
type Waiting = { resolve: (v: never) => void; reject: (e: Error) => void };

export function startBrowserKernel(events: KernelEvents): Kernel {
  const frame = document.createElement("iframe");
  frame.src = "/ml-runtime/kernel.html";
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("allow", "cross-origin-isolated");
  frame.title = "Notebook runtime";
  frame.tabIndex = -1;
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;visibility:hidden";

  let interruptible = false;
  let alive = true;
  let calls = 0;
  let running: { cell: string; resolve: (r: Reply) => void; reject: (e: Error) => void } | null = null;
  const waiting = new Map<number, Waiting>();
  let started: { resolve: (v: string) => void; reject: (e: Error) => void };
  const ready = new Promise<string>((resolve, reject) => (started = { resolve, reject }));
  ready.catch(() => {}); // reported through onDead too

  const send = (m: Record<string, unknown>, transfer: Transferable[] = []) => frame.contentWindow?.postMessage(m, "*", transfer);
  const call = <T,>(m: Record<string, unknown>, transfer?: Transferable[]) =>
    new Promise<T>((resolve, reject) => {
      if (!alive) return reject(new Error("Python isn't running."));
      waiting.set(++calls, { resolve: resolve as Waiting["resolve"], reject });
      send({ ...m, id: calls }, transfer);
    });

  const stop = (reason: string) => {
    if (!alive) return;
    alive = false;
    removeEventListener("message", receive);
    frame.remove();
    const gone = new Error(reason);
    started.reject(gone);
    running?.reject(gone);
    running = null;
    waiting.forEach((w) => w.reject(gone));
    waiting.clear();
  };

  const facts = (c: Record<string, unknown>) => {
    const files = Array.isArray(c.files) ? c.files.filter((f): f is SessionFile => typeof f?.name === "string" && typeof f?.size === "number") : [];
    events.onFacts({ memory: Number(c.memory) || 0, files });
  };

  async function boot() {
    try {
      const [worker, python] = await Promise.all(
        ["worker.js", "kernel.py"].map(async (f) => {
          const res = await fetch(`/ml-runtime/${f}`);
          if (!res.ok) throw new Error(`The Python runtime couldn't be loaded (${res.status}).`);
          return res.text();
        }),
      );
      send({ type: "boot", worker, python });
    } catch (e) {
      const reason = e instanceof Error ? e.message : "The Python runtime couldn't be loaded.";
      stop(reason);
      events.onDead(reason);
    }
  }

  function receive(e: MessageEvent) {
    if (e.source !== frame.contentWindow || typeof e.data !== "object" || e.data === null) return;
    const m = e.data as { msg_type?: string; parent?: string; id?: number; content?: Record<string, unknown>; error?: string };
    const c = m.content ?? {};
    if (m.msg_type === "frame") {
      interruptible = c.interrupt === true;
      void boot();
    } else if (m.msg_type === "kernel") {
      if (c.state === "ready") {
        facts(c);
        started.resolve(String(c.python ?? ""));
      } else if (c.state === "failed") {
        const reason = String(c.detail || "Python stopped.");
        stop(reason);
        events.onDead(reason);
      } else events.onStatus(String(c.detail ?? ""));
    } else if (m.msg_type === "status") {
      events.onStatus(String(c.detail ?? "").slice(0, 200));
    } else if (m.msg_type === "answer" && typeof m.id === "number") {
      const w = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error) w?.reject(new Error(m.error));
      else w?.resolve(m.content as never);
    } else if (m.msg_type === "ask" && c.kind === "dataset") {
      const id = m.id;
      events.loadDataset(String(c.arg)).then(
        (buffer) => alive && send({ type: "reply", id, buffer }, [buffer]),
        (err: unknown) => alive && send({ type: "reply", id, error: err instanceof Error ? err.message : "The dataset couldn't be loaded." }),
      );
    } else if (running && m.parent === running.cell) {
      if (m.msg_type === "execute_reply") {
        const { resolve } = running;
        running = null;
        facts(c);
        resolve({
          status: c.status === "ok" || c.status === "aborted" ? c.status : "error",
          execution_count: typeof c.execution_count === "number" ? c.execution_count : null,
          ms: Number(c.ms) || 0,
          line: typeof c.line === "number" ? c.line : null,
        });
      } else if (m.msg_type && OUTPUTS.has(m.msg_type)) events.onOutput(running.cell, { msg_type: m.msg_type, content: c });
    }
  }

  addEventListener("message", receive);
  document.body.append(frame);

  return {
    ready,
    canInterrupt: () => interruptible,
    execute: (cell, code) =>
      new Promise((resolve, reject) => {
        if (!alive) return reject(new Error("Python isn't running."));
        running = { cell, resolve, reject };
        send({ type: "execute", id: cell, code });
      }),
    interrupt: () => send({ type: "interrupt" }),
    complete: async (code, pos) => {
      const items = await call<unknown>({ type: "complete", code, pos });
      return Array.isArray(items) ? (items as Completion[]) : [];
    },
    writeFile: async (name, data) => facts(await call({ type: "write_file", name, buffer: data }, [data])),
    readFile: (name) => call({ type: "read_file", name }),
    deleteFile: async (name) => facts(await call({ type: "delete_file", name })),
    dispose: () => stop("Python was stopped."),
  };
}
