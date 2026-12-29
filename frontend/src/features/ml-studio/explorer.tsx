"use client";

import { Database, Download, FileText, NotebookText, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { useStore } from "zustand";

import { InlineAlert } from "@/components/app/inline-alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDatasets, type Dataset } from "@/features/datasets/api";

import { download, useNotebooks } from "./api";
import type { Session } from "./session";

const MAX_SESSION_FILE = 50 * 1024 * 1024;
export const size = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 ** 2 ? `${(bytes / 1024).toFixed(0)} KB` : bytes < 1024 ** 3 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : `${(bytes / 1024 ** 3).toFixed(2)} GB`);

/** A Python name for a dataset: "Orders 2026.csv" becomes orders_2026. */
export const variable = (name: string) => {
  const v = name.replace(/\.[a-z0-9]{2,5}$/i, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  return !v || /^\d/.test(v) ? `df_${v}`.replace(/_$/, "") : v;
};

/** The code that loads a dataset. */
export const loadCode = (d: Pick<Dataset, "name">) => `${variable(d.name)} = await vyuham.load(${JSON.stringify(d.name)})\n${variable(d.name)}`;

/** Beside the notebook: data to load, files in the running Python, and the other notebooks. */
export function Explorer({ session, notebookId, canEdit, onInsert }: { session: Session; notebookId: string; canEdit: boolean; onInsert: (code: string) => void }) {
  return (
    <Tabs defaultValue="data" className="h-full min-h-0 gap-0">
      <div className="border-b border-line p-2">
        <TabsList className="w-full">
          <TabsTrigger value="data">Data</TabsTrigger>
          <TabsTrigger value="files">Files</TabsTrigger>
          <TabsTrigger value="notebooks">Notebooks</TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="data" className="min-h-0 overflow-y-auto p-2"><DataTab canEdit={canEdit} onInsert={onInsert} /></TabsContent>
      <TabsContent value="files" className="min-h-0 overflow-y-auto p-2"><FilesTab session={session} canEdit={canEdit} /></TabsContent>
      <TabsContent value="notebooks" className="min-h-0 overflow-y-auto p-2"><NotebooksTab current={notebookId} /></TabsContent>
    </Tabs>
  );
}

const row = "flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-2 text-left text-[13px] text-text outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-default disabled:hover:bg-transparent";
const note = "px-2 py-3 text-[12.5px] leading-relaxed text-faint";

function DataTab({ canEdit, onInsert }: { canEdit: boolean; onInsert: (code: string) => void }) {
  const datasets = useDatasets();
  const [q, setQ] = useState("");
  const shown = datasets.data?.filter((d) => d.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="flex flex-col gap-1">
      {(datasets.data?.length ?? 0) > 6 && <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a dataset" aria-label="Find a dataset" className="mb-1" />}
      {datasets.isPending && <p className={note}>Loading datasets…</p>}
      {datasets.error && <InlineAlert action={<Button size="xs" variant="outline" onClick={() => void datasets.refetch()}>Try again</Button>}>The datasets couldn&apos;t be loaded.</InlineAlert>}
      {datasets.data?.length === 0 && <p className={note}>No datasets yet. Add one under Datasets and it appears here.</p>}
      {!!datasets.data?.length && !shown?.length && <p className={note}>No dataset matches &ldquo;{q}&rdquo;.</p>}
      {shown?.map((d) => (
        <button key={d.id} type="button" disabled={!canEdit} onClick={() => onInsert(loadCode(d))} className={row} title={canEdit ? "Add a cell that loads it" : undefined}>
          <Database className="size-3.5 shrink-0 text-faint" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{d.name}</span>
          <span className="shrink-0 text-[11.5px] tabular-nums text-faint">{d.row_count.toLocaleString()}</span>
        </button>
      ))}
      {canEdit && !!shown?.length && <p className={note}>Choose a dataset to add a cell that loads it. A notebook gets the columns and masking you have in Vyuham, up to 500,000 rows.</p>}
    </div>
  );
}

function FilesTab({ session, canEdit }: { session: Session; canEdit: boolean }) {
  const { files, status } = useStore(session.store, (s) => s.kernel);
  const picker = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const busy = status === "busy" || status === "stopping";
  const attempt = async (what: () => Promise<void>) => {
    setProblem(null);
    try {
      await what();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "That didn't work.");
    }
  };
  const upload = (list: FileList | null) =>
    attempt(async () => {
      for (const f of Array.from(list ?? [])) {
        if (f.size > MAX_SESSION_FILE) throw new Error(`${f.name} is larger than 50 MB. Add it under Datasets instead.`);
        await session.files.write(f.name.replace(/[\\/]/g, "_"), await f.arrayBuffer());
      }
    });
  return (
    <div className="flex flex-col gap-1">
      {canEdit && (
        <Button variant="outline" size="sm" className="mb-1 self-start" disabled={busy} onClick={() => picker.current?.click()}>
          <Upload /> Add files
        </Button>
      )}
      <input ref={picker} type="file" multiple hidden onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
      {problem && <InlineAlert>{problem}</InlineAlert>}
      {files.map((f) => (
        <div key={f.name} className="flex min-w-0 items-center gap-1 rounded-lg px-2 py-1 text-[13px] hover:bg-surface-2">
          <FileText className="size-3.5 shrink-0 text-faint" aria-hidden />
          <span className="min-w-0 flex-1 truncate" title={f.name}>{f.name}</span>
          <span className="shrink-0 text-[11.5px] tabular-nums text-faint">{size(f.size)}</span>
          <Button variant="ghost" size="icon-xs" disabled={busy} aria-label={`Download ${f.name}`} onClick={() => void attempt(async () => download(f.name, await session.files.read(f.name), "application/octet-stream"))}><Download /></Button>
          <Button variant="ghost" size="icon-xs" disabled={busy} aria-label={`Delete ${f.name}`} onClick={() => void attempt(() => session.files.remove(f.name))}><Trash2 /></Button>
        </div>
      ))}
      <p className={note}>
        {files.length ? "" : "No files. "}Files here live in the running Python: open one by its name, such as <code className="font-mono">pd.read_csv(&quot;prices.csv&quot;)</code>. They go when Python stops, so download what you want to keep.
      </p>
    </div>
  );
}

function NotebooksTab({ current }: { current: string }) {
  const notebooks = useNotebooks();
  return (
    <div className="flex flex-col gap-1">
      {notebooks.isPending && <p className={note}>Loading notebooks…</p>}
      {notebooks.error && <InlineAlert>The notebooks couldn&apos;t be loaded.</InlineAlert>}
      {notebooks.data?.map((n) => (
        // A full page load, not <Link>: the page needs its own security headers for Stop to work (src/middleware.ts).
        <a key={n.id} href={`/ml-studio/notebooks/${n.id}`} aria-current={n.id === current ? "page" : undefined} className={`${row} aria-[current=page]:bg-surface-2`}>
          <NotebookText className="size-3.5 shrink-0 text-faint" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{n.name}</span>
        </a>
      ))}
    </div>
  );
}
