"use client";

import { formatDistanceToNowStrict } from "date-fns";
import { Code2, Database, FileSpreadsheet, FlaskConical, Link2, Workflow } from "lucide-react";
import { useMemo, useState } from "react";

import { DataTable, type Column } from "@/components/app/data-table";
import { Facet, FilterBar } from "@/components/app/filter-bar";
import { Status } from "@/components/app/status";
import { formatBytes } from "@/features/platform/api";

import { isCopying, isSynced, useDatasets, type Dataset, type Layer } from "./api";
import { freshnessOf } from "./freshness";
import { LayerBadge } from "./layer-badge";

const nf = new Intl.NumberFormat("en-US");

type Source = "file" | "database" | "query" | "link" | "pipeline" | "model";

function sourceOf(d: Dataset): Source {
  if (d.origin?.kind === "pipeline") return "pipeline";
  if (d.origin?.kind === "model") return "model";
  if (d.origin?.kind === "sql" || d.source_kind === "derived") return "query";
  if (d.origin?.kind === "url" || d.source_kind === "url") return "link";
  if (isSynced(d)) return "database";
  return "file";
}

const SOURCE: Record<Source, { label: string; icon: typeof Database }> = {
  file: { label: "File", icon: FileSpreadsheet },
  database: { label: "Database", icon: Database },
  query: { label: "SQL query", icon: Code2 },
  link: { label: "Link", icon: Link2 },
  pipeline: { label: "Pipeline", icon: Workflow },
  model: { label: "Predictions", icon: FlaskConical },
};

const DB_LABEL: Record<string, string> = { postgres: "PostgreSQL", mysql: "MySQL" };

/** Where the rows come from, in one muted line: file name, database table, or how it is built. */
function originLine(d: Dataset) {
  const s = sourceOf(d);
  if (s === "database") return `${DB_LABEL[d.source_kind] ?? "Database"} · ${d.source_table ?? "custom query"}`;
  if (s === "query") return "Built from SQL";
  if (s === "pipeline") return "Written by a pipeline";
  if (s === "link") return d.origin?.kind === "url" ? d.origin.url : d.source_filename;
  return `${d.source_filename}${d.sheet ? ` · ${d.sheet}` : ""}`;
}

const when = (d: Dataset) => d.last_synced_at ?? d.updated_at ?? d.created_at;

const COLUMNS: Column<Dataset>[] = [
  {
    id: "name",
    header: "Name",
    sortValue: (d) => d.name,
    cell: (d) => {
      const Icon = SOURCE[sourceOf(d)].icon;
      return (
        <span className="flex min-w-0 items-center gap-2.5">
          <Icon className="size-3.5 shrink-0 text-faint" strokeWidth={1.75} aria-hidden />
          <span className="flex min-w-0 flex-col py-1 leading-tight">
            <span className="max-w-[340px] truncate font-medium text-text">{d.name}</span>
            <span className="max-w-[340px] truncate text-[12px] text-faint">{originLine(d)}</span>
          </span>
        </span>
      );
    },
  },
  { id: "layer", header: "Layer", width: "w-24", hideBelow: "lg", sortValue: (d) => d.layer ?? null, cell: (d) => (d.layer ? <LayerBadge layer={d.layer} /> : <span className="text-faint">–</span>) },
  {
    id: "freshness",
    header: "Freshness",
    width: "w-32",
    hideBelow: "md",
    sortValue: (d) => freshnessOf(d).label,
    cell: (d) => {
      const f = freshnessOf(d);
      return <Status tone={f.tone} label={f.label} />;
    },
  },
  { id: "rows", header: "Rows", align: "right", mono: true, width: "w-28", sortValue: (d) => d.row_count, cell: (d) => (isCopying(d) ? "Copying…" : d.connection_id && !d.last_synced_at && d.sync_error ? "Not copied" : nf.format(d.row_count)) },
  { id: "cols", header: "Columns", align: "right", mono: true, width: "w-24", hideBelow: "md", sortValue: (d) => d.columns.length, cell: (d) => d.columns.length },
  { id: "size", header: "Size", align: "right", mono: true, width: "w-24", hideBelow: "xl", sortValue: (d) => d.file_size, cell: (d) => <span className="text-muted">{formatBytes(d.file_size)}</span> },
  {
    id: "updated",
    header: "Updated",
    align: "right",
    width: "w-32",
    hideBelow: "sm",
    sortValue: (d) => -Date.parse(when(d)),
    cell: (d) => (
      <time dateTime={when(d)} className="text-faint" title={new Date(when(d)).toLocaleString()}>
        {formatDistanceToNowStrict(new Date(when(d)), { addSuffix: true })}
      </time>
    ),
  },
];

