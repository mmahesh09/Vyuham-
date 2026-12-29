"use client";

import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { restrictToVerticalAxis } from "./restrict";
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Keyboard, MoreHorizontal, PanelLeft, Play, Plus, RotateCcw, Square } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useStore } from "zustand";

import { Confirm } from "@/components/app/confirm";
import { InlineAlert } from "@/components/app/inline-alert";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { NativeSelect } from "@/components/ui/native-select";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useDatasets, type Dataset } from "@/features/datasets/api";
import { useProjects } from "@/features/platform/api";
import { ago } from "@/features/platform/ui";
import { ApiError } from "@/lib/api/client";
import { cn } from "@/lib/utils";

import { createNotebook, datasetFile, download, notebookKeys, readNotebook, restoreVersion, saveNotebook, useAccess, useNotebookActions, type NotebookDoc } from "./api";
import { CellView } from "./cell-view";
import type { EditorProps } from "./code-editor";
import { Explorer, size } from "./explorer";
import { startBrowserKernel } from "./kernel";
import { Conflict, Shortcuts, Versions } from "./notebook-dialogs";
import { fileName, toScript } from "./notebook-model";
import { createSession, type KernelState, type SaveState, type Session } from "./session";

const TIMEOUT_KEY = "vyuham:ml-cell-minutes";
const TIMEOUTS = [1, 5, 15, 60, 0];
const NARROW = "(min-width: 768px)";
const isConflict = (e: unknown) => e instanceof ApiError && e.code === "notebook_conflict";

function useIsDesktop() {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(NARROW);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(NARROW).matches,
    () => true,
  );
}

/**
 * Stop keeps a cell's variables only on a page loaded with isolation headers (src/middleware.ts). A move here inside the app keeps
 * the old page's headers, so load it once more. Browsers without the feature get one try, then restart Python to stop a cell.
 */
function useIsolation() {
  useEffect(() => {
    try {
      const key = "vyuham:ml-isolated";
      if (window.crossOriginIsolated) return sessionStorage.removeItem(key);
      const last = Number(sessionStorage.getItem(key));
      if (last && Date.now() - last < 15_000) return;
      sessionStorage.setItem(key, String(Date.now()));
      window.location.reload();
    } catch {
      /* storage blocked: go on without it */
    }
  }, []);
}

/** The dataset a notebook means by "orders": its id, its name, or its name without the file ending, in any case. */
export function findDataset(datasets: Pick<Dataset, "id" | "name">[], wanted: string) {
  const bare = (s: string) => s.trim().toLowerCase().replace(/\.[a-z0-9]{2,5}$/, "");
  for (const same of [(d: { id: string; name: string }) => d.id === wanted || d.name === wanted, (d: { name: string }) => bare(d.name) === bare(wanted)]) {
    const found = datasets.filter(same);
    if (found.length === 1) return found[0];
    if (found.length > 1) throw new Error(`${found.length} datasets are called "${wanted}". Use the id instead: ${found.map((d) => d.id).join(", ")}`);
  }
  const names = datasets.slice(0, 10).map((d) => `"${d.name}"`).join(", ");
  throw new Error(`There is no dataset called "${wanted}". ${names ? `You have ${names}${datasets.length > 10 ? " and more" : ""}.` : "This workspace has no datasets yet."}`);
}

export function NotebookScreen({ id }: { id: string }) {
  useIsolation();
  const access = useAccess();
  const doc = useQuery({ queryKey: [...notebookKeys.one(id), "open"], queryFn: () => readNotebook(id), staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, retry: 1 });
  const back = { href: "/ml-studio/notebooks", label: "Notebooks" };
  if (doc.error) {
    const missing = doc.error instanceof ApiError && doc.error.status === 404;
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title={missing ? "Notebook not found" : "The notebook couldn't be opened"} back={back} />
        <InlineAlert action={missing ? undefined : <Button size="sm" variant="outline" onClick={() => void doc.refetch()}>Try again</Button>}>
          {missing ? "It may have been deleted, or it belongs to another workspace." : doc.error.message}
        </InlineAlert>
      </div>
    );
  }
  if (!doc.data || access.loading) return <p className="text-[13px] text-faint" role="status">Opening the notebook…</p>;
  return <OpenNotebook key={doc.data.id} doc={doc.data} canEdit={access.write} />;
}

