/**
 * Pure pipeline-graph logic for the canvas: step catalog, connection rules, layout, copy/paste.
 * Mirrors backend/app/pipeline_steps.py (ARITY, OUTPUTS); the backend checks everything again on save and run.
 */
import type { PEdge, PGraph, PNode, StepConfig, StepType } from "@/features/platform/api";

export type StepInfo = { label: string; inputs: [number, number | null]; outputs: string[] };

/** Fallback until GET /pipelines/step-types answers (and the shape it answers with). */
export const CATALOG: Record<StepType, StepInfo> = {
  schedule: { label: "Start", inputs: [0, 0], outputs: ["main"] },
  source: { label: "Read data", inputs: [0, 0], outputs: ["main"] },
  sql: { label: "SQL", inputs: [0, null], outputs: ["main"] },
  dedupe: { label: "Remove duplicates", inputs: [1, 1], outputs: ["main"] },
  validate: { label: "Quality checks", inputs: [1, 1], outputs: ["main"] },
  destination: { label: "Write table", inputs: [1, 1], outputs: [] },
  filter: { label: "Filter", inputs: [1, 1], outputs: ["main"] },
  join: { label: "Join", inputs: [2, 2], outputs: ["main"] },
  union: { label: "Union", inputs: [2, null], outputs: ["main"] },
  aggregate: { label: "Aggregate", inputs: [1, 1], outputs: ["main"] },
  sort: { label: "Sort", inputs: [1, 1], outputs: ["main"] },
  rename: { label: "Rename columns", inputs: [1, 1], outputs: ["main"] },
  cast: { label: "Change types", inputs: [1, 1], outputs: ["main"] },
  calculated: { label: "Calculated columns", inputs: [1, 1], outputs: ["main"] },
  branch: { label: "Branch", inputs: [1, 1], outputs: ["main", "else"] },
};

export const GROUPS: { label: string; types: StepType[] }[] = [
  { label: "Start and read", types: ["schedule", "source"] },
  { label: "Shape rows", types: ["filter", "sort", "dedupe", "branch"] },
  { label: "Combine", types: ["join", "union", "aggregate"] },
  { label: "Columns", types: ["rename", "cast", "calculated"] },
  { label: "Quality and SQL", types: ["validate", "sql"] },
  { label: "Write", types: ["destination"] },
];

export const DESCRIPTIONS: Record<StepType, string> = {
  schedule: "Where the run starts.",
  source: "Reads one dataset.",
  sql: "A SELECT over earlier steps or datasets.",
  dedupe: "Keeps one row per key.",
  validate: "Checks rows; stop, warn or drop on failure.",
  destination: "Writes a managed table.",
  filter: "Keeps rows matching a condition.",
  join: "Combines two inputs on key columns.",
  union: "Stacks inputs, matching columns by name.",
  aggregate: "Groups rows and calculates totals.",
  sort: "Orders rows, optionally keeps the top N.",
  rename: "Renames columns, keeping their order.",
  cast: "Changes column types; counts values that don't convert.",
  calculated: "Adds columns from expressions.",
  branch: "Splits rows into matching and the rest.",
};

export const typeOf = (n: Pick<PNode, "data">): StepType => (n.data.config?.type ?? "sql") as StepType;

/** Defaults for a new step of a type. */
export function defaultConfig(type: StepType): StepConfig {
  switch (type) {
    case "sql": return { type, sql: "" };
    case "dedupe": return { type, keys: [] };
    case "validate": return { type, checks: [], on_fail: "fail" };
    case "destination": return { type, layer: "gold", mode: "replace", target_name: "" };
    case "filter": case "branch": return { type, condition: "" };
    case "join": return { type, how: "inner", on: [{ left: "", right: "" }] };
    case "aggregate": return { type, group_by: [], measures: [{ fn: "sum", column: "", as: "" }] };
    case "sort": return { type, by: [{ column: "", desc: false }] };
    case "rename": return { type, columns: [{ from: "", to: "" }] };
    case "cast": return { type, columns: [{ column: "", type: "number" }], on_error: "null" };
    case "calculated": return { type, columns: [{ name: "", expression: "" }] };
    default: return { type };
  }
}

export const slug = (s: string) => {
  const v = (s.toLowerCase().match(/[a-z0-9]+/g) ?? ["step"]).join("_").slice(0, 40);
  return /^\d/.test(v) ? `s_${v}` : v;
};

/** A step name not used by any other step. */
export function uniqueName(base: string, nodes: PNode[]): string {
  const taken = new Set(nodes.map((n) => n.data.config?.name).filter(Boolean));
  const root = slug(base).slice(0, 36);
  if (!taken.has(root)) return root;
  for (let i = 2; ; i++) if (!taken.has(`${root}_${i}`)) return `${root}_${i}`;
}

export const newId = () => `n${Math.random().toString(36).slice(2, 9)}`;

/** Inputs that carry data (a schedule link isn't data). */
export function dataInputs(graph: PGraph, nodeId: string): PEdge[] {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  return graph.edges.filter((e) => e.target === nodeId && byId.has(e.source) && typeOf(byId.get(e.source)!) !== "schedule");
}

export type ConnectCheck = { ok: true } | { ok: false; reason: string };

