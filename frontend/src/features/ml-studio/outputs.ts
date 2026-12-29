/** A cell's results as its messages arrive, and how each is shown. The messages come from code, so their shape is checked. */
import type { Bundle, Output } from "./notebook-model";

export type OutputMessage = { msg_type: string; content: Record<string, unknown> };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** `outputs` with one message added. `clearNext` carries `clear_output(wait=True)`, which clears when the next result comes. */
export function applyMessage(state: { outputs: Output[]; clearNext: boolean }, { msg_type, content }: OutputMessage): { outputs: Output[]; clearNext: boolean } {
  if (msg_type === "clear_output") return content.wait ? { ...state, clearNext: true } : { outputs: [], clearNext: false };
  const outputs = state.clearNext ? [] : state.outputs;
  const add = (o: Output) => ({ outputs: [...outputs, o], clearNext: false });
  const metadata = isObject(content.metadata) ? content.metadata : {};

  if (msg_type === "stream" && typeof content.text === "string") {
    const name = content.name === "stderr" ? "stderr" : "stdout";
    const last = outputs.at(-1);
    if (last?.output_type === "stream" && last.name === name) {
      return { outputs: [...outputs.slice(0, -1), { ...last, text: foldReturns(text(last.text) + content.text) }], clearNext: false };
    }
    return add({ output_type: "stream", name, text: foldReturns(content.text) });
  }
  if ((msg_type === "display_data" || msg_type === "update_display_data") && isObject(content.data)) {
    const id = isObject(content.transient) && typeof content.transient.display_id === "string" ? content.transient.display_id : undefined;
    if (msg_type === "update_display_data") {
      const data = content.data;
      return { ...state, outputs: state.outputs.map((o) => (o.output_type === "display_data" && id && o.transient?.display_id === id ? { ...o, data, metadata } : o)) };
    }
    return add({ output_type: "display_data", data: content.data, metadata, ...(id ? { transient: { display_id: id } } : {}) });
  }
  if (msg_type === "execute_result" && isObject(content.data)) {
    return add({ output_type: "execute_result", data: content.data, metadata, execution_count: typeof content.execution_count === "number" ? content.execution_count : null });
  }
  if (msg_type === "error") {
    const traceback = Array.isArray(content.traceback) ? content.traceback.filter((l): l is string => typeof l === "string") : [];
    return add({ output_type: "error", ename: String(content.ename ?? "Error"), evalue: String(content.evalue ?? ""), traceback });
  }
  return state;
}

/** Text from a file: a string or a list of lines. */
export const text = (v: unknown): string => (Array.isArray(v) ? v.join("") : typeof v === "string" ? v : v === undefined ? "" : JSON.stringify(v, null, 2));

/** A carriage return starts the line again, which is how progress bars redraw. One at the very end is kept for the next part. */
export const foldReturns = (s: string): string => (s.includes("\r") ? s.replace(/\r\n/g, "\n").replace(/[^\n\r]*\r(?=[^\n\r])/g, "") : s);

/** Without terminal colour codes, which imported notebooks carry in their errors. */
export const plain = (s: string): string => s.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "");

export const TABLE = "application/vnd.dataresource+json";
export const PLOTLY = "application/vnd.plotly.v1+json";
const ORDER = [TABLE, PLOTLY, "image/svg+xml", "image/png", "image/jpeg", "image/gif", "text/html", "text/markdown", "text/latex", "application/json", "text/plain"] as const;
export type Shown = (typeof ORDER)[number];

/** The richest form of a result this page can show. */
export const bestForm = (data: Bundle): Shown | null => ORDER.find((k) => data[k] !== undefined && (k !== TABLE || readTable(data[k]) !== null)) ?? null;

export type Table = { columns: string[]; rows: Record<string, string | number | boolean | null>[]; total: number; totalColumns: number };

/** A DataFrame sent as a "data resource", or null when it isn't one. */
export function readTable(v: unknown): Table | null {
  if (!isObject(v) || !isObject(v.schema) || !Array.isArray(v.schema.fields) || !Array.isArray(v.data)) return null;
  const columns = v.schema.fields.map((f) => (isObject(f) ? String(f.name) : "")).filter(Boolean);
  if (!columns.length) return null;
  const cell = (x: unknown) => (x === undefined || x === null ? null : typeof x === "object" ? JSON.stringify(x) : (x as string | number | boolean));
  const rows = v.data.filter(isObject).map((r) => Object.fromEntries(columns.map((c) => [c, cell(r[c])])));
  const shape = Array.isArray(v.shape) ? v.shape.map(Number) : [];
  return { columns, rows, total: shape[0] || rows.length, totalColumns: shape[1] || columns.length };
}
