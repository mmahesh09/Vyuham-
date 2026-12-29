"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, Copy, GripVertical, Loader2, MoreHorizontal, Play, Square, Trash2 } from "lucide-react";
import { lazy, memo, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useStore } from "zustand";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import type { EditorProps } from "./code-editor";
import { Markdown } from "./markdown";
import type { Cell } from "./notebook-model";
import { Outputs } from "./output-view";
import type { RunState, Session } from "./session";

const CodeEditor = lazy(() => import("./code-editor"));

export const duration = (ms: number) => (ms < 1000 ? `${ms} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`);

function RunNote({ run }: { run: RunState }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (run.status !== "running") return;
    const t = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [run.status]);
  const took = run.ms === undefined ? "" : ` in ${duration(run.ms)}`;
  const label = {
    queued: "Waiting to run",
    running: `Running, ${duration(Math.round((Date.now() - (run.startedAt ?? Date.now())) / 100) * 100)}`,
    done: `Finished${took}`,
    failed: `Failed${took}${run.line ? `, line ${run.line}` : ""}`,
    stopped: "Stopped",
  }[run.status];
  return (
    <span className="flex items-center gap-1.5 text-[11.5px] tabular-nums text-faint">
      <span className={cn("size-1.5 rounded-full", { queued: "bg-faint", running: "bg-primary", done: "bg-success", failed: "bg-destructive", stopped: "bg-warning" }[run.status])} aria-hidden />
      {label}
    </span>
  );
}

/** Whether the element is within a couple of screens of what is visible. */
function useNear(ref: React.RefObject<HTMLElement | null>) {
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const o = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: "1200px 0px" });
    o.observe(ref.current);
    return () => o.disconnect();
  }, [ref]);
  return near;
}

type Props = {
  cell: Cell;
  number: number;
  total: number;
  session: Session;
  models: EditorProps["models"];
  datasets: string[];
  canEdit: boolean;
  desktop: boolean;
  onStop: () => void;
};

