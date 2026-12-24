"use client";

import { Eye, Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import type { Dataset } from "@/features/datasets/api";
import { formatMs, type Aggregate, type CastType, type Check, type ColumnPair, type PNode, type Preview, type StepConfig, type StepType } from "@/features/platform/api";
import { ErrorLine, RowsTable, SectionTitle } from "@/features/platform/ui";

import { CATALOG, DESCRIPTIONS, typeOf } from "./graph";

type Props = {
  node: PNode;
  datasets: Dataset[];
  /** Names other steps use for this step's inputs, in order. */
  upstream: { id: string; name: string; label: string }[];
  /** Column names of the step's (first) input, from a preview of it; empty while unknown. */
  columns: string[];
  /** Column names of each input (joins need both sides). */
  inputColumns: Record<string, string[]>;
  problem?: string;
  onChange: (p: Partial<StepConfig>) => void;
  onRename: (label: string) => void;
  onPreview: () => void;
  preview: { data?: Preview & { else_row_count?: number }; error?: string; loading: boolean } | null;
};

const field = "flex flex-col gap-1 text-[12px] text-faint";
const AGG_LABEL: Record<Aggregate, string> = { sum: "Sum", avg: "Average", min: "Min", max: "Max", count: "Count rows", count_distinct: "Count distinct", median: "Median" };
const CAST_LABEL: Record<CastType, string> = { number: "Number", integer: "Whole number", text: "Text", date: "Date", timestamp: "Date and time", boolean: "Yes / no" };

function Columns({ id, columns }: { id: string; columns: string[] }) {
  return <datalist id={id}>{columns.map((c) => <option key={c} value={c} />)}</datalist>;
}

function Rows<T>({ items, onChange, blank, render, addLabel }: {
  items: T[]; onChange: (v: T[]) => void; blank: T; addLabel: string;
  render: (item: T, set: (patch: Partial<T>) => void) => React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      {items.map((it, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2">
          {render(it, (patch) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x))))}
          <Button variant="ghost" size="icon-sm" aria-label="Remove" onClick={() => onChange(items.filter((_, j) => j !== i))}><Trash2 /></Button>
        </div>
      ))}
      <div><Button variant="outline" size="sm" onClick={() => onChange([...items, blank])}><Plus /> {addLabel}</Button></div>
    </div>
  );
}

