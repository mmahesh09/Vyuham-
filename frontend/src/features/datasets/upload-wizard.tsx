"use client";

import { LoaderCircle, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { InlineAlert } from "@/components/app/inline-alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

import {
  useInspectUpload,
  useUploadDataset,
  type ColumnMapping,
  type CsvReport,
  type Dataset,
  type InspectResult,
  type ParquetReport,
  type UploadOptions,
} from "./api";

const nf = new Intl.NumberFormat("en-US");
const DELIMITERS = [
  [",", "Comma"],
  [";", "Semicolon"],
  ["\t", "Tab"],
  ["|", "Pipe"],
] as const;
const ENCODINGS = ["utf-8", "utf-8-sig", "cp1252", "latin-1", "iso-8859-15", "cp1250", "utf-16", "shift_jis", "gb18030", "big5"];
const TYPES = ["auto", "number", "date", "category", "text"] as const;
type Mapping = Required<Pick<ColumnMapping, "name" | "type" | "skip">>;

/** CSV: what was detected, editable, then column names/types/skips. Parquet: schema, statistics and a column picker.
 *  Every preview comes from the server reading the file exactly as the upload will, and nothing is saved until Save. */
export function UploadWizard({ file, onSaved, onCancel }: { file: File; onSaved: (d: Dataset) => void; onCancel: () => void }) {
  const inspect = useInspectUpload();
  const upload = useUploadDataset();
  const [read, setRead] = useState<Pick<UploadOptions, "delimiter" | "encoding" | "header" | "columns">>({});
  const [mapping, setMapping] = useState<Record<string, Mapping>>({});
  const [result, setResult] = useState<InspectResult | null>(null);

  // Re-read whenever the way the file is read changes (mapping is applied on save, against these columns).
  useEffect(() => {
    inspect.mutate(
      { file, options: read },
      {
        onSuccess: (r) => {
          setResult(r);
          setMapping((m) => Object.fromEntries(r.columns.map((c) => [c.name, m[c.name] ?? { name: c.name, type: "auto", skip: false }])));
        },
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, read]);

  const isCsv = result?.report && "format" in result.report && result.report.format === "csv";
  const isParquet = result?.report && "format" in result.report && result.report.format === "parquet";
  const csv = isCsv ? (result!.report as CsvReport) : null;
  const parquet = isParquet ? (result!.report as ParquetReport) : null;

  const changes: ColumnMapping[] = useMemo(
    () =>
      Object.entries(mapping)
        .filter(([source, m]) => m.skip || m.type !== "auto" || m.name.trim() !== source)
        .map(([source, m]) => ({ source, name: m.name.trim(), type: m.type, skip: m.skip })),
    [mapping],
  );
  const mappingProblem = useMemo(() => {
    const kept = Object.entries(mapping).filter(([, m]) => !m.skip);
    if (Object.keys(mapping).length && !kept.length) return "Keep at least one column.";
    if (kept.some(([, m]) => !m.name.trim())) return "Every kept column needs a name.";
    const names = kept.map(([, m]) => m.name.trim());
    const dupe = names.find((n, i) => names.indexOf(n) !== i);
    return dupe ? `Two columns would both be called “${dupe}”.` : null;
  }, [mapping]);

  function save() {
    const options: UploadOptions = { ...read, ...(isCsv && changes.length ? { mapping: changes } : {}) };
    upload.mutate({ file, options }, { onSuccess: onSaved });
  }

  const setCsv = (patch: Partial<UploadOptions>) => setRead((r) => ({ ...r, ...patch }));

  return (
    <div className="flex flex-col gap-4">
      <div aria-live="polite" className="flex flex-col gap-2 empty:hidden">
        {inspect.isPending && (
          <p className="flex items-center gap-2 text-[13px] text-muted">
            <LoaderCircle className="size-3.5 animate-spin text-faint" aria-hidden /> Reading {file.name}…
          </p>
        )}
        {inspect.isError && <InlineAlert>{inspect.error.message}</InlineAlert>}
        {upload.isError && <InlineAlert>{upload.error.message}</InlineAlert>}
      </div>

      {csv && (
        <section aria-label="How the file is read" className="flex flex-col gap-3 rounded-xl border border-line bg-surface-2/40 p-3.5">
          <p className="text-[13px] text-muted">
            Read as <strong className="font-medium text-text">{csv.delimiter_name}</strong>-separated, <strong className="font-medium text-text">{csv.encoding}</strong>,{" "}
            {csv.header ? "first row as column names" : "no header row"}. Change anything that looks wrong.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-[12.5px] text-faint">
              Delimiter
              <NativeSelect size="sm" value={read.delimiter ?? ""} onChange={(e) => setCsv({ delimiter: (e.target.value || undefined) as UploadOptions["delimiter"] })}>
                <option value="">Detect ({csv.delimiter_name})</option>
                {DELIMITERS.map(([v, label]) => (
                  <option key={label} value={v}>{label}</option>
                ))}
              </NativeSelect>
            </label>
            <label className="flex flex-col gap-1 text-[12.5px] text-faint">
              Encoding
              <NativeSelect size="sm" value={read.encoding ?? ""} onChange={(e) => setCsv({ encoding: e.target.value || undefined })}>
                <option value="">Detect ({csv.encoding})</option>
                {ENCODINGS.map((v) => (
                  <option key={v} value={v}>{v}</option>
                ))}
              </NativeSelect>
            </label>
            <label className="flex flex-col gap-1 text-[12.5px] text-faint">
              Header row
              <NativeSelect
                size="sm"
                value={read.header === undefined ? "" : String(read.header)}
                onChange={(e) => setCsv({ header: e.target.value === "" ? undefined : e.target.value === "true" })}
              >
                <option value="">Detect ({csv.header ? "yes" : "no"})</option>
                <option value="true">First row is column names</option>
                <option value="false">No header row</option>
              </NativeSelect>
            </label>
          </div>
          {csv.bad_row_count > 0 && (
            <details className="text-[13px]">
              <summary className="flex cursor-pointer items-center gap-2 text-accent">
                <TriangleAlert className="size-3.5" aria-hidden />
                {nf.format(csv.bad_row_count)} {csv.bad_row_count === 1 ? "row was" : "rows were"} set aside: more cells than the header row
              </summary>
              <ul className="mt-2 flex flex-col gap-1 font-mono text-[12px] text-muted">
                {csv.bad_rows.map((b) => (
                  <li key={b.line} className="truncate">
                    <span className="text-faint">line {b.line}:</span> {b.cells.join(csv.delimiter === "\t" ? " ⇥ " : csv.delimiter)}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      {parquet && <ParquetDetails report={parquet} selected={read.columns} onSelect={(columns) => setRead((r) => ({ ...r, columns }))} />}

      {result && isCsv && (
        <section aria-label="Columns" className="flex flex-col gap-2">
          <h3 className="text-[12.5px] font-medium text-faint">Columns: rename, set a type or skip</h3>
          <div className="overflow-x-auto rounded-lg border border-line">
            <table className="w-full text-[13px]">
              <thead className="bg-surface-2/60 text-left text-[12px] text-faint">
                <tr>
                  <th className="px-3 py-2 font-medium">Keep</th>
                  <th className="px-3 py-2 font-medium">In the file</th>
                  <th className="px-3 py-2 font-medium">Name</th>
                  <th className="px-3 py-2 font-medium">Type</th>
                  <th className="px-3 py-2 font-medium">Examples</th>
                </tr>
              </thead>
              <tbody>
                {result.columns.map((c) => {
                  const m = mapping[c.name] ?? { name: c.name, type: "auto", skip: false };
                  const set = (patch: Partial<Mapping>) => setMapping((all) => ({ ...all, [c.name]: { ...m, ...patch } }));
                  return (
                    <tr key={c.name} className="border-t border-line">
                      <td className="px-3 py-1.5">
                        <Checkbox checked={!m.skip} onCheckedChange={(v) => set({ skip: !v })} aria-label={`Keep ${c.name}`} />
                      </td>
                      <td className="max-w-40 truncate px-3 py-1.5 text-muted">{c.name}</td>
                      <td className="px-3 py-1.5">
                        <Input value={m.name} disabled={m.skip} maxLength={200} onChange={(e) => set({ name: e.target.value })} aria-label={`Name for ${c.name}`} className="h-7 text-[13px]" />
                      </td>
                      <td className="px-3 py-1.5">
                        <NativeSelect size="sm" value={m.type} disabled={m.skip} onChange={(e) => set({ type: e.target.value as Mapping["type"] })} aria-label={`Type for ${c.name}`}>
                          {TYPES.map((t) => (
                            <option key={t} value={t}>{t === "auto" ? `Detect (${c.type})` : t}</option>
                          ))}
                        </NativeSelect>
                      </td>
                      <td className="max-w-56 truncate px-3 py-1.5 text-faint">{c.examples.slice(0, 3).join(", ")}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {mappingProblem && <p className="text-[13px] text-accent">{mappingProblem}</p>}
        </section>
      )}

      {result && (
        <section aria-label="Preview" className="flex flex-col gap-2">
          <h3 className="text-[12.5px] font-medium text-faint">
            Preview · {nf.format(result.rows)} rows{result.rows > result.preview.length ? `, first ${result.preview.length} shown` : ""}
          </h3>
          <div className="max-h-80 overflow-auto rounded-lg border border-line">
            <table className="w-full text-[12.5px]">
              <thead className="sticky top-0 bg-surface-2 text-left text-faint">
                <tr>
                  {result.columns.map((c) => (
                    <th key={c.name} className="px-3 py-2 font-medium whitespace-nowrap">
                      {mapping[c.name]?.skip ? <s>{c.name}</s> : mapping[c.name]?.name || c.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.preview.map((row, i) => (
                  <tr key={i} className="border-t border-line">
                    {result.columns.map((c) => (
                      <td key={c.name} className="max-w-56 truncate px-3 py-1.5 whitespace-nowrap text-muted">
                        {row[c.name] === null || row[c.name] === undefined ? <span className="text-faint">–</span> : String(row[c.name])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel} disabled={upload.isPending}>
          Cancel
        </Button>
        <Button onClick={save} disabled={!result || inspect.isPending || upload.isPending || Boolean(mappingProblem) || read.columns?.length === 0}>
          {upload.isPending && <LoaderCircle className="animate-spin" aria-hidden />}
          {upload.isPending ? "Saving…" : "Save dataset"}
        </Button>
      </div>
    </div>
  );
}

function ParquetDetails({ report, selected, onSelect }: { report: ParquetReport; selected?: string[]; onSelect: (columns: string[] | undefined) => void }) {
  const all = report.columns.map((c) => c.name);
  const chosen = new Set(selected ?? all);
  const toggle = (name: string, on: boolean) => {
    const next = all.filter((n) => (n === name ? on : chosen.has(n)));
    onSelect(next.length === all.length ? undefined : next);
  };
  return (
    <section aria-label="Parquet file" className="flex flex-col gap-3 rounded-xl border border-line bg-surface-2/40 p-3.5">
      <p className="text-[13px] text-muted">
        {nf.format(report.rows)} rows
        {report.partitioned ? ` in ${report.files} files, partitioned by ${report.partition_columns?.join(", ") || "folder"}` : ` · ${report.row_groups ?? 0} row groups`}
        {report.created_by && <span className="text-faint"> · written by {report.created_by}</span>}. Column types come from the file. Untick columns you don&apos;t need.
      </p>
      <div className="overflow-x-auto rounded-lg border border-line">
        <table className="w-full text-[12.5px]">
          <thead className="bg-surface-2/60 text-left text-faint">
            <tr>
              <th className="px-3 py-2 font-medium">Read</th>
              <th className="px-3 py-2 font-medium">Column</th>
              <th className="px-3 py-2 font-medium">Type</th>
              <th className="px-3 py-2 font-medium">Min</th>
              <th className="px-3 py-2 font-medium">Max</th>
              <th className="px-3 py-2 font-medium">Nulls</th>
            </tr>
          </thead>
          <tbody>
            {report.columns.map((c) => (
              <tr key={c.name} className="border-t border-line">
                <td className="px-3 py-1.5">
                  <Checkbox checked={chosen.has(c.name)} onCheckedChange={(v) => toggle(c.name, Boolean(v))} aria-label={`Read ${c.name}`} />
                </td>
                <td className="px-3 py-1.5 text-text">
                  {c.name}
                  {c.partition && <span className="ml-1.5 text-[11px] text-faint">partition</span>}
                </td>
                <td className="px-3 py-1.5 font-mono text-[12px] text-muted">{c.type}</td>
                <td className="max-w-40 truncate px-3 py-1.5 text-muted">{c.min == null ? "–" : String(c.min)}</td>
                <td className="max-w-40 truncate px-3 py-1.5 text-muted">{c.max == null ? "–" : String(c.max)}</td>
                <td className="px-3 py-1.5 text-muted tabular-nums">{c.null_count == null ? "–" : nf.format(c.null_count)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {chosen.size === 0 && <p className="text-[13px] text-accent">Pick at least one column.</p>}
    </section>
  );
}