/** Whether a new link is allowed: no self-links, duplicates or cycles, and the target has room for another input. */
export function canConnect(graph: PGraph, link: { source: string; target: string; sourceHandle?: string | null }, catalog = CATALOG): ConnectCheck {
  const { source, target } = link;
  const src = graph.nodes.find((n) => n.id === source);
  const dst = graph.nodes.find((n) => n.id === target);
  if (!src || !dst || source === target) return { ok: false, reason: "A step can't feed itself." };
  const handle = link.sourceHandle ?? "main";
  if (graph.edges.some((e) => e.source === source && e.target === target && (e.sourceHandle ?? "main") === handle)) return { ok: false, reason: "These steps are already connected." };
  const srcInfo = catalog[typeOf(src)], dstInfo = catalog[typeOf(dst)];
  if (!srcInfo.outputs.length) return { ok: false, reason: `“${src.data.label}” writes a table; nothing comes after it.` };
  if (typeOf(src) !== "schedule") {
    const max = dstInfo.inputs[1];
    if (max === 0) return { ok: false, reason: `“${dst.data.label}” reads its own data and takes no input.` };
    if (max !== null && dataInputs(graph, target).length >= max) {
      return { ok: false, reason: `“${dst.data.label}” takes ${max === 1 ? "one input" : `${max} inputs`}.` };
    }
  }
  const seen = new Set<string>();
  const reaches = (id: string): boolean => {
    if (id === source) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return graph.edges.filter((e) => e.source === id).some((e) => reaches(e.target));
  };
  if (reaches(target)) return { ok: false, reason: "That link would make a loop." };
  return { ok: true };
}

/** Problems visible on the canvas without asking the server: missing inputs, too many inputs. */
export function inputProblems(graph: PGraph, catalog = CATALOG): Record<string, string> {
  const out: Record<string, string> = {};
  for (const n of graph.nodes) {
    const [min, max] = catalog[typeOf(n)]?.inputs ?? [0, null];
    const count = dataInputs(graph, n.id).length;
    if (count < min) out[n.id] = min === 1 ? "Connect an input." : `Needs ${min} inputs (has ${count}).`;
    else if (max !== null && count > max) out[n.id] = `Takes at most ${max} input${max === 1 ? "" : "s"}.`;
  }
  return out;
}

/** Left-to-right by dependency depth, like the backend's layout(). */
export function autoLayout(graph: PGraph): PGraph {
  const indeg = new Map(graph.nodes.map((n) => [n.id, 0]));
  graph.edges.forEach((e) => indeg.has(e.target) && indeg.set(e.target, (indeg.get(e.target) ?? 0) + 1));
  const depth = new Map<string, number>();
  const queue = graph.nodes.filter((n) => !indeg.get(n.id)).map((n) => n.id);
  queue.forEach((id) => depth.set(id, 0));
  const left = new Map(indeg);
  while (queue.length) {
    const id = queue.shift()!;
    for (const e of graph.edges.filter((x) => x.source === id)) {
      depth.set(e.target, Math.max(depth.get(e.target) ?? 0, (depth.get(id) ?? 0) + 1));
      left.set(e.target, (left.get(e.target) ?? 1) - 1);
      if (left.get(e.target) === 0) queue.push(e.target);
    }
  }
  const rows = new Map<number, number>();
  return {
    ...graph,
    nodes: graph.nodes.map((n) => {
      const d = depth.get(n.id) ?? 0;
      const r = rows.get(d) ?? 0;
      rows.set(d, r + 1);
      return { ...n, position: { x: 40 + d * 280, y: 40 + r * 150 } };
    }),
  };
}

/** Copy selected steps (and the links between them) with fresh ids and names, offset so they don't sit on top. */
export function duplicate(graph: PGraph, ids: string[], offset = 40): { nodes: PNode[]; edges: PEdge[] } {
  const pick = new Set(ids);
  const map = new Map<string, string>();
  const named: PNode[] = [...graph.nodes];
  const nodes = graph.nodes.filter((n) => pick.has(n.id)).map((n) => {
    const id = newId();
    map.set(n.id, id);
    const config = { ...(n.data.config ?? {}) };
    if (config.name) config.name = uniqueName(config.name, named);
    if (config.type === "destination") delete config.dataset_id; // a copy writes its own table
    const copy: PNode = { ...n, id, position: { x: n.position.x + offset, y: n.position.y + offset }, data: { ...n.data, config } };
    named.push(copy);
    return copy;
  });
  const edges = graph.edges
    .filter((e) => pick.has(e.source) && pick.has(e.target))
    .map((e) => ({ ...e, id: `e-${map.get(e.source)}-${map.get(e.target)}-${e.sourceHandle ?? "main"}`, source: map.get(e.source)!, target: map.get(e.target)! }));
  return { nodes, edges };
}

/** Nodes whose label, step name or type matches a search. */
export function search(graph: PGraph, q: string): PNode[] {
  const t = q.trim().toLowerCase();
  if (!t) return [];
  return graph.nodes.filter((n) => [n.data.label, n.data.config?.name, CATALOG[typeOf(n)]?.label].some((v) => v?.toLowerCase().includes(t)));
}