export function StepInspector({ node, datasets, upstream, columns, inputColumns, problem, onChange, onRename, onPreview, preview }: Props) {
  const c = node.data.config ?? {};
  const type = typeOf(node);
  const cols = useId();
  const pairs = (c.columns as ColumnPair[] | undefined) ?? [];
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-5" aria-label={`Configure ${node.data.label}`}>
      <Columns id={cols} columns={columns} />
      <SectionTitle action={type !== "schedule" && (
        <Button variant="outline" size="sm" onClick={onPreview} disabled={preview?.loading}>
          {preview?.loading ? <Loader2 className="animate-spin" /> : <Eye />} Preview output
        </Button>
      )}>
        {CATALOG[type]?.label ?? type}
      </SectionTitle>
      <p className="-mt-2 text-[12px] text-faint">{DESCRIPTIONS[type]}</p>
      {node.data.explanation && <p className="flex gap-2 text-[13px] text-muted"><Sparkles className="mt-0.5 size-3.5 shrink-0 text-highlight" />{node.data.explanation}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={field}>
          Label on the canvas
          <Input value={node.data.label} onChange={(e) => onRename(e.target.value.slice(0, 60))} maxLength={60} />
        </label>
        {type !== "schedule" && type !== "destination" && (
          <label className={field}>
            Name used in SQL
            <Input value={c.name ?? ""} onChange={(e) => onChange({ name: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 40) })} className="font-mono" />
          </label>
        )}
      </div>
      {upstream.length > 0 && type !== "source" && (
        <p className="text-[12px] text-faint">Reads: {upstream.map((u) => <code key={u.id} className="mr-1 rounded bg-surface-2 px-1 text-text">{u.name}</code>)}</p>
      )}

      {type === "schedule" && <p className="text-[13px] text-muted">The run starts here. Set how often it runs at the top of the page.</p>}
      {type === "source" && (
        <label className={field}>
          Dataset
          <NativeSelect value={c.dataset_id ?? ""} onChange={(e) => onChange({ dataset_id: e.target.value })}>
            <option value="">Choose a dataset</option>
            {datasets.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.row_count.toLocaleString()} rows)</option>)}
          </NativeSelect>
        </label>
      )}
      {type === "sql" && (
        <label className={field}>
          SQL (one SELECT; read earlier steps by their names, or dataset tables)
          <Textarea value={c.sql ?? ""} onChange={(e) => onChange({ sql: e.target.value })} rows={7} className="font-mono text-[13px]" spellCheck={false}
            placeholder={upstream[0] ? `SELECT * FROM ${upstream[0].name}` : "SELECT ..."} />
        </label>
      )}
      {type === "dedupe" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={field}>
            Duplicate when these columns match (comma separated)
            <KeysInput keys={c.keys ?? []} onChange={(keys) => onChange({ keys })} list={cols} />
          </label>
          <label className={field}>
            Keep the latest by (optional)
            <Input value={c.order_by ?? ""} onChange={(e) => onChange({ order_by: e.target.value || undefined })} list={cols} />
          </label>
        </div>
      )}
      {(type === "filter" || type === "branch") && (
        <label className={field}>
          {type === "filter" ? "Keep rows where" : "Rows where this holds go out of “match”; the rest go out of “else”"}
          <Input value={c.condition ?? ""} onChange={(e) => onChange({ condition: e.target.value })} placeholder="status = 'paid' AND amount > 100" className="font-mono" />
          <span>A SQL condition over the input&apos;s columns. Rows where it is unknown (NULL) {type === "filter" ? "are dropped" : "go to “else”"}.</span>
        </label>
      )}
      {type === "join" && (
        <div className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={field}>
              Join type
              <NativeSelect value={c.how ?? "inner"} onChange={(e) => onChange({ how: e.target.value as StepConfig["how"] })}>
                <option value="inner">Inner: only rows in both</option>
                <option value="left">Left: every left row</option>
                <option value="right">Right: every right row</option>
                <option value="full">Full: every row from both</option>
              </NativeSelect>
            </label>
            <label className={field}>
              Left input
              <NativeSelect value={c.left ?? upstream[0]?.id ?? ""} onChange={(e) => onChange({ left: e.target.value })} disabled={upstream.length < 2}>
                {upstream.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
              </NativeSelect>
            </label>
          </div>
          {upstream.length < 2 && <p className="text-[12px] text-accent">Connect two inputs to join.</p>}
          {(() => {
            const leftId = c.left ?? upstream[0]?.id;
            const rightId = upstream.find((u) => u.id !== leftId)?.id;
            const lc = `${cols}-left`, rc = `${cols}-right`;
            return (
              <>
                <Columns id={lc} columns={inputColumns[leftId ?? ""] ?? []} />
                <Columns id={rc} columns={inputColumns[rightId ?? ""] ?? []} />
                <Rows items={c.on ?? []} onChange={(on) => onChange({ on })} blank={{ left: "", right: "" }} addLabel="Add key pair" render={(p, set) => (
                  <>
                    <Input value={p.left} onChange={(e) => set({ left: e.target.value })} placeholder="left column" list={lc} className="w-44" aria-label="Left column" />
                    <span className="text-faint">=</span>
                    <Input value={p.right} onChange={(e) => set({ right: e.target.value })} placeholder="right column" list={rc} className="w-44" aria-label="Right column" />
                  </>
                )} />
              </>
            );
          })()}
          <p className="text-[12px] text-faint">Keys with the same name on both sides appear once; other repeated names get a _1 suffix.</p>
        </div>
      )}
      {type === "union" && (
        <label className="flex items-center gap-2 text-[13px] text-muted">
          <input type="checkbox" checked={!!c.distinct} onChange={(e) => onChange({ distinct: e.target.checked })} className="size-4 accent-[var(--primary)]" />
          Remove rows that are exact duplicates across inputs
        </label>
      )}
      {type === "aggregate" && (
        <div className="flex flex-col gap-3">
          <label className={field}>
            Group by (comma separated; empty = one row for everything)
            <KeysInput keys={c.group_by ?? []} onChange={(group_by) => onChange({ group_by })} list={cols} />
          </label>
          <Rows items={c.measures ?? []} onChange={(measures) => onChange({ measures })} blank={{ fn: "sum", column: "", as: "" }} addLabel="Add a calculation" render={(m, set) => (
            <>
              <NativeSelect value={m.fn} onChange={(e) => set({ fn: e.target.value as Aggregate })} aria-label="Calculation">
                {(Object.keys(AGG_LABEL) as Aggregate[]).map((f) => <option key={f} value={f}>{AGG_LABEL[f]}</option>)}
              </NativeSelect>
              {m.fn !== "count" && <Input value={m.column ?? ""} onChange={(e) => set({ column: e.target.value })} placeholder="column" list={cols} className="w-40" aria-label="Column" />}
              <Input value={m.as ?? ""} onChange={(e) => set({ as: e.target.value })} placeholder="result name" className="w-40" aria-label="Result name" />
            </>
          )} />
        </div>
      )}
      {type === "sort" && (
        <div className="flex flex-col gap-3">
          <Rows items={c.by ?? []} onChange={(by) => onChange({ by })} blank={{ column: "", desc: false }} addLabel="Add a sort column" render={(s, set) => (
            <>
              <Input value={s.column} onChange={(e) => set({ column: e.target.value })} placeholder="column" list={cols} className="w-48" aria-label="Sort column" />
              <NativeSelect value={s.desc ? "desc" : "asc"} onChange={(e) => set({ desc: e.target.value === "desc" })} aria-label="Direction">
                <option value="asc">Smallest first</option><option value="desc">Largest first</option>
              </NativeSelect>
            </>
          )} />
          <label className={`${field} max-w-xs`}>
            Keep only the first rows (optional)
            <Input type="number" min={1} max={1000000} value={c.limit ?? ""} onChange={(e) => onChange({ limit: e.target.value ? Number(e.target.value) : null })} />
          </label>
        </div>
      )}
      {type === "rename" && (
        <Rows items={pairs} onChange={(v) => onChange({ columns: v })} blank={{ from: "", to: "" }} addLabel="Rename another column" render={(p, set) => (
          <>
            <Input value={p.from ?? ""} onChange={(e) => set({ from: e.target.value })} placeholder="column" list={cols} className="w-44" aria-label="Column" />
            <span className="text-faint">→</span>
            <Input value={p.to ?? ""} onChange={(e) => set({ to: e.target.value })} placeholder="new name" className="w-44" aria-label="New name" />
          </>
        )} />
      )}
      {type === "cast" && (
        <div className="flex flex-col gap-3">
          <Rows items={pairs} onChange={(v) => onChange({ columns: v })} blank={{ column: "", type: "number" }} addLabel="Change another column" render={(p, set) => (
            <>
              <Input value={p.column ?? ""} onChange={(e) => set({ column: e.target.value })} placeholder="column" list={cols} className="w-44" aria-label="Column" />
              <NativeSelect value={p.type ?? "number"} onChange={(e) => set({ type: e.target.value as CastType })} aria-label="New type">
                {(Object.keys(CAST_LABEL) as CastType[]).map((t) => <option key={t} value={t}>{CAST_LABEL[t]}</option>)}
              </NativeSelect>
            </>
          )} />
          <label className={`${field} max-w-xs`}>
            Values that don&apos;t convert
            <NativeSelect value={c.on_error ?? "null"} onChange={(e) => onChange({ on_error: e.target.value as StepConfig["on_error"] })}>
              <option value="null">Keep the row, leave the value empty</option>
              <option value="drop">Drop the row</option>
              <option value="fail">Stop the run</option>
            </NativeSelect>
          </label>
        </div>
      )}
      {type === "calculated" && (
        <Rows items={pairs} onChange={(v) => onChange({ columns: v })} blank={{ name: "", expression: "" }} addLabel="Add a column" render={(p, set) => (
          <>
            <Input value={p.name ?? ""} onChange={(e) => set({ name: e.target.value })} placeholder="new column" className="w-40" aria-label="New column name" />
            <span className="text-faint">=</span>
            <Input value={p.expression ?? ""} onChange={(e) => set({ expression: e.target.value })} placeholder="amount * 0.18" className="min-w-56 flex-1 font-mono" aria-label="Expression" />
          </>
        )} />
      )}
      {type === "validate" && <ChecksEditor checks={c.checks ?? []} onFail={c.on_fail ?? "fail"} onChange={onChange} columns={cols} />}
      {type === "destination" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={field}>
            Table to write
            <Input value={c.target_name ?? ""} onChange={(e) => onChange({ target_name: e.target.value })} placeholder="Revenue by region" />
          </label>
          <label className={field}>
            Layer
            <NativeSelect value={c.layer ?? "gold"} onChange={(e) => onChange({ layer: e.target.value as StepConfig["layer"] })}>
              <option value="bronze">Bronze (raw)</option>
              <option value="silver">Silver (cleaned)</option>
              <option value="gold">Gold (business-ready)</option>
            </NativeSelect>
          </label>
          <label className={field}>
            Write mode
            <NativeSelect value={c.mode ?? "replace"} onChange={(e) => onChange({ mode: e.target.value as StepConfig["mode"] })}>
              <option value="replace">Replace (full refresh)</option>
              <option value="append">Append every row</option>
              <option value="incremental">Incremental (only newer rows)</option>
              <option value="merge">Merge (update rows by key, add new ones)</option>
            </NativeSelect>
          </label>
          {c.mode === "merge" && (
            <label className={field}>
              Key columns (comma-separated; each row needs a unique key)
              <KeysInput keys={c.keys ?? []} onChange={(keys) => onChange({ keys })} list={cols} placeholder="order_id" />
            </label>
          )}
          {c.mode === "incremental" && (
            <label className={field}>
              Watermark column (a date or always-increasing id)
              <Input value={c.watermark ?? ""} onChange={(e) => onChange({ watermark: e.target.value })} list={cols} />
            </label>
          )}
          {c.mode === "incremental" && (
            <label className={field}>
              Look back for late rows (minutes; 1440 is one day)
              <Input type="number" min={0} max={10080} value={c.lookback_minutes ?? 0} onChange={(e) => onChange({ lookback_minutes: Math.trunc(Number(e.target.value)) || 0 })} />
            </label>
          )}
          {c.mode === "incremental" && !!c.lookback_minutes && (
            <label className={field}>
              Key columns (comma-separated; rows read again replace their old version)
              <KeysInput keys={c.keys ?? []} onChange={(keys) => onChange({ keys })} list={cols} placeholder="order_id" />
            </label>
          )}
          <p className="text-[12px] text-faint sm:col-span-2">A backfill replaces only the rows inside each window, whatever the write mode.</p>
        </div>
      )}
      {problem && <p role="alert" className="text-[13px] text-accent">{problem}</p>}
      {preview && !preview.loading && (preview.error ? <ErrorLine error={preview.error} /> : preview.data && (
        <div className="flex flex-col gap-2">
          <p className="text-[12px] text-faint">
            {preview.data.row_count.toLocaleString()} rows{preview.data.else_row_count != null ? ` match, ${preview.data.else_row_count.toLocaleString()} go to else` : ""}
            {preview.data.elapsed_ms != null ? ` · computed in ${formatMs(preview.data.elapsed_ms)}` : ""} · first {preview.data.rows.length} shown · nothing was written
          </p>
          <RowsTable columns={preview.data.columns} rows={preview.data.rows} />
        </div>
      ))}
    </section>
  );
}

