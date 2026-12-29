"use client";

import { MoreHorizontal, NotebookText, Plus, Search, Upload } from "lucide-react";
import { useRef, useState } from "react";

import { Confirm } from "@/components/app/confirm";
import { EmptyState } from "@/components/app/empty-state";
import { InlineAlert } from "@/components/app/inline-alert";
import { PageContainer } from "@/components/app/page-container";
import { PageHeader } from "@/components/app/page-header";
import { Panel, PanelRow } from "@/components/app/panel";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useProjects } from "@/features/platform/api";
import { ago } from "@/features/platform/ui";

import { download, readImport, readNotebook, useAccess, useNotebookActions, useNotebooks, type NotebookRow } from "./api";
import { fileName } from "./notebook-model";

/** A full page load, not a route change: a notebook's page has its own security headers (src/middleware.ts). */
export const openNotebook = (id: string) => window.location.assign(`/ml-studio/notebooks/${id}`);

/** "New notebook" and "Import", with whatever went wrong. */
export function useStart(projectId?: string | null) {
  const { create } = useNotebookActions();
  const picker = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const attempt = async (make: () => Promise<{ name: string; content?: unknown }>) => {
    setProblem(null);
    setBusy(true);
    try {
      openNotebook((await create.mutateAsync({ ...(await make()), project_id: projectId || null })).id);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "The notebook couldn't be created.");
      setBusy(false);
    }
  };
  const buttons = (
    <>
      <Button variant="outline" disabled={busy} onClick={() => picker.current?.click()}><Upload /> Import</Button>
      <Button disabled={busy} onClick={() => void attempt(async () => ({ name: "Untitled" }))}><Plus /> New notebook</Button>
      <input ref={picker} type="file" accept=".ipynb,application/x-ipynb+json" hidden aria-label="Notebook file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void attempt(() => readImport(f)); }} />
    </>
  );
  return { buttons, problem: problem && <InlineAlert>{problem}</InlineAlert> };
}

export const NotAvailable = () => (
  <PageContainer>
    <PageHeader title="ML Studio" />
    <EmptyState icon={<NotebookText />} title="ML Studio isn't available yet" description="It isn't switched on for this workspace." />
  </PageContainer>
);

export function NotebooksList() {
  const access = useAccess();
  const notebooks = useNotebooks(access.view);
  const projects = useProjects();
  const [q, setQ] = useState("");
  const [project, setProject] = useState("");
  const start = useStart(project);
  if (!access.loading && !access.view) return <NotAvailable />;
  const all = notebooks.data ?? [];
  const shown = all.filter((n) => n.name.toLowerCase().includes(q.trim().toLowerCase()) && (!project || n.project_id === project));
  const projectName = (id: string | null) => projects.data?.find((p) => p.id === id)?.name;
  return (
    <PageContainer>
      <PageHeader title="Notebooks" back={{ href: "/ml-studio", label: "ML Studio" }} description="Python notebooks over this workspace's data. They run in your browser and open in Jupyter." actions={access.write && start.buttons} />
      {start.problem}
      {all.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-0 flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" aria-hidden />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a notebook" aria-label="Find a notebook" className="pl-8" />
          </div>
          {!!projects.data?.length && (
            <NativeSelect value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project">
              <option value="">All projects</option>
              {projects.data.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </NativeSelect>
          )}
        </div>
      )}
      {notebooks.isPending ? (
        <p className="text-[13px] text-faint" role="status">Loading notebooks…</p>
      ) : notebooks.error ? (
        <InlineAlert action={<Button size="sm" variant="outline" onClick={() => void notebooks.refetch()}>Try again</Button>}>The notebooks couldn&apos;t be loaded. {notebooks.error.message}</InlineAlert>
      ) : !all.length ? (
        <EmptyState icon={<NotebookText />} title="No notebooks yet" description={access.write ? "Start a new one, or import an .ipynb file from Jupyter or Colab." : "When a colleague creates one, it appears here."} />
      ) : !shown.length ? (
        <p className="text-[13px] text-muted">No notebook matches.</p>
      ) : (
        <Panel variant="list">
          {shown.map((n) => <Row key={n.id} notebook={n} project={projectName(n.project_id)} canEdit={access.write} />)}
        </Panel>
      )}
    </PageContainer>
  );
}

export function Row({ notebook: n, project, canEdit }: { notebook: NotebookRow; project?: string; canEdit?: boolean }) {
  const { duplicate, remove } = useNotebookActions();
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const attempt = (what: Promise<unknown>) => void what.then(() => setProblem(null), (e: Error) => setProblem(e.message));
  return (
    <PanelRow interactive className="relative">
      <NotebookText className="size-4 shrink-0 text-faint" aria-hidden />
      <div className="min-w-0 flex-1">
        <a href={`/ml-studio/notebooks/${n.id}`} className="block truncate text-[14px] font-medium text-text outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring/50">{n.name}</a>
        <p className="truncate text-[12px] text-faint">Changed {ago(n.updated_at)}{n.updated_by ? ` by ${n.updated_by}` : ""}{project ? ` · ${project}` : ""}</p>
        {problem && <p className="text-[12px] text-destructive" role="alert">{problem}</p>}
      </div>
      {canEdit !== undefined && (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className="relative z-10" aria-label={`Options for ${n.name}`} />}><MoreHorizontal /></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-48">
            <DropdownMenuItem onClick={() => attempt(readNotebook(n.id).then((d) => download(fileName(d.name, "ipynb"), JSON.stringify(d.content, null, 1), "application/x-ipynb+json")))}>Download (.ipynb)</DropdownMenuItem>
            {canEdit && <DropdownMenuItem onClick={() => attempt(duplicate.mutateAsync(n.id))}>Duplicate</DropdownMenuItem>}
            {canEdit && <DropdownMenuSeparator />}
            {canEdit && <DropdownMenuItem variant="destructive" onClick={() => setAsking(true)}>Delete</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <Confirm open={asking} title={`Delete "${n.name}"?`} action="Delete" destructive onClose={() => setAsking(false)} onConfirm={() => attempt(remove.mutateAsync(n.id))}>
        The notebook and all its versions are deleted for everyone in this workspace. This can&apos;t be undone.
      </Confirm>
    </PanelRow>
  );
}
