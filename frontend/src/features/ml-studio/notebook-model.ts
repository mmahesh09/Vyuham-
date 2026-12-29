/**
 * A notebook as Jupyter stores it (nbformat 4), and what can be done to its cells. Pure functions: every change returns a new
 * list, and an untouched cell stays the same object, so the screen redraws only what changed.
 */

/** A result's forms by type ("text/plain", "image/png", …). Jupyter files may keep text as a list of lines. */
export type Bundle = Record<string, unknown>;
export type Output =
  | { output_type: "stream"; name: "stdout" | "stderr"; text: string | string[] }
  | { output_type: "display_data"; data: Bundle; metadata: Record<string, unknown>; transient?: { display_id?: string } }
  | { output_type: "execute_result"; data: Bundle; metadata: Record<string, unknown>; execution_count: number | null }
  | { output_type: "error"; ename: string; evalue: string; traceback: string[] };
export type CellType = "code" | "markdown" | "raw";
export type Cell = {
  id: string;
  cell_type: CellType;
  source: string;
  metadata: Record<string, unknown>;
  outputs?: Output[];
  execution_count?: number | null;
  attachments?: Record<string, Record<string, string>>;
};
export type NotebookFile = { nbformat: 4; nbformat_minor: number; metadata: Record<string, unknown>; cells: Cell[] };

export const newId = () => crypto.randomUUID().replaceAll("-", "").slice(0, 12);

export const newCell = (cell_type: CellType = "code", source = ""): Cell =>
  cell_type === "code" ? { id: newId(), cell_type, source, metadata: {}, outputs: [], execution_count: null } : { id: newId(), cell_type, source, metadata: {} };

export const insertAt = (cells: Cell[], index: number, cell: Cell): Cell[] => [...cells.slice(0, index), cell, ...cells.slice(index)];

export const patch = (cells: Cell[], id: string, change: Partial<Cell>): Cell[] => cells.map((c) => (c.id === id ? { ...c, ...change } : c));

/** Without the cell. A notebook always keeps one, so removing the last leaves an empty cell. */
export function remove(cells: Cell[], id: string): Cell[] {
  const rest = cells.filter((c) => c.id !== id);
  return rest.length ? rest : [newCell()];
}

export function move(cells: Cell[], id: string, to: number): Cell[] {
  const from = cells.findIndex((c) => c.id === id);
  const target = Math.max(0, Math.min(cells.length - 1, to));
  if (from < 0 || from === target) return cells;
  const next = [...cells];
  next.splice(target, 0, ...next.splice(from, 1));
  return next;
}

/** A copy right below the original, without its results: the copy hasn't run. */
export function duplicate(cells: Cell[], id: string): { cells: Cell[]; copy: string } | null {
  const i = cells.findIndex((c) => c.id === id);
  if (i < 0) return null;
  const copy = { ...newCell(cells[i].cell_type, cells[i].source), metadata: { ...cells[i].metadata } };
  if (cells[i].attachments) copy.attachments = cells[i].attachments;
  return { cells: insertAt(cells, i + 1, copy), copy: copy.id };
}

export const changeType = (cells: Cell[], id: string, type: CellType): Cell[] =>
  cells.map((c) => {
    if (c.id !== id || c.cell_type === type) return c;
    return { ...newCell(type, c.source), id: c.id, metadata: c.metadata };
  });

export const clearOutputs = (cells: Cell[]): Cell[] =>
  cells.map((c) => (c.cell_type === "code" && (c.outputs?.length || c.execution_count) ? { ...c, outputs: [], execution_count: null } : c));

/** The file to save or download. Display ids only mean something while the notebook runs, and Jupyter's format refuses them. */
export function toFile(cells: Cell[], metadata: Record<string, unknown>): NotebookFile {
  return {
    nbformat: 4,
    nbformat_minor: 5,
    metadata: { ...metadata, kernelspec: { name: "python3", display_name: "Python 3", language: "python" }, language_info: { name: "python" } },
    cells: cells.map((c) => {
      if (c.cell_type !== "code") return c;
      return {
        ...c,
        execution_count: c.execution_count ?? null,
        outputs: (c.outputs ?? []).map((o) => {
          if (o.output_type !== "display_data" || !("transient" in o)) return o;
          const { transient: _, ...rest } = o;
          return rest;
        }),
      };
    }),
  };
}

/** The percent format, which VS Code, Spyder and Jupytext read back as cells. Magics are commented so the file is valid Python. */
export function toScript(cells: Cell[]): string {
  const commented = (s: string) => s.split("\n").map((l) => (l ? `# ${l}` : "#")).join("\n");
  const code = (s: string) => s.split("\n").map((l) => (/^\s*[%!]/.test(l) ? `# ${l}` : l)).join("\n");
  return cells.map((c) => (c.cell_type === "code" ? `# %%\n${code(c.source)}` : `# %% [${c.cell_type}]\n${commented(c.source)}`)).join("\n\n") + "\n";
}

export const fileName = (name: string, extension: string) => `${name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100) || "notebook"}.${extension}`;