const CHECK_LABEL: Record<Check["type"], string> = {
  not_null: "Never empty", unique: "Unique", accepted_values: "One of these values", references: "Exists in another table", row_count_min: "At least N rows", expression: "Condition holds",
};

function ChecksEditor({ checks, onFail, onChange, columns }: { checks: Check[]; onFail: NonNullable<StepConfig["on_fail"]>; onChange: (p: Partial<StepConfig>) => void; columns: string }) {
  const set = (i: number, patch: Partial<Check>) => onChange({ checks: checks.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  return (
    <div className="flex flex-col gap-3">
      <label className={`${field} max-w-xs`}>
        When a check fails
        <NativeSelect value={onFail} onChange={(e) => onChange({ on_fail: e.target.value as StepConfig["on_fail"] })}>
          <option value="fail">Stop the run</option>
          <option value="warn">Log it and continue</option>
          <option value="drop">Drop the failing rows</option>
        </NativeSelect>
      </label>
      {checks.map((c, i) => (
        <div key={i} className="grid gap-2 rounded-lg border border-line p-3 sm:grid-cols-[180px_1fr_1fr_auto]">
          <NativeSelect value={c.type} onChange={(e) => set(i, { type: e.target.value as Check["type"] })} aria-label="Check type">
            {(Object.keys(CHECK_LABEL) as Check["type"][]).map((t) => <option key={t} value={t}>{CHECK_LABEL[t]}</option>)}
          </NativeSelect>
          {c.type === "row_count_min" ? (
            <Input type="number" min={1} value={c.min ?? 1} onChange={(e) => set(i, { min: Number(e.target.value) })} aria-label="Minimum rows" />
          ) : c.type === "expression" ? (
            <Input value={c.sql ?? ""} onChange={(e) => set(i, { sql: e.target.value })} placeholder="amount >= 0" className="font-mono sm:col-span-2" aria-label="Condition" />
          ) : (
            <Input value={c.column ?? ""} onChange={(e) => set(i, { column: e.target.value })} placeholder="column" list={columns} aria-label="Column" />
          )}
          {c.type === "accepted_values" && <Input value={(c.values ?? []).join(", ")} onChange={(e) => set(i, { values: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })} placeholder="paid, refunded" aria-label="Allowed values" />}
          {c.type === "references" && (
            <div className="flex gap-2">
              <Input value={c.ref_table ?? ""} onChange={(e) => set(i, { ref_table: e.target.value })} placeholder="step or table" aria-label="Reference table" />
              <Input value={c.ref_column ?? ""} onChange={(e) => set(i, { ref_column: e.target.value })} placeholder="column" aria-label="Reference column" />
            </div>
          )}
          {!["accepted_values", "references", "expression"].includes(c.type) && <span className="hidden sm:block" />}
          <Button variant="ghost" size="icon-sm" aria-label="Remove check" onClick={() => onChange({ checks: checks.filter((_, j) => j !== i) })}><Trash2 /></Button>
        </div>
      ))}
      <div><Button variant="outline" size="sm" onClick={() => onChange({ checks: [...checks, { type: "not_null", column: "" }] })}><Plus /> Add check</Button></div>
    </div>
  );
}

export type { StepType };

const splitKeys = (v: string) => v.split(",").map((k) => k.trim()).filter(Boolean);

/** Comma-separated column names, shown as typed so a trailing comma doesn't vanish mid-edit. */
function KeysInput({ keys, onChange, list, placeholder }: { keys: string[]; onChange: (keys: string[]) => void; list?: string; placeholder?: string }) {
  const [text, setText] = useState(keys.join(", "));
  // Another step's keys (or an undo) replace the text; typing that parses to the same keys is kept as typed.
  const shown = splitKeys(text).join("\u0000") === keys.join("\u0000") ? text : keys.join(", ");
  return (
    <Input
      value={shown}
      onChange={(e) => {
        setText(e.target.value);
        onChange(splitKeys(e.target.value));
      }}
      placeholder={placeholder}
      list={list}
    />
  );
}