export const CellView = memo(function CellView({ cell, number, total, session, models, datasets, canEdit, desktop, onStop }: Props) {
  const { id } = cell;
  const run = useStore(session.store, (s) => s.run[id]);
  const selected = useStore(session.store, (s) => s.selected === id);
  const editing = useStore(session.store, (s) => s.editing === id);
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id, disabled: !canEdit });
  const root = useRef<HTMLDivElement>(null);
  const near = useNear(root);

  // Selecting with the keyboard moves focus here, so the next key lands on this cell and a screen reader says which it is.
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      if (!editing) return;
    }
    if (!selected || editing) return;
    const at = document.activeElement;
    if (at === document.body || at?.closest("[data-notebook]")) root.current?.focus();
    if (at !== root.current) root.current?.scrollIntoView({ block: "nearest" });
  }, [selected, editing]);

  const code = cell.cell_type === "code";
  const busy = run?.status === "running";
  const showEditor = code || editing || !cell.source.trim();
  const name = `${code ? "Code" : cell.cell_type === "markdown" ? "Text" : "Raw"} cell ${number} of ${total}`;
  const runCell = (then: "stay" | "next" | "insert") => {
    if (then === "next") return session.runAndAdvance(id);
    session.run([id]);
    if (then === "insert") session.addNear(id, "below");
    else if (!code) session.select(id);
  };
  const copy = () => void navigator.clipboard?.writeText(cell.source);

  return (
    <div
      ref={(el) => {
        root.current = el;
        setNodeRef(el);
      }}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      data-cell={id}
      tabIndex={selected ? 0 : -1}
      role="group"
      aria-label={name}
      aria-current={selected || undefined}
      onMouseDown={(e) => {
        if (!selected && !(e.target as HTMLElement).closest("button, a, input, iframe")) session.select(id);
      }}
      className={cn(
        "group/cell relative flex min-w-0 scroll-my-6 rounded-xl border bg-surface outline-none transition-[border-color] focus-visible:ring-2 focus-visible:ring-ring/40",
        selected ? "border-line-strong" : "border-line hover:border-line-strong",
        isDragging && "z-20 opacity-80",
      )}
    >
      <div className="flex w-10 shrink-0 flex-col items-center gap-1 border-r border-line py-1.5 sm:w-12">
        {code &&
          (busy ? (
            <Button variant="ghost" size="icon-sm" aria-label="Stop this cell" title="Stop" onClick={onStop}>
              <Square className="fill-current" />
            </Button>
          ) : (
            <Button variant="ghost" size="icon-sm" disabled={!canEdit || run?.status === "queued"} aria-label={`Run cell ${number}`} title="Run (Ctrl+Enter)" onClick={() => session.run([id])}>
              {run?.status === "queued" ? <Loader2 className="animate-spin motion-reduce:animate-none" /> : <Play />}
            </Button>
          ))}
        {code && <span className="font-mono text-[11px] tabular-nums text-faint" title="The order it ran in">[{busy ? "*" : (cell.execution_count ?? " ")}]</span>}
        {canEdit && desktop && (
          <button
            type="button"
            {...attributes}
            {...listeners}
            aria-label={`Move cell ${number}`}
            title="Drag to move"
            className="mt-auto cursor-grab touch-none rounded p-1 text-faint opacity-0 hover:text-text focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring group-hover/cell:opacity-100"
          >
            <GripVertical className="size-3.5" aria-hidden />
          </button>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        {showEditor ? (
          <div className="min-w-0" onDoubleClick={() => canEdit && session.select(id, true)}>
            {!desktop ? (
              <PhoneEditor cell={cell} label={name} readOnly={!canEdit} focus={editing} onChange={(v) => session.setSource(id, v)} onFocus={() => session.select(id, true)} />
            ) : near || editing ? (
              <Suspense fallback={<Still source={cell.source} code={code} />}>
                <CodeEditor
                  models={models}
                  cellId={id}
                  language={code ? "python" : cell.cell_type === "markdown" ? "markdown" : "plaintext"}
                  value={cell.source}
                  readOnly={!canEdit}
                  focus={editing}
                  errorLine={run?.status === "failed" ? (run.line ?? null) : null}
                  label={`${name}. Press Escape to leave it.`}
                  onChange={(v) => session.setSource(id, v)}
                  onFocus={() => session.select(id, true)}
                  onRun={runCell}
                  onEscape={() => session.select(id)}
                  complete={session.complete}
                  datasets={datasets}
                />
              </Suspense>
            ) : (
              <Still source={cell.source} code={code} />
            )}
          </div>
        ) : (
          <div className="px-4 py-3" onDoubleClick={() => canEdit && session.select(id, true)} title={canEdit ? "Double-click to edit" : undefined}>
            {cell.cell_type === "markdown" ? <Markdown source={cell.source} attachments={cell.attachments} /> : <pre className="whitespace-pre-wrap font-mono text-[12.5px] text-muted">{cell.source}</pre>}
          </div>
        )}

        {(run || !!cell.outputs?.length) && (
          <div className="border-t border-line">
            {run && (
              <div className="px-3 pt-2 sm:px-4" role="status">
                <RunNote run={run} />
              </div>
            )}
            {!!cell.outputs?.length && <Outputs outputs={cell.outputs} />}
            {!cell.outputs?.length && <div className="h-2" />}
          </div>
        )}
      </div>

      {canEdit && (
        <div className={cn("absolute -top-3.5 right-2 z-10 flex items-center rounded-lg border border-line bg-surface p-0.5 shadow-sm", !selected && "opacity-0 focus-within:opacity-100 group-hover/cell:opacity-100")}>
          {!code && (
            <Button variant="ghost" size="xs" onClick={() => session.select(id, !editing)}>
              {editing ? "Done" : "Edit"}
            </Button>
          )}
          {desktop && (
            <>
              <Button variant="ghost" size="icon-xs" aria-label="Move up" title="Move up" disabled={number === 1} onClick={() => session.moveBy(id, -1)}><ArrowUp /></Button>
              <Button variant="ghost" size="icon-xs" aria-label="Move down" title="Move down" disabled={number === total} onClick={() => session.moveBy(id, 1)}><ArrowDown /></Button>
              <Button variant="ghost" size="icon-xs" aria-label="Delete cell" title="Delete (D, D)" disabled={busy} onClick={() => session.remove(id)}><Trash2 /></Button>
            </>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-xs" aria-label={`More for cell ${number}`} />}>
              <MoreHorizontal />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-52">
              {code && <DropdownMenuItem onClick={() => session.runAbove(id)} disabled={number === 1}>Run the cells above</DropdownMenuItem>}
              {code && <DropdownMenuItem onClick={() => session.runFrom(id)}>Run this and the cells below</DropdownMenuItem>}
              {code && <DropdownMenuSeparator />}
              <DropdownMenuItem onClick={() => session.addNear(id, "above")}>Add a cell above</DropdownMenuItem>
              <DropdownMenuItem onClick={() => session.addNear(id, "below")}>Add a cell below</DropdownMenuItem>
              <DropdownMenuItem onClick={() => session.changeType(id, code ? "markdown" : "code")} disabled={busy}>Change to {code ? "text" : "code"}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => session.duplicate(id)}>Duplicate</DropdownMenuItem>
              <DropdownMenuItem onClick={copy}><Copy /> Copy its text</DropdownMenuItem>
              {!desktop && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => session.moveBy(id, -1)} disabled={number === 1}>Move up</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => session.moveBy(id, 1)} disabled={number === total}>Move down</DropdownMenuItem>
                  <DropdownMenuItem variant="destructive" onClick={() => session.remove(id)} disabled={busy}>Delete</DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </div>
  );
});

/** The text at the editor's size, while the editor loads or the cell is far off screen. */
const Still = ({ source, code }: { source: string; code: boolean }) => (
  <pre className={cn("min-h-[41px] overflow-hidden py-2.5 pr-3 font-mono text-[13px] leading-[21px] text-text", code ? "pl-[42px]" : "whitespace-pre-wrap pl-3")}>{source || " "}</pre>
);

/** Phones: a plain text box. Monaco doesn't work with touch keyboards. */
function PhoneEditor({ cell, label, readOnly, focus, onChange, onFocus }: { cell: Cell; label: string; readOnly: boolean; focus: boolean; onChange: (v: string) => void; onFocus: () => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (!box.current) return;
    box.current.style.height = "0";
    box.current.style.height = `${box.current.scrollHeight}px`;
  }, [cell.source]);
  useEffect(() => {
    if (focus && document.activeElement !== box.current) box.current?.focus();
  }, [focus]);
  return (
    <textarea
      ref={box}
      value={cell.source}
      onChange={(e) => onChange(e.target.value)}
      onFocus={onFocus}
      readOnly={readOnly}
      aria-label={label}
      rows={1}
      wrap={cell.cell_type === "code" ? "off" : "soft"}
      spellCheck={cell.cell_type !== "code"}
      autoCapitalize="off"
      autoCorrect="off"
      className="block w-full resize-none overflow-x-auto bg-transparent px-3 py-2.5 font-mono text-[16px] leading-[1.5] text-text outline-none"
    />
  );
}