function OpenNotebook({ doc, canEdit }: { doc: NotebookDoc; canEdit: boolean }) {
  const qc = useQueryClient();
  const desktop = useIsDesktop();
  const datasets = useDatasets();
  const known = useRef<Dataset[]>([]);
  useEffect(() => {
    known.current = datasets.data ?? [];
  });
  const [minutes, setMinutes] = useState(5);
  const limit = useRef(5);
  useEffect(() => {
    try {
      const kept = localStorage.getItem(TIMEOUT_KEY);
      if (kept !== null && TIMEOUTS.includes(Number(kept))) setMinutes((limit.current = Number(kept)));
    } catch {}
  }, []);

  const [session] = useState(() =>
    createSession({
      doc: { cells: doc.content.cells, metadata: doc.content.metadata, revision: doc.revision },
      canEdit,
      start: startBrowserKernel,
      loadDataset: async (name) => datasetFile(findDataset(known.current, name).id),
      save: (body) => saveNotebook(doc.id, body),
      isConflict,
      timeout: () => limit.current,
    }),
  );
  const models = useRef<EditorProps["models"]>(new Map());
  useEffect(() => {
    const kept = models.current;
    return () => {
      session.dispose();
      kept.forEach((m) => m.model.dispose());
      kept.clear();
      void qc.invalidateQueries({ queryKey: notebookKeys.all, exact: true });
    };
  }, [session, qc]);

  const cells = useStore(session.store, (s) => s.cells);
  const kernel = useStore(session.store, (s) => s.kernel);
  const save = useStore(session.store, (s) => s.save);
  const undoable = useStore(session.store, (s) => s.deleted.length > 0);
  const [name, setName] = useState(doc.name);
  const [project, setProject] = useState(doc.project_id);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState(doc.outputs_hidden);
  const [open, setOpen] = useState<"versions" | "shortcuts" | "restart" | "restart-all" | "stop" | "explorer" | null>(null);
  const [panel, setPanel] = useState(true);
  const { update, duplicate } = useNotebookActions();
  const projects = useProjects();
  const datasetNames = useMemo(() => datasets.data?.map((d) => d.name) ?? [], [datasets.data]);
  const close = () => setOpen(null);

  useEffect(() => {
    if (save.status === "saved") return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [save.status]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void session.save(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [session]);

  const stop = useCallback(() => {
    if (!session.interrupt()) setOpen("stop");
  }, [session]);

  const lastD = useRef(0);
  const onKeys = (e: React.KeyboardEvent) => {
    const cell = (e.target as HTMLElement).dataset?.cell; // only when the cell itself has focus, not its editor or a button
    if (!cell) return;
    const mod = e.ctrlKey || e.metaKey;
    const act = (f: () => void) => (e.preventDefault(), f());
    if (e.key === "Enter") {
      if (mod) return act(() => session.run([cell]));
      if (e.shiftKey) return act(() => session.runAndAdvance(cell));
      if (e.altKey) return act(() => (session.run([cell]), session.addNear(cell, "below")));
      return canEdit ? act(() => session.select(cell, true)) : undefined;
    }
    if (mod || e.altKey) return;
    if (e.key === "ArrowDown" || e.key === "j") return act(() => session.selectBy(1));
    if (e.key === "ArrowUp" || e.key === "k") return act(() => session.selectBy(-1));
    if (e.key === "?") return act(() => setOpen("shortcuts"));
    if (!canEdit) return;
    switch (e.key.toLowerCase()) {
      case "a": return act(() => void session.addNear(cell, "above"));
      case "b": return act(() => void session.addNear(cell, "below"));
      case "m": return act(() => session.changeType(cell, "markdown"));
      case "y": return act(() => session.changeType(cell, "code"));
      case "z": return act(() => session.undoRemove());
      case "d":
        return act(() => {
          if (e.timeStamp - lastD.current < 600) session.remove(cell);
          lastD.current = e.timeStamp;
        });
    }
  };

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const ids = useMemo(() => cells.map((c) => c.id), [cells]);
  const change = async (body: { name?: string; project_id?: string | null }) => {
    setProblem(null);
    try {
      await update.mutateAsync({ id: doc.id, ...body });
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "The change wasn't saved.");
    }
  };
  const rename = () => {
    const next = name.trim();
    if (!next) return setName(doc.name);
    if (next !== doc.name) void change({ name: next });
  };
  const insert = (code: string) => {
    const { selected, cells: now } = session.store.getState();
    const at = now.find((c) => c.id === selected);
    if (at?.cell_type === "code" && !at.source.trim()) {
      session.setSource(at.id, code);
      session.select(at.id);
    } else session.addNear(selected, "below", "code", code);
    close();
  };
  const reload = async () => {
    const latest = await readNotebook(doc.id);
    return { cells: latest.content.cells, metadata: latest.content.metadata, revision: latest.revision };
  };

  const explorer = <Explorer session={session} notebookId={doc.id} canEdit={canEdit} onInsert={insert} />;
  const running = kernel.status === "busy" || kernel.status === "stopping";

  const book = (
    <div className="h-full overflow-y-auto overscroll-contain bg-bg/40 px-2 pb-24 pt-5 sm:px-5" data-notebook onKeyDown={onKeys}>
      <div className="mx-auto flex max-w-[1100px] flex-col">
        <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[restrictToVerticalAxis]} onDragEnd={({ active, over }) => over && session.move(String(active.id), ids.indexOf(String(over.id)))}>
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            {cells.map((c, i) => (
              <div key={c.id} className="min-w-0">
                {i > 0 && <AddHere show={canEdit && desktop} onAdd={(t) => session.addAt(i, t)} />}
                <CellView cell={c} number={i + 1} total={cells.length} session={session} models={models.current} datasets={datasetNames} canEdit={canEdit} desktop={desktop} onStop={stop} />
              </div>
            ))}
          </SortableContext>
        </DndContext>
        {canEdit && (
          <div className="flex justify-center gap-2 pt-5">
            <Button variant="outline" size="sm" onClick={() => session.addAt(cells.length, "code")}><Plus /> Code</Button>
            <Button variant="outline" size="sm" onClick={() => session.addAt(cells.length, "markdown")}><Plus /> Text</Button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-[calc(100dvh-6rem)] min-h-[520px] w-full min-w-0 flex-col gap-3">
      <PageHeader
        back={{ href: "/ml-studio/notebooks", label: "Notebooks" }}
        crumb={name}
        title={
          <h1 className="min-w-0 flex-1">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={rename}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              readOnly={!canEdit}
              maxLength={200}
              aria-label="Notebook name"
              style={{ width: `${Math.min(48, Math.max(10, name.length + 2))}ch` }}
              className="type-page-title -ml-1.5 max-w-full truncate rounded-md border border-transparent bg-transparent px-1.5 text-text outline-none hover:border-line focus:border-ring read-only:hover:border-transparent"
            />
          </h1>
        }
        meta={<SaveNote save={save} canEdit={canEdit} updated={doc} onRetry={() => void session.save()} />}
        actions={
          <>
            {!!projects.data?.length && (
              <NativeSelect value={project ?? ""} disabled={!canEdit} aria-label="Project" onChange={(e) => { const p = e.target.value || null; setProject(p); void change({ project_id: p }); }}>
                <option value="">No project</option>
                {projects.data.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </NativeSelect>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="outline" size="icon" aria-label="Notebook options" />}><MoreHorizontal /></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-56">
                <DropdownMenuItem onClick={() => setOpen("versions")}>Versions</DropdownMenuItem>
                {canEdit && <DropdownMenuItem onClick={() => void session.save().then(() => duplicate.mutateAsync(doc.id)).then((n) => window.location.assign(`/ml-studio/notebooks/${n.id}`), (e: Error) => setProblem(e.message))}>Duplicate</DropdownMenuItem>}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => download(fileName(name, "ipynb"), JSON.stringify(session.file(), null, 1), "application/x-ipynb+json")}>Download for Jupyter (.ipynb)</DropdownMenuItem>
                <DropdownMenuItem onClick={() => download(fileName(name, "py"), toScript(cells), "text/x-python")}>Download as Python (.py)</DropdownMenuItem>
                <DropdownMenuSeparator />
                {canEdit && <DropdownMenuItem onClick={session.clearOutputs} disabled={running}>Clear all results</DropdownMenuItem>}
                {canEdit && <DropdownMenuItem onClick={session.undoRemove} disabled={!undoable}>Bring back a deleted cell</DropdownMenuItem>}
                <DropdownMenuItem onClick={() => setOpen("shortcuts")}><Keyboard /> Keyboard shortcuts</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />

      {problem && <InlineAlert action={<Button size="xs" variant="ghost" onClick={() => setProblem(null)}>Dismiss</Button>}>{problem}</InlineAlert>}
      {notice && (
        <InlineAlert tone="info" action={<Button size="xs" variant="ghost" onClick={() => setNotice(false)}>Dismiss</Button>}>
          This notebook&apos;s saved results aren&apos;t shown: they were made with access to data you don&apos;t have.{canEdit && " If you change the notebook, they are replaced by yours."}
        </InlineAlert>
      )}
      {!canEdit && <InlineAlert tone="info">You can read this notebook. Running and changing notebooks needs the data engineer role or higher.</InlineAlert>}
      {kernel.status === "dead" && <InlineAlert action={<Button size="sm" variant="outline" onClick={() => void session.restart()}>Start again</Button>}>Python stopped: {kernel.detail}</InlineAlert>}

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[16px] border border-line bg-surface">
        <div className="flex flex-wrap items-center gap-1 border-b border-line px-2 py-1.5" role="toolbar" aria-label="Notebook">
          <Button variant="ghost" size="icon-sm" aria-label="Show or hide data and files" title="Data and files" onClick={() => (desktop ? setPanel((p) => !p) : setOpen("explorer"))}><PanelLeft /></Button>
          {canEdit && (
            <>
              <Button size="sm" onClick={session.runAll}><Play /> Run all</Button>
              <Button variant="ghost" size="sm" disabled={!running} onClick={stop}><Square /> {kernel.status === "stopping" ? "Stopping…" : "Stop"}</Button>
              <Button variant="ghost" size="sm" disabled={kernel.status === "off"} onClick={() => setOpen("restart")}><RotateCcw /> Restart</Button>
              {desktop && <span className="mx-1 h-4 w-px bg-line" aria-hidden />}
              {desktop && <Button variant="ghost" size="sm" onClick={() => session.addNear(session.store.getState().selected, "below", "code")}><Plus /> Code</Button>}
              {desktop && <Button variant="ghost" size="sm" onClick={() => session.addNear(session.store.getState().selected, "below", "markdown")}><Plus /> Text</Button>}
            </>
          )}
          {canEdit && (
            <KernelMenu
              kernel={kernel}
              session={session}
              minutes={minutes}
              onMinutes={(m) => {
                setMinutes((limit.current = m));
                try {
                  localStorage.setItem(TIMEOUT_KEY, String(m));
                } catch {}
              }}
              onRestartAll={() => setOpen("restart-all")}
            />
          )}
        </div>
        <div className="min-h-0 flex-1">
          {desktop && panel ? (
            <ResizablePanelGroup orientation="horizontal">
              <ResizablePanel id="explorer" defaultSize="22" minSize={200} maxSize="40">{explorer}</ResizablePanel>
              <ResizableHandle withHandle />
              <ResizablePanel id="notebook" minSize="50">{book}</ResizablePanel>
            </ResizablePanelGroup>
          ) : (
            book
          )}
        </div>
      </div>

      <Sheet open={open === "explorer"} onOpenChange={(o) => !o && close()}>
        <SheetContent side="left" className="pt-10">
          <SheetTitle className="sr-only">Data and files</SheetTitle>
          {explorer}
        </SheetContent>
      </Sheet>
      <Shortcuts open={open === "shortcuts"} onClose={close} />
      <Versions id={doc.id} open={open === "versions"} canEdit={canEdit} onClose={close} onRestore={async (v) => {
        await session.save();
        const r = await restoreVersion(doc.id, v, session.store.getState().revision);
        session.load({ cells: r.content.cells, metadata: r.content.metadata, revision: r.revision });
      }} />
      <Confirm open={open === "restart"} title="Restart Python?" action="Restart" onClose={close} onConfirm={() => void session.restart()}>
        Its variables and the files in it will be gone. Your code and results stay.
      </Confirm>
      <Confirm open={open === "restart-all"} title="Restart Python and run everything?" action="Restart and run all" onClose={close} onConfirm={() => void session.restart(true)}>
        Its variables and the files in it will be gone. Every cell then runs again from the top.
      </Confirm>
      <Confirm open={open === "stop"} title="Stop Python?" action="Stop and lose variables" destructive onClose={close} onConfirm={() => session.stopKernel()}>
        This browser can&apos;t stop one cell on its own, so Python has to stop with it. Its variables will be gone. Your code and results stay.
      </Confirm>
      <Conflict
        open={save.status === "conflict"}
        message={save.message ?? ""}
        onTheirs={async () => session.load(await reload())}
        onMine={async () => session.overwrite((await reload()).revision)}
        onCopy={async () => {
          const copy = await createNotebook({ name: `${name.slice(0, 180)} (my changes)`, project_id: project, content: session.file() });
          session.load(await reload());
          window.location.assign(`/ml-studio/notebooks/${copy.id}`);
        }}
      />
    </div>
  );
}

function AddHere({ show, onAdd }: { show: boolean; onAdd: (type: "code" | "markdown") => void }) {
  if (!show) return <div className="h-5" />;
  return (
    <div className="group/add relative flex h-6 items-center justify-center">
      <span className="absolute inset-x-0 h-px bg-line opacity-0 group-focus-within/add:opacity-100 group-hover/add:opacity-100" aria-hidden />
      <span className="relative flex gap-1.5 opacity-0 focus-within:opacity-100 group-hover/add:opacity-100">
        <Button variant="outline" size="xs" onClick={() => onAdd("code")}><Plus /> Code</Button>
        <Button variant="outline" size="xs" onClick={() => onAdd("markdown")}><Plus /> Text</Button>
      </span>
    </div>
  );
}

function SaveNote({ save, canEdit, updated, onRetry }: { save: SaveState; canEdit: boolean; updated: { updated_at: string; updated_by: string | null }; onRetry: () => void }) {
  if (!canEdit || (save.status === "saved" && !save.at)) return <span>Saved {ago(updated.updated_at)}{updated.updated_by ? ` by ${updated.updated_by}` : ""}</span>;
  if (save.status === "failed")
    return (
      <span className="flex flex-wrap items-center gap-2 text-destructive" role="alert">
        Not saved: {save.message}
        <Button size="xs" variant="outline" onClick={onRetry}>Save again</Button>
      </span>
    );
  return <span role="status">{{ saved: "Saved", unsaved: "Not saved yet", saving: "Saving…", conflict: "Not saved" }[save.status]}</span>;
}

function KernelMenu({ kernel, session, minutes, onMinutes, onRestartAll }: { kernel: KernelState; session: Session; minutes: number; onMinutes: (m: number) => void; onRestartAll: () => void }) {
  const on = kernel.status !== "off" && kernel.status !== "dead";
  const label = {
    off: "Python is off",
    starting: kernel.detail || "Starting",
    idle: "Python is ready",
    busy: kernel.detail || "Running",
    stopping: "Stopping",
    dead: "Python stopped",
  }[kernel.status];
  return (
    <div className="ml-auto flex min-w-0 items-center gap-2">
      {on && kernel.memory > 0 && <span className="hidden text-[12px] tabular-nums text-faint lg:inline" title="Memory this notebook's Python has taken from your computer">{size(kernel.memory)} in use</span>}
      <label className="hidden items-center gap-1.5 text-[12px] text-faint sm:flex">
        Stop a cell after
        <NativeSelect value={minutes} onChange={(e) => onMinutes(Number(e.target.value))} className="h-7 text-[12px]">
          {TIMEOUTS.map((m) => <option key={m} value={m}>{m ? `${m} min` : "Never"}</option>)}
        </NativeSelect>
      </label>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="sm" className="min-w-0" />}>
          <span className={cn("size-2 shrink-0 rounded-full", { off: "bg-line-strong", starting: "bg-warning", idle: "bg-success", busy: "bg-primary", stopping: "bg-warning", dead: "bg-destructive" }[kernel.status])} aria-hidden />
          <span className="max-w-[24ch] truncate" role="status">{label}</span>
          <ChevronDown className="text-faint" aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <p className="px-1.5 py-1.5 text-[12px] leading-relaxed text-muted">
            {kernel.python ? `Python ${kernel.python}, running in your browser. ` : "Python runs in your browser, on this computer. The first start downloads it and takes a few seconds. "}
            It can use pandas, NumPy, SciPy, scikit-learn, matplotlib and Plotly. PyTorch, TensorFlow, Spark and GPUs aren&apos;t available.
          </p>
          <DropdownMenuSeparator />
          {!on && <DropdownMenuItem onClick={session.connect}>Start Python</DropdownMenuItem>}
          {on && <DropdownMenuItem onClick={onRestartAll}>Restart and run all</DropdownMenuItem>}
          {on && <DropdownMenuItem onClick={() => session.stopKernel()}>Turn Python off</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
