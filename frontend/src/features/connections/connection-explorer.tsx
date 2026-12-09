"use client";

import { formatDistanceToNow } from "date-fns";
import { Eye, KeyRound, LoaderCircle, RefreshCw, Search, Table2 } from "lucide-react";
import { useMemo, useState } from "react";

import { InlineAlert } from "@/components/app/inline-alert";
import { PageContainer } from "@/components/app/page-container";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "@/features/auth/hooks";
import { cn } from "@/lib/utils";

import { KIND_LABEL, useConnectionCatalog, useConnections, useDiscoverConnection, useTableColumns, useTablePreview, type CatalogTable } from "./api";

const nf = new Intl.NumberFormat("en-US");

/** One connection's schemas, tables and views as discovery recorded them, with columns and a live preview. */
export function ConnectionExplorer({ id }: { id: string }) {
  const { data: me } = useMe();
  const canEdit = me?.role !== "viewer";
  const connection = useConnections(canEdit).data?.find((c) => c.id === id);
  const catalog = useConnectionCatalog(canEdit ? id : null);
  const discover = useDiscoverConnection(id);
  const [schema, setSchema] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<string | null>(null);

  const tables = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (catalog.data?.tables ?? []).filter((t) => (schema === null || t.schema_name === schema) && (!q || t.key.toLowerCase().includes(q)));
  }, [catalog.data, schema, search]);
  const table = catalog.data?.tables.find((t) => t.key === picked) ?? null;

  if (!canEdit) {
    return (
      <PageContainer>
        <PageHeader title="Connection" back={{ href: "/connections", label: "Connections" }} />
        <InlineAlert>Only editors can browse database connections.</InlineAlert>
      </PageContainer>
    );
  }

  const discovered = catalog.data?.discovered_at;
  return (
    <PageContainer>
      <PageHeader
        title={connection?.name ?? "Connection"}
        crumb={connection?.name}
        back={{ href: "/connections", label: "Connections" }}
        description={connection ? `${KIND_LABEL[connection.kind]} · ${connection.host}/${connection.database}` : undefined}
        meta={
          discovered ? (
            <span className="text-[12.5px] text-faint">Schema read {formatDistanceToNow(new Date(discovered), { addSuffix: true })}</span>
          ) : null
        }
        actions={
          <Button variant={discovered ? "outline" : "default"} onClick={() => discover.mutate()} disabled={discover.isPending || Boolean(connection?.disabled_at)}>
            {discover.isPending ? <LoaderCircle className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />}
            {discover.isPending ? "Reading schema…" : discovered ? "Read schema again" : "Read schema"}
          </Button>
        }
      />
      {connection?.disabled_at && <InlineAlert tone="info">This connection is turned off. Turn it on to read its schema.</InlineAlert>}
      {discover.isError && <InlineAlert>{discover.error.message}</InlineAlert>}
      {catalog.isError && <InlineAlert>{catalog.error.message}</InlineAlert>}

      {catalog.isLoading ? (
        <Skeleton className="h-80 w-full rounded-xl" />
      ) : !discovered ? (
        <div className="rounded-xl border border-dashed border-line p-10 text-center text-[14px] text-muted">
          Nothing read yet. <strong className="font-medium text-text">Read schema</strong> lists this database&apos;s schemas, tables and views. Nothing
          is copied until you sync a table.
        </div>
      ) : (
        <div className="grid min-h-[28rem] gap-4 lg:grid-cols-[18rem_1fr]">
          <aside className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-surface p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-faint" aria-hidden />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a table" className="pl-8" aria-label="Find a table" />
            </div>
            {(catalog.data?.schemas.length ?? 0) > 1 && (
              <div className="flex flex-wrap gap-1" role="group" aria-label="Schema">
                <SchemaChip active={schema === null} onClick={() => setSchema(null)} label="All" />
                {catalog.data!.schemas.map((s) => (
                  <SchemaChip key={s.name} active={schema === s.name} onClick={() => setSchema(s.name)} label={s.name || "default"} count={s.table_count + s.view_count} />
                ))}
              </div>
            )}
            <ul className="-mx-1 flex max-h-[32rem] flex-col overflow-y-auto">
              {tables.map((t) => (
                <li key={t.key}>
                  <button
                    type="button"
                    onClick={() => setPicked(t.key)}
                    aria-current={picked === t.key}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-surface-2",
                      picked === t.key ? "bg-surface-2 text-text" : "text-muted",
                    )}
                  >
                    {t.kind === "view" ? <Eye className="size-3.5 shrink-0 text-faint" aria-label="View" /> : <Table2 className="size-3.5 shrink-0 text-faint" aria-label="Table" />}
                    <span className="min-w-0 flex-1 truncate">{t.key}</span>
                    {t.rows != null && <span className="text-[11.5px] text-faint tabular-nums">{nf.format(t.rows)}</span>}
                  </button>
                </li>
              ))}
              {!tables.length && <li className="px-2 py-4 text-[13px] text-faint">No tables match.</li>}
            </ul>
          </aside>
          <section className="min-w-0 rounded-xl border border-line bg-surface p-4">
            {table ? <TableDetail connectionId={id} table={table} /> : <p className="text-[13px] text-faint">Pick a table to see its columns and a preview.</p>}
          </section>
        </div>
      )}
    </PageContainer>
  );
}

