import type { FormSchema, Value } from "./api";

/** What the form holds while someone types: numbers stay text until they are sent. */
export type Draft = Record<string, string | boolean>;

export function startDraft(schema: FormSchema, saved: Record<string, Value> = {}): Draft {
  return Object.fromEntries(
    Object.entries(schema.properties).map(([name, f]) => {
      const v = saved[name] ?? f.default;
      return [name, f.type === "boolean" ? v === true : v === null || v === undefined ? "" : String(v)];
    }),
  );
}

/** The values to send: empty answers are left out, so the server's own "required" message is the one people see. */
export function toValues(schema: FormSchema, draft: Draft): Record<string, Value> {
  const out: Record<string, Value> = {};
  for (const [name, f] of Object.entries(schema.properties)) {
    const v = draft[name];
    if (typeof v === "boolean") out[name] = v;
    else if (v?.trim()) out[name] = f.type === "integer" && /^-?\d+$/.test(v.trim()) ? Number(v) : f.multiline ? v : v.trim();
  }
  return out;
}

/** Required questions without an answer, by field name. `keep` names secrets that are already saved. */
export function missing(schema: FormSchema, draft: Draft, keep: string[] = []): Record<string, string> {
  return Object.fromEntries(schema.required.filter((n) => !keep.includes(n) && typeof draft[n] !== "boolean" && !String(draft[n] ?? "").trim()).map((n) => [n, "Fill this in."]));
}