type Fresh = "fresh" | "stale" | "failed" | "static";
const freshKey = (d: Dataset): Fresh => {
  const t = freshnessOf(d).tone;
  return t === "success" || t === "running" ? "fresh" : t === "stale" ? "stale" : t === "failed" ? "failed" : "static";
};

/** Every dataset in the workspace: search, filter by source, layer and freshness, sort any column. */
export function DatasetsTable() {
  const { data, isPending, error } = useDatasets();
  const [q, setQ] = useState("");
  const [source, setSource] = useState<Source | null>(null);
  const [layer, setLayer] = useState<Layer | null>(null);
  const [fresh, setFresh] = useState<Fresh | null>(null);

  const count = <K extends string>(key: (d: Dataset) => K | null | undefined, v: K) => (data ?? []).filter((d) => key(d) === v).length;

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data ?? []).filter(
      (d) =>
        (!needle || d.name.toLowerCase().includes(needle) || originLine(d).toLowerCase().includes(needle) || d.columns.some((c) => c.name.toLowerCase().includes(needle))) &&
        (!source || sourceOf(d) === source) &&
        (!layer || d.layer === layer) &&
        (!fresh || freshKey(d) === fresh),
    );
  }, [data, q, source, layer, fresh]);

  const filtered = !!(q || source || layer || fresh);

  return (
    <section aria-label="Datasets" className="flex flex-col gap-3">
      <FilterBar
        search={q}
        onSearch={setQ}
        placeholder="Search names, sources, columns…"
        onClear={filtered ? () => (setQ(""), setSource(null), setLayer(null), setFresh(null)) : undefined}
        trailing={
          data && (
            <span className="font-mono text-[12px] tabular-nums text-faint">
              {filtered ? `${rows.length} of ${data.length}` : data.length} dataset{data.length === 1 ? "" : "s"}
            </span>
          )
        }
      >
        <Facet
          label="Source"
          value={source}
          onChange={setSource}
          options={(Object.keys(SOURCE) as Source[]).map((s) => ({ value: s, label: SOURCE[s].label, count: count(sourceOf, s) })).filter((o) => o.count)}
        />
        <Facet
          label="Layer"
          value={layer}
          onChange={setLayer}
          options={(["bronze", "silver", "gold"] as Layer[]).map((l) => ({ value: l, label: l[0].toUpperCase() + l.slice(1), count: count((d) => d.layer, l) }))}
        />
        <Facet
          label="Freshness"
          value={fresh}
          onChange={setFresh}
          options={[
            { value: "fresh" as const, label: "Fresh", count: count(freshKey, "fresh") },
            { value: "stale" as const, label: "Stale", count: count(freshKey, "stale") },
            { value: "failed" as const, label: "Sync failed", count: count(freshKey, "failed") },
            { value: "static" as const, label: "Static or manual", count: count(freshKey, "static") },
          ]}
        />
      </FilterBar>
      <DataTable
        caption="Datasets"
        columns={COLUMNS}
        rows={data && rows}
        loading={isPending}
        error={error?.message}
        rowKey={(d) => d.id}
        href={(d) => `/data/${d.id}`}
        defaultSort={{ id: "updated", dir: "asc" }}
        empty={filtered ? "No datasets match these filters." : "No datasets yet. Upload a file, connect a database or build one with SQL."}
      />
    </section>
  );
}