function SchemaChip({ active, onClick, label, count }: { active: boolean; onClick: () => void; label: string; count?: number }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn("rounded-full px-2.5 py-0.5 text-[12px] transition-colors", active ? "bg-accent/15 text-accent" : "bg-surface-2 text-muted hover:text-text")}
    >
      {label}
      {count != null && <span className="ml-1 text-faint">{count}</span>}
    </button>
  );
}

function TableDetail({ connectionId, table }: { connectionId: string; table: CatalogTable }) {
  // Columns load from the database once, then the server keeps them on the catalog.
  const live = useTableColumns(table.columns ? null : connectionId, table.columns ? null : table.key);
  const columns = table.columns ?? live.data ?? null;
  const [previewing, setPreviewing] = useState(false);
  const preview = useTablePreview(previewing ? connectionId : null, previewing ? table.key : null);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="type-section">{table.key}</h2>
        <span className="text-[12.5px] text-faint">
          {table.kind === "view" ? "View" : "Table"}
          {table.rows != null && ` · about ${nf.format(table.rows)} rows`}
        </span>
      </div>
      {live.isError && <InlineAlert>{live.error.message}</InlineAlert>}
      {!columns ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full text-[13px]">
            <thead className="bg-surface-2/60 text-left text-[12px] text-faint">
              <tr>
                <th className="px-3 py-2 font-medium">Column</th>
                <th className="px-3 py-2 font-medium">Type</th>
                <th className="px-3 py-2 font-medium">Nullable</th>
              </tr>
            </thead>
            <tbody>
              {columns.map((c) => (
                <tr key={c.name} className="border-t border-line">
                  <td className="px-3 py-1.5 text-text">
                    <span className="inline-flex items-center gap-1.5">
                      {c.primary_key && <KeyRound className="size-3 text-accent" aria-label="Primary key" />}
                      {c.name}
                    </span>
                  </td>
                  <td className="px-3 py-1.5 font-mono text-[12px] text-muted">{c.type}</td>
                  <td className="px-3 py-1.5 text-muted">{c.nullable ? "Yes" : "No"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex flex-col gap-2">
        {!previewing ? (
          <Button variant="outline" size="sm" className="w-fit" onClick={() => setPreviewing(true)}>
            <Eye aria-hidden /> Preview rows
          </Button>
        ) : preview.isLoading ? (
          <Skeleton className="h-32 w-full" />
        ) : preview.isError ? (
          <InlineAlert>{preview.error.message}</InlineAlert>
        ) : preview.data ? (
          <div className="overflow-x-auto rounded-lg border border-line">
            <table className="w-full text-[12.5px]">
              <thead className="bg-surface-2/60 text-left text-faint">
                <tr>
                  {preview.data.columns.map((c) => (
                    <th key={c} className="px-3 py-2 font-medium whitespace-nowrap">{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.data.rows.map((r, i) => (
                  <tr key={i} className="border-t border-line">
                    {r.map((v, j) => (
                      <td key={j} className="max-w-64 truncate px-3 py-1.5 whitespace-nowrap text-muted">
                        {v === null ? <span className="text-faint">null</span> : String(v)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </div>
  );
}
