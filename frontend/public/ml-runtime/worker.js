// The notebook's Python, in a worker inside the isolated frame (kernel.html). The version is pinned: a new one can change
// which packages work, so test before raising it (docs/plans/ml-studio.md).
const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/";
let py, kernel, flag;
let asked = 0;
const asks = new Map();
const files = "/home/pyodide/";

self.vyPost = (json) => postMessage(JSON.parse(json));
// Python asks the page for something it can't reach itself, such as a dataset.
self.vyAsk = (kind, arg) =>
  new Promise((resolve, reject) => {
    asks.set(++asked, { resolve, reject });
    postMessage({ msg_type: "ask", id: asked, content: { kind, arg } });
  });
const state = (s, detail) => postMessage({ msg_type: "kernel", content: { state: s, detail } });
const facts = () => ({
  memory: py._module.HEAP8.length,
  files: py.FS.readdir(files)
    .filter((n) => n[0] !== "." && !py.FS.isDir(py.FS.stat(files + n).mode))
    .map((n) => ({ name: n, size: py.FS.stat(files + n).size })),
});

async function boot(m) {
  state("starting", "Downloading Python");
  const { loadPyodide } = await import(PYODIDE + "pyodide.mjs");
  py = await loadPyodide({ indexURL: PYODIDE });
  state("starting", "Starting Python");
  await py.loadPackage(["ipython", "jedi", "micropip"], { messageCallback() {} });
  if (m.flag) {
    flag = new Uint8Array(m.flag);
    py.setInterruptBuffer(flag);
  }
  py.FS.writeFile("/home/vyuham_kernel.py", m.python);
  py.runPython("import sys; sys.path.insert(0, '/home')");
  kernel = py.pyimport("vyuham_kernel");
  postMessage({ msg_type: "kernel", content: { state: "ready", python: py.runPython("sys.version.split()[0]"), ...facts() } });
}

const handlers = {
  boot,
  async execute(m) {
    if (flag) Atomics.store(flag, 0, 0);
    const reply = JSON.parse(await kernel.execute(m.code, m.id));
    postMessage({ msg_type: "execute_reply", parent: m.id, content: { ...reply, ...facts() } });
  },
  // A cell waiting on `await` isn't running instructions, so the flag alone doesn't reach it.
  interrupt() {
    if (flag) Atomics.store(flag, 0, 0);
    kernel.cancel();
  },
  complete(m) {
    postMessage({ msg_type: "answer", id: m.id, content: JSON.parse(kernel.complete(m.code, m.pos)) });
  },
  reply(m) {
    const a = asks.get(m.id);
    asks.delete(m.id);
    if (!a) return;
    if (m.error) a.reject(new Error(m.error));
    else a.resolve(m.buffer ?? m.value);
  },
  write_file(m) {
    py.FS.writeFile(files + m.name, new Uint8Array(m.buffer));
    postMessage({ msg_type: "answer", id: m.id, content: facts() });
  },
  read_file(m) {
    postMessage({ msg_type: "answer", id: m.id, content: py.FS.readFile(files + m.name) });
  },
  delete_file(m) {
    py.FS.unlink(files + m.name);
    postMessage({ msg_type: "answer", id: m.id, content: facts() });
  },
};

onmessage = async ({ data: m }) => {
  try {
    await handlers[m.type](m);
  } catch (e) {
    const detail = String((e && e.message) || e).slice(-600);
    if (m.type === "boot") state("failed", detail);
    else if (m.type === "execute") {
      // Only the runtime itself can fail here (out of memory, a crash): errors in a cell come back in its reply.
      state("failed", detail);
    } else if (m.id) postMessage({ msg_type: "answer", id: m.id, error: detail });
  }
};
